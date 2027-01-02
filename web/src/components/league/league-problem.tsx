import { PANEL_CLASSES } from "@/components/ui/styles";
import Link from "next/link";

import type { Outcome } from "@/lib/api/read-api";

import { leaguesHref } from "./href";
import { ACTION_CLASSES } from "@/components/ui/styles";
import { isApiErrorCode } from "./types";

/** An outcome that isn't data: "no projections yet", or a failure with its status and code. */
export type FailedOutcome = Exclude<Outcome<unknown>, { kind: "ok" }>;

/** What a league page shows instead of its data: the cause, the next step, one action. */
export interface Problem {
  title: string;
  body: string;
  /** "retry" reloads the same page; "back" returns to the league list. */
  action: "retry" | "back" | null;
  /** Shown in muted mono for failures without a designed state, so a report can quote it. */
  code?: string;
}

const VALUES_UNAVAILABLE: Problem = {
  title: "Values haven’t been loaded yet",
  body: "League rankings are built from player projections, and none have been loaded so far. They appear here as soon as the first data load finishes.",
  action: null,
};

const SLEEPER_UNAVAILABLE: Problem = {
  title: "Sleeper isn’t answering",
  body: "Sleeper’s API didn’t respond, so the league couldn’t be read. This is usually brief. Retry in a moment.",
  action: "retry",
};

/** The muted code line for a failure with no designed state. */
function failureCode(failure: FailedOutcome): string {
  if (failure.kind !== "error") return "VALUES_UNAVAILABLE";
  if (failure.code) return failure.code;
  return failure.status ? `HTTP ${failure.status}` : "NO_RESPONSE";
}

/** `username` can't be a Sleeper username (checked before asking the API, and by it). */
export function invalidUsernameProblem(username: string): Problem {
  return {
    title: `“${username}” isn’t a Sleeper username`,
    body: "Sleeper usernames use only letters, numbers and underscores, up to 40 characters.",
    action: null,
  };
}

/** The /leagues list failed (or `username` is unknown to Sleeper). */
export function leaguesProblem(
  failure: FailedOutcome,
  username: string,
): Problem {
  if (failure.kind === "unavailable") return VALUES_UNAVAILABLE;
  const code = isApiErrorCode(failure.code) ? failure.code : undefined;
  switch (code) {
    case "SLEEPER_USER_NOT_FOUND":
      return {
        title: `No Sleeper user named “${username}”`,
        body: "Check the spelling, and use the username, not the display name.",
        action: null,
      };
    case "VALIDATION_ERROR":
      return invalidUsernameProblem(username);
    case "SLEEPER_UNAVAILABLE":
      return SLEEPER_UNAVAILABLE;
    default:
      return {
        title: "Your leagues couldn’t load",
        body: "The Fantasy Magic data server didn’t answer, so Sleeper couldn’t be asked for your leagues. Check that the server is running, then retry.",
        action: "retry",
        code: failureCode(failure),
      };
  }
}

/** The league analysis failed; used by the league page and every team page. */
export function analysisProblem(failure: FailedOutcome): Problem {
  if (failure.kind === "unavailable") return VALUES_UNAVAILABLE;
  const code = isApiErrorCode(failure.code) ? failure.code : undefined;
  switch (code) {
    case "LEAGUE_NOT_FOUND":
    case "VALIDATION_ERROR":
      return {
        title: "No Sleeper league with that id",
        body: "The link may be mistyped. Pick the league from your list instead.",
        action: "back",
      };
    case "LEAGUE_NOT_SUPPORTED":
      return {
        title: "This league type isn’t supported",
        body: "Rankings cover the rest of this season, for redraft and keeper leagues. Dynasty leagues, and leagues whose settings can’t be read as one of those, aren’t supported.",
        action: "back",
      };
    case "LEAGUE_NOT_DRAFTED":
      return {
        title: "This league hasn’t drafted yet",
        body: "Teams can be ranked once they have players. Come back after your draft.",
        action: "back",
      };
    case "LEAGUE_SEASON_NOT_CURRENT":
      return {
        title: "This league is from another season",
        body: "Values cover the current season only. Pick this season’s league from your list.",
        action: "back",
      };
    case "SLEEPER_UNAVAILABLE":
      return SLEEPER_UNAVAILABLE;
    case "VALUES_UNAVAILABLE":
      return VALUES_UNAVAILABLE;
    default:
      return {
        title: "This league couldn’t load",
        body: "The Fantasy Magic data server didn’t answer, so there’s no analysis to show right now. Check that the server is running, then retry.",
        action: "retry",
        code: failureCode(failure),
      };
  }
}

/**
 * A problem in a panel: what happened, what to do, one action, and the code when there is no designed state. `retryHref` is the page's own URL (a full page
 * load, so nothing cached in the browser is reused).
 */
export function LeagueProblem({
  problem,
  retryHref,
  backHref = leaguesHref(),
}: {
  problem: Problem;
  retryHref: string;
  backHref?: string;
}) {
  return (
    <section
      aria-labelledby="league-problem-title"
      className={`${PANEL_CLASSES} px-5 py-8 sm:px-8`}
    >
      <h2
        id="league-problem-title"
        className="text-xl font-semibold text-balance text-ink"
      >
        {problem.title}
      </h2>
      <p className="mt-2 max-w-prose text-pretty text-ink-muted">
        {problem.body}
      </p>
      {problem.action === "retry" ? (
        <a href={retryHref} className={`${ACTION_CLASSES} mt-6`}>
          Retry
        </a>
      ) : problem.action === "back" ? (
        <Link href={backHref} className={`${ACTION_CLASSES} mt-6`}>
          Back to your leagues
        </Link>
      ) : null}
      {problem.code ? (
        <p className="mt-4 text-xs text-ink-faint">Error code {problem.code}</p>
      ) : null}
    </section>
  );
}
