import { cacheLife } from "next/cache";

import {
  readFailureFrom,
  UncachedReadError,
} from "@/app/leagues/uncached-failure";
import { api, type ApiClient } from "@/lib/api/client";
import { API_TIMEOUT_MS, readApi, type Outcome } from "@/lib/api/read-api";
import type { components } from "@/lib/api/schema";

export type TradeTargets = components["schemas"]["TradeTargetsResponse"];

/** How many suggestions the team page asks for. */
export const TARGETS_LIMIT = 5;

const LABEL =
  "GET /api/v1/sleeper/leagues/{league_id}/teams/{roster_id}/targets";

/** One team's suggested trades. Never throws; failures keep the API's status and code. */
export function fetchTargets(
  client: ApiClient,
  leagueId: string,
  rosterId: number,
  limit = TARGETS_LIMIT,
): Promise<Outcome<TradeTargets>> {
  return readApi(LABEL, () =>
    client.GET(
      "/api/v1/sleeper/leagues/{league_id}/teams/{roster_id}/targets",
      {
        params: {
          path: { league_id: leagueId, roster_id: rosterId },
          query: { limit },
        },
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      },
    ),
  );
}

// Cached with the analysis's lifetime (see ../../data.ts): suggestions are computed from the
// same rosters, which the API re-reads every 2 minutes. The search is the slow call on the
// team page, which is why it streams in its own <Suspense> and is worth caching at all.
async function loadTargets(
  leagueId: string,
  rosterId: number,
): Promise<Outcome<TradeTargets>> {
  "use cache";
  const result = await fetchTargets(api, leagueId, rosterId);
  if (result.kind === "error") throw new UncachedReadError(LABEL, result);
  if (result.kind === "ok") {
    cacheLife({ stale: 120, revalidate: 120, expire: 600 });
  } else {
    cacheLife("seconds");
  }
  return result;
}

/** The team page's entry point: an outcome for every answer; only a bug throws. */
export async function getTargets(
  leagueId: string,
  rosterId: number,
): Promise<Outcome<TradeTargets>> {
  try {
    return await loadTargets(leagueId, rosterId);
  } catch (error) {
    const failure = readFailureFrom(error);
    if (failure) return failure;
    throw error;
  }
}
