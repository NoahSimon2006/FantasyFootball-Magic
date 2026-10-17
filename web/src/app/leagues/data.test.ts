// @vitest-environment node
// (The data module runs on the server, so these tests use Node's fetch types, not a DOM.)
import { cacheLife } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeUserLeagues } from "@/components/league/fixtures";
import { leaguesProblem } from "@/components/league/league-problem";
import { makeApiError } from "@/components/rankings/fixtures";
import { createApiClient } from "@/lib/api/client";

import { fetchUserLeagues, getUserLeagues } from "./data";

// Outside Next.js there is no cache to configure; record the calls instead.
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));

const USERNAME = "test_user_1";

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

describe("fetchUserLeagues", () => {
  it("asks for the user's leagues with the username in the path", async () => {
    const { fetch, requests } = fakeFetch(makeUserLeagues());
    const client = createApiClient({ baseUrl: "http://api.test", fetch });

    await fetchUserLeagues(client, USERNAME);

    const url = new URL(requests[0]?.url ?? "");
    expect([url.pathname, url.search]).toEqual([
      "/api/v1/sleeper/users/test_user_1/leagues",
      "",
    ]);
  });

  it("returns the leagues the API sent", async () => {
    const data = makeUserLeagues();
    const client = createApiClient({
      baseUrl: "http://api.test",
      fetch: fakeFetch(data).fetch,
    });

    await expect(fetchUserLeagues(client, USERNAME)).resolves.toEqual({
      kind: "ok",
      data,
    });
  });

  it("keeps the status and code of a failure", async () => {
    const client = createApiClient({
      baseUrl: "http://api.test",
      fetch: fakeFetch(makeApiError("SLEEPER_USER_NOT_FOUND"), 404).fetch,
    });

    await expect(fetchUserLeagues(client, USERNAME)).resolves.toEqual({
      kind: "error",
      status: 404,
      code: "SLEEPER_USER_NOT_FOUND",
    });
  });
});

// getUserLeagues uses the app's real client, which looks up the global fetch per request.
describe("getUserLeagues", () => {
  it("keeps a good list for ten minutes", async () => {
    vi.stubGlobal("fetch", fakeFetch(makeUserLeagues()).fetch);

    const result = await getUserLeagues(USERNAME);

    expect(result.kind).toBe("ok");
    expect(cacheLife).toHaveBeenCalledWith({
      stale: 600,
      revalidate: 600,
      expire: 1200,
    });
  });

  it.each([
    ["SLEEPER_USER_NOT_FOUND", 404, "No Sleeper user named “test_user_1”"],
    ["VALIDATION_ERROR", 422, "“test_user_1” isn’t a Sleeper username"],
    ["SLEEPER_UNAVAILABLE", 503, "Sleeper isn’t answering"],
    ["SOMETHING_NEW", 500, "Your leagues couldn’t load"],
  ])("maps %s to its state, uncached", async (code, status, title) => {
    vi.stubGlobal("fetch", fakeFetch(makeApiError(code), status).fetch);

    const result = await getUserLeagues(USERNAME);

    expect(result).toEqual({ kind: "error", status, code });
    expect(result.kind !== "ok" && leaguesProblem(result, USERNAME).title).toBe(
      title,
    );
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it("shows the generic state with NO_RESPONSE when the API can't be reached", async () => {
    vi.stubGlobal("fetch", unreachableFetch());

    const result = await getUserLeagues(USERNAME);

    expect(result).toEqual({ kind: "error" });
    expect(
      result.kind !== "ok" && leaguesProblem(result, USERNAME),
    ).toMatchObject({
      action: "retry",
      code: "NO_RESPONSE",
    });
    expect(cacheLife).not.toHaveBeenCalled();
  });
});
