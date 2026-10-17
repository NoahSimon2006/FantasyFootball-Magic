// @vitest-environment node
// (The data module runs on the server, so these tests use Node's fetch types, not a DOM.)
import { cacheLife } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeAnalysis } from "@/components/league/fixtures";
import { analysisProblem } from "@/components/league/league-problem";
import { makeApiError } from "@/components/rankings/fixtures";
import { createApiClient } from "@/lib/api/client";

import { fetchLeagueAnalysis, getLeagueAnalysis } from "./data";

// Outside Next.js there is no cache to configure; record the calls instead.
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));

const LEAGUE_ID = "1000000000000000001";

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

describe("fetchLeagueAnalysis", () => {
  it("asks for the league's analysis with the id in the path", async () => {
    const { fetch, requests } = fakeFetch(makeAnalysis(4));
    const client = createApiClient({ baseUrl: "http://api.test", fetch });

    await fetchLeagueAnalysis(client, LEAGUE_ID);

    expect(new URL(requests[0]?.url ?? "").pathname).toBe(
      `/api/v1/sleeper/leagues/${LEAGUE_ID}/analysis`,
    );
  });

  it("returns the analysis the API sent", async () => {
    const data = makeAnalysis(4);
    const client = createApiClient({
      baseUrl: "http://api.test",
      fetch: fakeFetch(data).fetch,
    });

    await expect(fetchLeagueAnalysis(client, LEAGUE_ID)).resolves.toEqual({
      kind: "ok",
      data,
    });
  });

  it("keeps the status and code of a failure", async () => {
    const client = createApiClient({
      baseUrl: "http://api.test",
      fetch: fakeFetch(makeApiError("LEAGUE_NOT_DRAFTED"), 409).fetch,
    });

    await expect(fetchLeagueAnalysis(client, LEAGUE_ID)).resolves.toEqual({
      kind: "error",
      status: 409,
      code: "LEAGUE_NOT_DRAFTED",
    });
  });
});

// getLeagueAnalysis uses the app's real client, which looks up the global fetch per request.
describe("getLeagueAnalysis", () => {
  it("keeps a good analysis for two minutes", async () => {
    vi.stubGlobal("fetch", fakeFetch(makeAnalysis(4)).fetch);

    const result = await getLeagueAnalysis(LEAGUE_ID);

    expect(result.kind).toBe("ok");
    expect(cacheLife).toHaveBeenCalledWith({
      stale: 120,
      revalidate: 120,
      expire: 600,
    });
  });

  it("re-checks 'no values yet' within seconds", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch(makeApiError("VALUES_UNAVAILABLE"), 503).fetch,
    );

    const result = await getLeagueAnalysis(LEAGUE_ID);

    expect(result).toEqual({ kind: "unavailable" });
    expect(result.kind !== "ok" && analysisProblem(result).title).toBe(
      "Values haven’t been loaded yet",
    );
    expect(cacheLife).toHaveBeenCalledWith("seconds");
  });

  it.each([
    ["LEAGUE_NOT_FOUND", 404, "No Sleeper league with that id", "back"],
    ["VALIDATION_ERROR", 422, "No Sleeper league with that id", "back"],
    ["LEAGUE_NOT_SUPPORTED", 422, "This league type isn’t supported", "back"],
    ["LEAGUE_NOT_DRAFTED", 409, "This league hasn’t drafted yet", "back"],
    [
      "LEAGUE_SEASON_NOT_CURRENT",
      422,
      "This league is from another season",
      "back",
    ],
    ["SLEEPER_UNAVAILABLE", 503, "Sleeper isn’t answering", "retry"],
    ["LEAGUE_ANALYSIS_FAILED", 500, "This league couldn’t load", "retry"],
  ])("maps %s to its state, uncached", async (code, status, title, action) => {
    vi.stubGlobal("fetch", fakeFetch(makeApiError(code), status).fetch);

    const result = await getLeagueAnalysis(LEAGUE_ID);

    expect(result).toEqual({ kind: "error", status, code });
    expect(result.kind !== "ok" && analysisProblem(result)).toMatchObject({
      title,
      action,
    });
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it("quotes an unknown code in the generic state", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch(makeApiError("LEAGUE_ANALYSIS_FAILED"), 500).fetch,
    );

    const result = await getLeagueAnalysis(LEAGUE_ID);

    expect(result.kind !== "ok" && analysisProblem(result).code).toBe(
      "LEAGUE_ANALYSIS_FAILED",
    );
  });

  it("shows the generic state with NO_RESPONSE when the API can't be reached", async () => {
    vi.stubGlobal("fetch", unreachableFetch());

    const result = await getLeagueAnalysis(LEAGUE_ID);

    expect(result).toEqual({ kind: "error" });
    expect(result.kind !== "ok" && analysisProblem(result)).toMatchObject({
      action: "retry",
      code: "NO_RESPONSE",
    });
    expect(cacheLife).not.toHaveBeenCalled();
  });
});
