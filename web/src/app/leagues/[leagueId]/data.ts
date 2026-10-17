import { cacheLife } from "next/cache";

import {
  readFailureFrom,
  UncachedReadError,
} from "@/app/leagues/uncached-failure";
import type { LeagueAnalysis } from "@/components/league/types";
import { api, type ApiClient } from "@/lib/api/client";
import { API_TIMEOUT_MS, readApi, type Outcome } from "@/lib/api/read-api";

const LABEL = "GET /api/v1/sleeper/leagues/{league_id}/analysis";

/**
 * One league's analysis (every team's power rank and position-group ranks). Never throws;
 * tests pass a fake client. Failures keep the API's status and code, e.g.
 * `{ kind: "error", status: 422, code: "LEAGUE_NOT_SUPPORTED" }`.
 */
export function fetchLeagueAnalysis(
  client: ApiClient,
  leagueId: string,
): Promise<Outcome<LeagueAnalysis>> {
  return readApi(LABEL, () =>
    client.GET("/api/v1/sleeper/leagues/{league_id}/analysis", {
      params: { path: { league_id: leagueId } },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    }),
  );
}

// Cached like /rankings (see app/rankings/data.ts for how this fits Cache Components), with
// a shorter life: the API re-reads rosters from Sleeper every 2 minutes so waiver pickups
// and trades show up, so reusing an analysis for longer would hide them.
//
// - The league page and every team page of the league share one entry (the key is the
//   league id), so clicking from the league into a team costs no second API call.
// - A failure is thrown, so it is never stored; the error carries its status and code in
//   its digest (see app/leagues/uncached-failure.ts) so the page can still explain it.
// - "No projections yet" is kept for seconds, as on /rankings.
async function loadLeagueAnalysis(
  leagueId: string,
): Promise<Outcome<LeagueAnalysis>> {
  "use cache";
  const result = await fetchLeagueAnalysis(api, leagueId);
  if (result.kind === "error") throw new UncachedReadError(LABEL, result);
  if (result.kind === "ok") {
    cacheLife({ stale: 120, revalidate: 120, expire: 600 });
  } else {
    cacheLife("seconds");
  }
  return result;
}

/**
 * The league and team pages' single entry point. Every API answer (or no answer) resolves
 * to an outcome, and a failure keeps the API's status and code (pass it to
 * `analysisProblem`). Only a bug in the code itself throws, to the route's error.tsx.
 */
export async function getLeagueAnalysis(
  leagueId: string,
): Promise<Outcome<LeagueAnalysis>> {
  try {
    return await loadLeagueAnalysis(leagueId);
  } catch (error) {
    // readApi has already logged the cause; the page shows the matching state.
    const failure = readFailureFrom(error);
    if (failure) return failure;
    throw error; // A bug or a Next.js control-flow error, not a failed read.
  }
}
