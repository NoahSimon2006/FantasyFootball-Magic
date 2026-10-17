import Link from "next/link";

import { FormatChips } from "./format-chips";
import { leagueHref } from "./href";
import { TEXT_LINK_CLASSES } from "./styles";
import type { LeagueKind, LeagueSummary } from "./types";

const STATUS_LABELS: Record<string, string> = {
  pre_draft: "Draft not started",
  drafting: "Drafting",
  in_season: "In season",
  complete: "Season over",
};

const KIND_LABELS: Partial<Record<LeagueKind, string>> = {
  keeper: "Keeper",
  dynasty: "Dynasty",
};

/** Sleeper's league status in words; an unknown status is shown as Sleeper sent it. */
export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

/**
 * A user's leagues as a ruled list. A league we can analyze links to its page, carrying
 * `owner` (the user's Sleeper id) so that page can mark the user's team. A league we
 * can't is still listed, so nobody wonders where it went, but it isn't a link, and the
 * reason is right under its name.
 */
export function LeagueList({
  leagues,
  owner,
}: {
  leagues: readonly LeagueSummary[];
  owner: string;
}) {
  return (
    <ul className="border-y border-rule">
      {leagues.map((league) => {
        const kind = KIND_LABELS[league.kind];
        return (
          <li
            key={league.league_id}
            className="border-t border-rule py-3.5 first:border-t-0"
          >
            {league.supported ? (
              <Link
                href={leagueHref(league.league_id, owner)}
                className={`${TEXT_LINK_CLASSES} text-base font-semibold`}
              >
                {league.name}
              </Link>
            ) : (
              <span className="text-base font-semibold text-ink-muted">
                {league.name}
              </span>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-ink-muted">
              <FormatChips format={league.league_format} />
              {kind ? <span>{kind}</span> : null}
              <span>{statusLabel(league.status)}</span>
            </div>
            {!league.supported ? (
              <p className="mt-1.5 text-sm text-pretty text-ink-muted">
                {league.unsupported_reason ?? "This league can’t be analyzed."}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
