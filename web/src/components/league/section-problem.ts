// What the trade-targets and waiver sections show when their read fails. They sit under a
// team page that has already loaded, so a failure stays inside its own section: a short
// cause, whether retrying helps, and the code in muted mono when there's no designed state.
import type { FailedOutcome } from "@/components/league/league-problem";

export interface SectionProblem {
  title: string;
  body: string;
  /** Offer "Try again" (a full reload of the team page) only when it may help. */
  retry: boolean;
  code?: string;
}

/** `what` names the section's content in a sentence: "Trade targets", "Waiver pickups". */
export function sectionProblem(
  failure: FailedOutcome,
  what: string,
): SectionProblem {
  if (failure.kind === "unavailable") {
    return {
      title: `${what} need player values`,
      body: "No projections have been loaded yet, so there is nothing to compare. They appear once the first data load finishes.",
      retry: false,
    };
  }
  switch (failure.code) {
    case "ROSTER_NOT_FOUND":
      return {
        title: "This roster isn’t in the league anymore",
        body: "Sleeper no longer lists this team. Go back to the league and open it again.",
        retry: false,
      };
    case "SLEEPER_UNAVAILABLE":
      return {
        title: "Sleeper isn’t answering",
        body: "Rosters come from Sleeper, and it didn’t respond in time. Try again in a minute.",
        retry: true,
      };
    default:
      return {
        title: `${what} couldn’t load`,
        body: "The Fantasy Magic data server didn’t answer with a usable list. The rest of the page is unaffected.",
        retry: true,
        code:
          failure.code ??
          (failure.status ? `HTTP ${failure.status}` : "NO_RESPONSE"),
      };
  }
}
