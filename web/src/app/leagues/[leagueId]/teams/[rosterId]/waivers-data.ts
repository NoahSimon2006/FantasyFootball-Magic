import { cacheLife } from "next/cache";

import {
  readFailureFrom,
  UncachedReadError,
} from "@/app/leagues/uncached-failure";
import { api, type ApiClient } from "@/lib/api/client";
import { API_TIMEOUT_MS, readApi, type Outcome } from "@/lib/api/read-api";
import type { components } from "@/lib/api/schema";

export type Waivers = components["schemas"]["WaiverResponse"];

/** How many pickups the team page asks for. */
export const WAIVERS_LIMIT = 5;

const LABEL =
  "GET /api/v1/sleeper/leagues/{league_id}/teams/{roster_id}/waivers";

/** One team's best free-agent pickups. Never throws; failures keep the status and code. */
export function fetchWaivers(
  client: ApiClient,
  leagueId: string,
  rosterId: number,
  limit = WAIVERS_LIMIT,
): Promise<Outcome<Waivers>> {
  return readApi(LABEL, () =>
    client.GET(
      "/api/v1/sleeper/leagues/{league_id}/teams/{roster_id}/waivers",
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

// Same lifetime and failure handling as ./targets-data.ts: pickups change when rosters do.
async function loadWaivers(
  leagueId: string,
  rosterId: number,
): Promise<Outcome<Waivers>> {
  "use cache";
  const result = await fetchWaivers(api, leagueId, rosterId);
  if (result.kind === "error") throw new UncachedReadError(LABEL, result);
  if (result.kind === "ok") {
    cacheLife({ stale: 120, revalidate: 120, expire: 600 });
  } else {
    cacheLife("seconds");
  }
  return result;
}

/** The team page's entry point: an outcome for every answer; only a bug throws. */
export async function getWaivers(
  leagueId: string,
  rosterId: number,
): Promise<Outcome<Waivers>> {
  try {
    return await loadWaivers(leagueId, rosterId);
  } catch (error) {
    const failure = readFailureFrom(error);
    if (failure) return failure;
    throw error;
  }
}
