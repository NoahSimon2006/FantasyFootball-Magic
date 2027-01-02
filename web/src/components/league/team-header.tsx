import { PANEL_CLASSES } from "@/components/ui/styles";
import Link from "next/link";

import {
  formatDate,
  formatPoints,
  formatWeeks,
} from "@/components/rankings/format";
import { ordinal } from "@/lib/ordinal";

import type { LeagueAnalysis, Team } from "./types";

/** Underlined text links, the footer's look with the 2px control radius. */
export const TEXT_LINK_CLASSES =
  "rounded-sm font-medium text-ink underline decoration-rule-strong underline-offset-4 hover:decoration-ink";

/** "4–2", or "4–2–1" once the team has a tie. */
export function formatRecord({
  wins,
  losses,
  ties,
}: Pick<Team, "wins" | "losses" | "ties">): string {
  return ties > 0 ? `${wins}–${losses}–${ties}` : `${wins}–${losses}`;
}

/**
 * "3rd of 12". Power ranks carry no `tied` flag, so a tie is read off the league: another
 * team with the same rank makes it "T-3rd of 12".
 */
export function powerRankLabel(team: Team, teams: readonly Team[]): string {
  const sharing = teams.filter(
    (other) => other.power_rank === team.power_rank,
  ).length;
  return `${ordinal(team.power_rank, sharing > 1)} of ${teams.length}`;
}

/** The top of a team page: who the team is, the four numbers that sum it up, and the source. */
export function TeamHeader({
  analysis,
  team,
}: {
  analysis: LeagueAnalysis;
  team: Team;
}) {
  const { league } = analysis;
  const title = team.team_name ?? team.manager;
  const stats = [
    { label: "Power rank", value: powerRankLabel(team, analysis.teams) },
    { label: "Record", value: formatRecord(team) },
    {
      label: "Lineup pts/wk",
      value: formatPoints(team.lineup_points_per_week),
    },
    {
      label: "Value-weighted age",
      value:
        team.value_weighted_age === null
          ? "—"
          : formatPoints(team.value_weighted_age),
    },
  ];

  return (
    <header className="pt-8 pb-8 sm:pt-12">
      <Link
        href={`/leagues/${encodeURIComponent(league.league_id)}`}
        className={`text-sm font-semibold ${TEXT_LINK_CLASSES}`}
      >
        Back to league
      </Link>
      <h1 className="mt-6 text-3xl leading-tight font-bold text-balance wrap-break-word sm:text-4xl">
        {title}
      </h1>
      <p className="mt-2 text-ink-muted">
        {team.team_name ? (
          <>
            <span className="font-semibold text-ink">{team.manager}</span>
            {" · "}
          </>
        ) : null}
        {league.name}
      </p>

      <dl
        className={`${PANEL_CLASSES} mt-6 grid grid-cols-2 gap-px overflow-hidden bg-rule sm:grid-cols-4`}
      >
        {stats.map(({ label, value }) => (
          <div key={label} className="bg-card px-4 py-4 sm:px-6">
            <dt className="text-sm font-medium text-ink-muted">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-3 text-sm text-pretty text-ink-muted">
        Values as of{" "}
        <time dateTime={analysis.snapshot_date}>
          {formatDate(analysis.snapshot_date)}
        </time>
        {" · "}covering {formatWeeks(analysis.from_week, analysis.through_week)}
        {" · "}Data from{" "}
        <a href="https://sleeper.com" className={TEXT_LINK_CLASSES}>
          Sleeper
        </a>
      </p>
    </header>
  );
}
