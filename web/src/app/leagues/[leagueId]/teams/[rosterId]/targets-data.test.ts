// @vitest-environment node
import { cacheLife } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeApiError } from "@/components/rankings/fixtures";
import { makeTargets, makeWaivers } from "@/components/league/trade-fixtures";
import { createApiClient } from "@/lib/api/client";

import { sectionProblem } from "@/components/league/section-problem";
import { fetchTargets, getTargets } from "./targets-data";
import { fetchWaivers, getWaivers } from "./waivers-data";

vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));

const LEAGUE_ID = "1000000000000000001";

function fakeFetch(body: unknown, status = 200) {
  const requests: Request[] = [];
  const fetch = vi.fn(async (request: Request) => {
    requests.push(request);
    return Response.json(body, { status });
  });
  return { fetch, requests };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe.each([
  ["targets", fetchTargets, makeTargets()],
  ["waivers", fetchWaivers, makeWaivers()],
] as const)("fetch %s", (path, fetchList, body) => {
  it("asks for the team's list with the limit", async () => {
    const { fetch, requests } = fakeFetch(body);
    const client = createApiClient({ baseUrl: "http://api.test", fetch });

    await fetchList(client, LEAGUE_ID, 3, 4);

    const url = new URL(requests[0]?.url ?? "");
    expect(`${url.pathname}${url.search}`).toBe(
      `/api/v1/sleeper/leagues/${LEAGUE_ID}/teams/3/${path}?limit=4`,
    );
  });

  it("returns what the API sent", async () => {
    const client = createApiClient({
      baseUrl: "http://api.test",
      fetch: fakeFetch(body).fetch,
    });

    await expect(fetchList(client, LEAGUE_ID, 1)).resolves.toEqual({
      kind: "ok",
      data: body,
    });
  });

  it("keeps the status and code of ROSTER_NOT_FOUND", async () => {
    const client = createApiClient({
      baseUrl: "http://api.test",
      fetch: fakeFetch(makeApiError("ROSTER_NOT_FOUND"), 404).fetch,
    });

    await expect(fetchList(client, LEAGUE_ID, 99)).resolves.toEqual({
      kind: "error",
      status: 404,
      code: "ROSTER_NOT_FOUND",
    });
  });
});

describe.each([
  ["getTargets", getTargets, makeTargets()],
  ["getWaivers", getWaivers, makeWaivers()],
] as const)("%s", (_name, getList, body) => {
  it("keeps a good list for two minutes", async () => {
    vi.stubGlobal("fetch", fakeFetch(body).fetch);

    const result = await getList(LEAGUE_ID, 1);

    expect(result.kind).toBe("ok");
    expect(cacheLife).toHaveBeenCalledWith({
      stale: 120,
      revalidate: 120,
      expire: 600,
    });
  });

  it.each([
    ["ROSTER_NOT_FOUND", 404, "This roster isn’t in the league anymore", false],
    ["SLEEPER_UNAVAILABLE", 503, "Sleeper isn’t answering", true],
    ["LEAGUE_ANALYSIS_FAILED", 500, "Trade targets couldn’t load", true],
  ])(
    "maps %s to its section state, uncached",
    async (code, status, title, retry) => {
      vi.stubGlobal("fetch", fakeFetch(makeApiError(code), status).fetch);

      const result = await getList(LEAGUE_ID, 1);

      expect(result).toEqual({ kind: "error", status, code });
      expect(
        result.kind !== "ok" && sectionProblem(result, "Trade targets"),
      ).toMatchObject({ title, retry });
      expect(cacheLife).not.toHaveBeenCalled();
    },
  );

  it("re-checks 'no values yet' within seconds", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch(makeApiError("VALUES_UNAVAILABLE"), 503).fetch,
    );

    const result = await getList(LEAGUE_ID, 1);

    expect(result).toEqual({ kind: "unavailable" });
    expect(cacheLife).toHaveBeenCalledWith("seconds");
  });

  it("quotes NO_RESPONSE when the API can't be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );

    const result = await getList(LEAGUE_ID, 1);

    expect(
      result.kind !== "ok" && sectionProblem(result, "Waiver pickups").code,
    ).toBe("NO_RESPONSE");
  });
});
