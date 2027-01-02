import { PANEL_CLASSES } from "@/components/ui/styles";
import type { Outcome } from "@/lib/api/read-api";

import { leaguesHref } from "./href";
import { LeagueList } from "./league-list";
import { LeagueProblem, leaguesProblem } from "./league-problem";
import {
  SECTION_TITLE_CLASSES,
  TEXT_LINK_CLASSES,
} from "@/components/ui/styles";
import type { UserLeagues } from "./types";

/**
 * The results half of /leagues for one username: the season's leagues, a "none this
 * season" state, or the matching problem. Every league link carries the user's Sleeper id
 * as `owner`, so the league page can mark their team.
 */
export function UserLeaguesView({
  result,
  username,
}: {
  result: Outcome<UserLeagues>;
  username: string;
}) {
  if (result.kind !== "ok") {
    return (
      <LeagueProblem
        problem={leaguesProblem(result, username)}
        retryHref={leaguesHref(username)}
      />
    );
  }

  const { season, leagues, user_id } = result.data;
  if (leagues.length === 0) {
    return (
      <section
        aria-labelledby="user-leagues-title"
        className={`${PANEL_CLASSES} px-5 py-8 sm:px-8`}
      >
        <h2 id="user-leagues-title" className={SECTION_TITLE_CLASSES}>
          No {season} leagues for “{username}”
        </h2>
        <p className="mt-2 max-w-prose text-pretty text-ink-muted">
          Sleeper lists no leagues for this user this season. If you joined one
          in the last few minutes, check back shortly.
        </p>
      </section>
    );
  }

  const supported = leagues.filter((league) => league.supported).length;
  return (
    <section aria-labelledby="user-leagues-title" className="pb-12">
      <h2 id="user-leagues-title" className={SECTION_TITLE_CLASSES}>
        {season} leagues for {username}
      </h2>
      <p className="mt-1 text-sm text-pretty text-ink-muted">
        {supported === leagues.length
          ? "Pick a league to rank every team in it."
          : `${supported} of ${leagues.length} can be analyzed. Pick one to rank every team in it.`}{" "}
        Data from{" "}
        <a href="https://sleeper.com" className={TEXT_LINK_CLASSES}>
          Sleeper
        </a>
        .
      </p>
      <div className="mt-4">
        <LeagueList leagues={leagues} owner={user_id} />
      </div>
    </section>
  );
}
