// @vitest-environment node
// (The data module runs on the server, so these tests use Node's fetch types, not a DOM.)
import { cacheLife } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  makeApiError,
  makeValuesResponse,
} from "@/components/rankings/fixtures";
import { createApiClient } from "@/lib/api/client";

import { fetchTopValues, getTopValues } from "./top-values-data";

// Outside Next.js there is no cache to configure; record the calls instead.
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));

/** Stands in for fetch: records every request and answers each with `body` as JSON. */
function fakeFetch(body: unknown, status = 200) {
  const requests: Request[] = [];
  const fetch = vi.fn(async (request: Request) => {
    requests.push(request);
    return Response.json(body, { status });
  });
  return { fetch, requests };
}

function unreachableFetch() {
  return vi.fn(async () => {
    throw new TypeError("fetch failed");
  });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("fetchTopValues", () => {
  it("asks the values endpoint for the top ten in the default format", async () => {
    const { fetch, requests } = fakeFetch(makeValuesResponse());
    const client = createApiClient({ baseUrl: "http://api.test", fetch });

    await fetchTopValues(client);

    const url = new URL(requests[0]?.url ?? "");
    expect([url.pathname, Object.fromEntries(url.searchParams)]).toEqual([
      "/api/v1/values",
      { limit: "10" },
    ]);
  });

  it("returns the players the API sent", async () => {
    const data = makeValuesResponse();
    const client = createApiClient({
      baseUrl: "http://api.test",
      fetch: fakeFetch(data).fetch,
    });

    await expect(fetchTopValues(client)).resolves.toEqual({ kind: "ok", data });
  });

  it("reports 'nothing loaded yet' when the API has no projections", async () => {
    const client = createApiClient({
      baseUrl: "http://api.test",
      fetch: fakeFetch(makeApiError("VALUES_UNAVAILABLE"), 503).fetch,
    });

    await expect(fetchTopValues(client)).resolves.toEqual({
      kind: "unavailable",
    });
  });

  it("reports an error when the API can't be reached", async () => {
    const client = createApiClient({
      baseUrl: "http://api.test",
      fetch: unreachableFetch(),
    });

    await expect(fetchTopValues(client)).resolves.toEqual({ kind: "error" });
  });
});

// getTopValues uses the app's real client, which looks up the global fetch on every request.
describe("getTopValues", () => {
  it("keeps a good answer for five minutes", async () => {
    vi.stubGlobal("fetch", fakeFetch(makeValuesResponse()).fetch);

    await getTopValues();

    expect(cacheLife).toHaveBeenCalledWith({
      stale: 300,
      revalidate: 300,
      expire: 3600,
    });
  });

  it("re-checks 'nothing loaded yet' within seconds", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch(makeApiError("VALUES_UNAVAILABLE"), 503).fetch,
    );

    await getTopValues();

    expect(cacheLife).toHaveBeenCalledWith("seconds");
  });

  it("shows the error state for a failed read and gives it no cache lifetime", async () => {
    vi.stubGlobal("fetch", unreachableFetch());

    const result = await getTopValues();

    expect([result, vi.mocked(cacheLife).mock.calls]).toEqual([
      { kind: "error" },
      [],
    ]);
  });
});
