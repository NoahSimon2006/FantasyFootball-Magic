"use client";

import Link from "next/link";
import { useState } from "react";

import { formatPoints } from "@/components/rankings/format";
import { HEAT_STEPS, heatStep, heatVar } from "@/lib/charts/diverging";
import { ordinal } from "@/lib/ordinal";

import { teamLabel } from "./format";
import { teamHref } from "./href";
import {
  GRADE_POSITIONS,
  type Grade,
  type GradePosition,
  type Team,
} from "./types";
import { YouTag } from "./you-tag";

type SortKey = "power" | GradePosition;
type SortDirection = "ascending" | "descending";
type Sort = { key: SortKey; direction: SortDirection };

const COLUMN_LABELS: Record<GradePosition, string> = {
  QB: "QB",
  RB: "RB",
  WR: "WR",
  TE: "TE",
  BENCH: "Bench",
};

const POWER_ORDER: Sort = { key: "power", direction: "ascending" };

/**
 * What a cell means, in words: its title (hover) and its accessible name.
 * "RB: 41.2 pts/wk over replacement, 2nd of 12", "… tied for 2nd of 12", and for the
 * bench, whose score is trade value, "Bench: 64.2 in trade value, 2nd of 12".
 */
export function gradeLabel(grade: Grade): string {
  const place = `${grade.tied ? "tied for " : ""}${ordinal(grade.rank)} of ${grade.of}`;
  const score = formatPoints(grade.score);
  return grade.position === "BENCH"
    ? `Bench: ${score} in trade value, ${place}`
    : `${grade.position}: ${score} pts/wk over replacement, ${place}`;
}

function gradeFor(team: Team, position: GradePosition): Grade | undefined {
  return team.grades.find((grade) => grade.position === position);
}

// A team without a grade for the sorted group goes last (first when reversed).
function sortValue(team: Team, key: SortKey): number {
  if (key === "power") return team.power_rank;
  return gradeFor(team, key)?.rank ?? Number.MAX_SAFE_INTEGER;
}

function sortTeams(teams: readonly Team[], sort: Sort): Team[] {
  const sign = sort.direction === "ascending" ? 1 : -1;
  return [...teams].sort(
    (a, b) =>
      sign * (sortValue(a, sort.key) - sortValue(b, sort.key)) ||
      a.power_rank - b.power_rank ||
      a.roster_id - b.roster_id,
  );
}

/**
 * The position-group heatmap: one row per team (power order by default), one column per
 * starting group plus the bench. Each cell's headline is the team's rank in that group
 * within this league ("2nd", "T-3rd"); the number under it is the score the rank comes
 * from. The background only shades the cell by how far the score sits from the league's
 * average (blue above, orange below), so the rank never depends on reading a color.
 *
 * It's a client component only for sorting: the column headers are buttons that reorder
 * the rows and set `aria-sort`. On a narrow screen the table scrolls inside its frame,
 * with the team column pinned, and the page itself never scrolls sideways.
 */
export function GradeHeatmap({
  teams,
  leagueId,
  ownerRosterId = null,
  owner = null,
}: {
  teams: readonly Team[];
  leagueId: string;
  /** The visitor's roster, marked; null when unknown. */
  ownerRosterId?: number | null;
  /** Carried on team links (see href.ts). */
  owner?: string | null;
}) {
  const [sort, setSort] = useState<Sort>(POWER_ORDER);
  if (teams.length === 0) return null;

  const rows = sortTeams(teams, sort);
  const teamCount = teams.length;

  function sortBy(key: SortKey) {
    setSort((current) =>
      current.key === key
        ? {
            key,
            direction:
              current.direction === "ascending" ? "descending" : "ascending",
          }
        : { key, direction: "ascending" },
    );
  }

  return (
    <figure>
      <div
        role="region"
        aria-label="Position group ranks (scrolls sideways)"
        tabIndex={0}
        className="overflow-x-auto overscroll-x-contain border-y border-rule"
      >
        <table className="w-full min-w-136 border-separate border-spacing-0 text-left">
          <caption className="sr-only">
            Position group ranks within this league, of {teamCount} teams
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                aria-sort={sort.key === "power" ? sort.direction : undefined}
                className="sticky left-0 z-10 border-b border-rule bg-paper py-1 pr-3"
              >
                <SortButton
                  label="Team"
                  active={sort.key === "power"}
                  direction={sort.direction}
                  onClick={() => sortBy("power")}
                />
              </th>
              {GRADE_POSITIONS.map((position) => (
                <th
                  key={position}
                  scope="col"
                  aria-sort={sort.key === position ? sort.direction : undefined}
                  className="w-[13%] border-b border-rule py-1 text-center"
                >
                  <SortButton
                    label={COLUMN_LABELS[position]}
                    active={sort.key === position}
                    direction={sort.direction}
                    onClick={() => sortBy(position)}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((team) => {
              const isOwner = team.roster_id === ownerRosterId;
              return (
                <tr key={team.roster_id} data-owner={isOwner || undefined}>
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-t border-rule bg-paper py-0 pr-3 pl-2.5 align-middle font-normal"
                  >
                    {isOwner ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-0.5 bg-ink"
                      />
                    ) : null}
                    <div className="flex max-w-36 items-center gap-2 sm:max-w-60">
                      <span className="w-5 shrink-0 text-right font-mono text-sm text-ink-muted">
                        {team.power_rank}
                      </span>
                      <Link
                        href={teamHref(leagueId, team.roster_id, owner)}
                        className="min-w-0 truncate rounded-xs text-sm font-semibold text-ink underline decoration-transparent underline-offset-4 hover:decoration-signal hover:decoration-2"
                      >
                        {teamLabel(team)}
                      </Link>
                      {isOwner ? <YouTag /> : null}
                    </div>
                  </th>
                  {GRADE_POSITIONS.map((position) => (
                    <GradeCell
                      key={position}
                      position={position}
                      grade={gradeFor(team, position)}
                    />
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <figcaption className="mt-3 flex flex-col gap-3 text-sm text-pretty text-ink-muted sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <p className="max-w-prose">
          Each team’s rank in each group, of {teamCount}: ranks are within this
          league only. Under the rank is the score it comes from: starters’
          projected points per week over replacement, or for Bench, the bench’s
          trade value. The color shows how far a score is from the league
          average, blue above and orange below.
        </p>
        <HeatLegend />
      </figcaption>
    </figure>
  );
}

function GradeCell({
  position,
  grade,
}: {
  position: GradePosition;
  grade: Grade | undefined;
}) {
  if (!grade) {
    const label = `${COLUMN_LABELS[position]}: not graded`;
    return (
      <td
        title={label}
        aria-label={label}
        className="border-t-2 border-l-2 border-paper bg-well text-center align-middle text-sm text-ink-muted"
      >
        <span aria-hidden="true">–</span>
      </td>
    );
  }
  const step = heatStep(grade.z);
  const label = gradeLabel(grade);
  return (
    <td
      title={label}
      aria-label={label}
      data-heat={step}
      // A CSS variable, not a class: the step picks one of the seven heat tokens.
      style={{ backgroundColor: heatVar(step) }}
      className="h-14 border-t-2 border-l-2 border-paper px-1 text-center align-middle text-ink"
    >
      <span className="block text-sm leading-5 font-semibold">
        {ordinal(grade.rank, grade.tied)}
      </span>
      <span className="block font-mono text-xs leading-4">
        {formatPoints(grade.score)}
      </span>
    </td>
  );
}

function SortButton({
  label,
  active,
  direction,
  onClick,
}: {
  label: string;
  active: boolean;
  direction: SortDirection;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-11 items-center gap-1 rounded-xs px-1 text-xs font-semibold tracking-[0.06em] uppercase hover:text-ink ${active ? "text-ink" : "text-ink-muted"}`}
    >
      {label}
      <SortGlyph active={active} direction={direction} />
    </button>
  );
}

/** Two stacked triangles; the one for the current direction is solid when sorted. */
function SortGlyph({
  active,
  direction,
}: {
  active: boolean;
  direction: SortDirection;
}) {
  const up = active && direction === "ascending";
  const down = active && direction === "descending";
  return (
    <svg aria-hidden="true" viewBox="0 0 8 12" className="h-3 w-2 shrink-0">
      <path
        d="M4 0 8 5H0Z"
        className="fill-current"
        fillOpacity={up ? 1 : 0.3}
      />
      <path
        d="M4 12 0 7h8Z"
        className="fill-current"
        fillOpacity={down ? 1 : 0.3}
      />
    </svg>
  );
}

/** The seven heat steps, orange (below average) to blue (above). Decoration only. */
function HeatLegend() {
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center gap-2 text-xs"
    >
      Below average
      <span className="flex">
        {HEAT_STEPS.map((step) => (
          <span
            key={step}
            className="size-4 border border-rule first:rounded-l-xs last:rounded-r-xs"
            style={{ backgroundColor: heatVar(step) }}
          />
        ))}
      </span>
      Above
    </span>
  );
}
