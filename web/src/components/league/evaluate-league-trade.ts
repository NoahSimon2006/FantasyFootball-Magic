import { readApiError } from "@/components/calculator/evaluate-trade";
import type { ApiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";

export type LeagueTrade = components["schemas"]["LeagueTradeResponse"];
type LeagueTradeRequest = components["schemas"]["LeagueTradeRequest"];

/** A trade between two rosters: `give` leaves roster `a` for `b`, `get` comes back. */
export interface LeagueTradeSelection {
  a: number;
  b: number;
  give: readonly string[];
  get: readonly string[];
}

/** What a failed evaluation means to the person building the trade. */
export interface LeagueTradeProblem {
  title: string;
  body: string;
  /** Whether pressing Evaluate again could help (vs. the page needing a reload). */
  retry: boolean;
  code?: string;
}

export type LeagueTradeOutcome =
  { ok: true; trade: LeagueTrade } | { ok: false; problem: LeagueTradeProblem };

const EVALUATE_TIMEOUT_MS = 15_000;

/** The API's body: each roster names what it RECEIVES, as the calculator does. */
function leagueTradeBody(selection: LeagueTradeSelection): LeagueTradeRequest {
  return {
    roster_a: selection.a,
    roster_b: selection.b,
    receives_a: [...selection.get],
    receives_b: [...selection.give],
  };
}

const UNREACHABLE: LeagueTradeProblem = {
  title: "The trade couldn’t be evaluated",
  body: "The Fantasy Magic data server didn’t answer. Check that it’s running, then evaluate again.",
  retry: true,
};

function problemFor(status: number, body: unknown): LeagueTradeProblem {
  const error = readApiError(body);
  if (error === null) return UNREACHABLE;
  switch (error.code) {
    case "VALUES_UNAVAILABLE":
      return {
        title: "Values aren’t loaded yet",
        body: "There are no projections to value players with until the first data load runs.",
        retry: true,
      };
    case "PLAYER_NOT_ON_ROSTER":
    case "ROSTER_NOT_FOUND":
      return {
        title: "The rosters have changed",
        body: "A player or team in this trade isn’t where it was when the page loaded, probably after a waiver move or another trade. Reload the page to get the current rosters.",
        retry: false,
        code: error.code,
      };
    case "SLEEPER_UNAVAILABLE":
      return {
        title: "Sleeper isn’t answering",
        body: "The rosters come from Sleeper, and it didn’t respond in time. Evaluate again in a minute.",
        retry: true,
      };
    case "RATE_LIMITED":
      return {
        title: "Too many evaluations right now",
        body: "There’s a limit on how many trades can be evaluated each minute. Your trade stays here. Wait a minute, then evaluate again.",
        retry: true,
      };
    case "VALIDATION_ERROR":
      // The API's message names request fields ("body.receives_a: ..."), so it isn't shown.
      return {
        title: "The trade couldn’t be evaluated",
        body: "The API didn’t accept this trade. Reload the page, pick the players again, then evaluate.",
        retry: false,
        code: error.code,
      };
    default:
      return {
        title: "The trade couldn’t be evaluated",
        body: error.message,
        retry: status >= 500,
        code: error.code,
      };
  }
}

/**
 * POST /api/v1/sleeper/leagues/{league_id}/trades/evaluate. Never throws: every failure
 * comes back as a problem to show. `signal` lets the caller cancel a superseded request.
 */
export async function evaluateLeagueTrade(
  client: ApiClient,
  leagueId: string,
  selection: LeagueTradeSelection,
  signal: AbortSignal,
): Promise<LeagueTradeOutcome> {
  try {
    const { data, error, response } = await client.POST(
      "/api/v1/sleeper/leagues/{league_id}/trades/evaluate",
      {
        params: { path: { league_id: leagueId } },
        body: leagueTradeBody(selection),
        signal:
          typeof AbortSignal.any === "function"
            ? AbortSignal.any([
                signal,
                AbortSignal.timeout(EVALUATE_TIMEOUT_MS),
              ])
            : signal,
      },
    );
    if (data !== undefined) return { ok: true, trade: data };
    return { ok: false, problem: problemFor(response.status, error) };
  } catch {
    // fetch rejects on network failure, timeout and abort; all mean "no answer".
    return { ok: false, problem: UNREACHABLE };
  }
}
