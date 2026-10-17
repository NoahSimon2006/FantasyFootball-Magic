// What the team page shows for one analysis read. Pure (no React, no Next.js), so every
// branch is tested with plain data; page.tsx only fetches and renders.
import type { LeagueAnalysis, Team } from "@/components/league/types";
import { isApiErrorCode } from "@/components/league/types";
import type { Outcome } from "@/lib/api/read-api";

/**
 * The `[rosterId]` segment as a roster id, or `undefined` when it can't be one. Digits only:
 * `Number("")` is 0, `Number("1e1")` is 10, and `parseInt("3abc")` is 3, none of them a
 * roster the URL really named.
 */
export function parseRosterId(raw: string): number | undefined {
  return /^\d{1,9}$/.test(raw) ? Number(raw) : undefined;
}

export function findTeam(
  analysis: LeagueAnalysis,
  rosterId: number,
): Team | undefined {
  return analysis.teams.find((team) => team.roster_id === rosterId);
}

/** A designed state in place of the team: what happened, why, and whether retrying helps. */
export interface TeamProblem {
  title: string;
  message: string;
  /** Offer "Try again" (a full reload) only when the failure may be temporary. */
  retry: boolean;
  /** The API's error code, shown small and muted for the generic case. */
  code?: string;
}

export type TeamPageView =
  | { kind: "team"; analysis: LeagueAnalysis; team: Team }
  /** No such league or no such team in it: the page answers with notFound(). */
  | { kind: "not-found" }
  | { kind: "problem"; problem: TeamProblem };

const UNAVAILABLE: TeamProblem = {
  title: "Values haven’t been loaded yet",
  message:
    "Team analysis is built from player projections, and none have been loaded so far. It appears here as soon as the first data load finishes.",
  retry: false,
};

/** Copy for each failure the analysis endpoint can answer with (C.4 of the plan). */
function problemFor(code: string | undefined): TeamProblem {
  if (isApiErrorCode(code)) {
    switch (code) {
      case "LEAGUE_NOT_SUPPORTED":
        return {
          title: "This league isn’t supported",
          message:
            "Values are for the rest of this season only, so redraft and keeper leagues can be analyzed and dynasty leagues can’t.",
          retry: false,
        };
      case "LEAGUE_SEASON_NOT_CURRENT":
        return {
          title: "This league isn’t from the current season",
          message:
            "Values cover the rest of the current season, so a past season’s league can’t be analyzed.",
          retry: false,
        };
      case "LEAGUE_NOT_DRAFTED":
        return {
          title: "This league hasn’t drafted yet",
          message:
            "There are no rosters to analyze until the draft is done. Come back after your draft.",
          retry: false,
        };
      case "SLEEPER_UNAVAILABLE":
        return {
          title: "Sleeper isn’t answering",
          message:
            "Rosters come from Sleeper, and it didn’t respond in time. Try again in a minute.",
          retry: true,
        };
      case "VALUES_UNAVAILABLE":
        return UNAVAILABLE;
    }
  }
  return {
    title: "This team couldn’t load",
    message:
      "The Fantasy Magic data server didn’t answer with a usable analysis. Check that it’s running, then try again.",
    retry: true,
    code,
  };
}

/**
 * Picks the page's one state from the analysis read and the roster id in the URL. An
 * unknown league (or a malformed league id, which the API rejects with 422) is not found,
 * the same as a roster that isn't in the league.
 */
export function teamPageView(
  outcome: Outcome<LeagueAnalysis>,
  rosterId: number,
): TeamPageView {
  switch (outcome.kind) {
    case "ok": {
      const team = findTeam(outcome.data, rosterId);
      return team
        ? { kind: "team", analysis: outcome.data, team }
        : { kind: "not-found" };
    }
    case "unavailable":
      return { kind: "problem", problem: UNAVAILABLE };
    case "error":
      if (
        outcome.code === "LEAGUE_NOT_FOUND" ||
        outcome.code === "VALIDATION_ERROR"
      ) {
        return { kind: "not-found" };
      }
      return { kind: "problem", problem: problemFor(outcome.code) };
  }
}
