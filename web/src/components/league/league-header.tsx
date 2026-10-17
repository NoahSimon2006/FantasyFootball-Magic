import Link from "next/link";

import { formatDate } from "@/components/rankings/format";
import { ordinal } from "@/lib/ordinal";

import { FormatChips } from "./format-chips";
import { teamLabel } from "./format";
import { leaguesHref, teamHref } from "./href";
import { TEXT_LINK_CLASSES } from "./styles";
import type { LeagueAnalysis, Team } from "./types";

const KIND_LABELS: Partial<Record<LeagueAnalysis["league"]["kind"], string>> = {
  keeper: "Keeper",
};

/**
 * The top of a league page: the league's name as the page's one <h1>, its format, the
 * date the values are from, and the Sleeper credit (required wherever Sleeper data is
 * shown). When the visitor's team is known, one line says where it stands.
 */
export function LeagueHeader({
  analysis,
  ownerTeam,
  owner,
}: {
  analysis: Pick<
    LeagueAnalysis,
    "league" | "snapshot_date" | "from_week" | "through_week"
  >;
  ownerTeam?: Team;
  owner?: string | null;
}) {
  const { league } = analysis;
  const kind = KIND_LABELS[league.kind];
  return (
    <header className="pt-8 pb-6 sm:pt-12 sm:pb-8">
      <p className="text-sm">
        <Link href={leaguesHref()} className={TEXT_LINK_CLASSES}>
          Your leagues
        </Link>
      </p>
      <h1 className="mt-3 font-display text-4xl leading-tight font-bold text-balance text-ink sm:text-5xl">
        {league.name}
      </h1>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <FormatChips format={league.league_format} />
        {kind ? (
          <span className="rounded-xs bg-well px-1.5 py-0.5 text-xs font-medium text-ink-muted">
            {kind}
          </span>
        ) : null}
      </div>
      <p className="mt-3 text-sm text-pretty text-ink-muted">
        Values as of{" "}
        <time dateTime={analysis.snapshot_date}>
          {formatDate(analysis.snapshot_date)}
        </time>
        {" · "}Weeks {analysis.from_week}–{analysis.through_week}
        {" · "}Data from{" "}
        <a href="https://sleeper.com" className={TEXT_LINK_CLASSES}>
          Sleeper
        </a>
      </p>
      {ownerTeam ? (
        <p className="mt-4 text-pretty text-ink">
          Your team,{" "}
          <Link
            href={teamHref(league.league_id, ownerTeam.roster_id, owner)}
            className={`${TEXT_LINK_CLASSES} font-semibold`}
          >
            {teamLabel(ownerTeam)}
          </Link>
          , is {ordinal(ownerTeam.power_rank)} of{" "}
          {analysis.league.league_format.teams} in projected points per week.
        </p>
      ) : null}
    </header>
  );
}
