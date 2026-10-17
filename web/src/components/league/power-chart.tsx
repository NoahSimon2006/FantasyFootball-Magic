import Link from "next/link";

import { formatPoints } from "@/components/rankings/format";
import { linearScale, niceTicks } from "@/lib/charts/scale";

import { formatRecord, median, teamLabel } from "./format";
import { teamHref } from "./href";
import { LABEL_CLASSES } from "./styles";
import type { Team } from "./types";
import { YouTag } from "./you-tag";

/** SVG drawing height of a bar row; the bar cell is exactly this tall so the median line joins up. */
const ROW_HEIGHT = 48;
const BAR_HEIGHT = 18;

/**
 * Where the x axis starts: about 5% under the weakest team, so the bars show the gaps
 * between teams (the part that matters, e.g. 95 to 125 pts/wk) instead of a wall of
 * near-equal bars from zero. A league at or below zero keeps a zero baseline.
 */
export function axisStart(lowest: number): number {
  return lowest > 0 ? Math.floor(lowest * 0.95) : Math.min(0, lowest);
}

/**
 * Power rankings: one row per team in power-rank order, x = projected points per week of
 * its best legal lineup. It's a real <table> (rank, team, points), so screen readers get
 * rows and numbers; the bar is an aria-hidden SVG in the points cell. Bars are ink at
 * 20%, the visitor's team solid ink (and labelled "You"), and the 2px signal-yellow line
 * is the league median: the line to beat.
 */
export function PowerChart({
  teams,
  leagueId,
  ownerRosterId = null,
  owner = null,
}: {
  teams: readonly Team[];
  leagueId: string;
  /** The visitor's roster, highlighted; null when unknown. */
  ownerRosterId?: number | null;
  /** Carried on team links (see href.ts). */
  owner?: string | null;
}) {
  if (teams.length === 0) return null;
  const rows = [...teams].sort(
    (a, b) => a.power_rank - b.power_rank || a.roster_id - b.roster_id,
  );
  const points = rows.map((team) => team.lineup_points_per_week);
  const highest = Math.max(...points);
  const start = axisStart(Math.min(...points));
  const leagueMedian = median(points);
  // Percent of the bar track, clamped so a stray value can't draw outside its cell.
  const x = linearScale([start, highest], [0, 100], { clamp: true });
  const ticks = niceTicks(start, highest, 4);
  const medianX = x(leagueMedian);
  const zeroBased = start === 0;

  return (
    <table className="w-full border-collapse text-left">
      <caption className="mt-3 caption-bottom text-left text-sm text-pretty text-ink-muted">
        Projected points per week from each team’s best legal lineup.{" "}
        {zeroBased
          ? null
          : `The axis starts at ${start}, not zero, so bar lengths show the gaps between teams. `}
        The yellow line is the league median, {formatPoints(leagueMedian)}.
      </caption>
      <thead>
        <tr className="border-b border-rule">
          <th
            scope="col"
            className={`${LABEL_CLASSES} w-8 py-2 pr-2 text-right`}
          >
            Rank
          </th>
          <th scope="col" className={`${LABEL_CLASSES} py-2 pr-3`}>
            Team
          </th>
          <th scope="col" className={`${LABEL_CLASSES} w-full py-2 pl-2`}>
            <span className="flex flex-wrap items-center justify-between gap-x-3">
              <span>Points per week</span>
              <span className="flex items-center gap-1.5 font-medium tracking-normal normal-case">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 4 14"
                  className="h-3.5 w-1 shrink-0"
                >
                  <rect width="2" height="14" x="1" className="fill-signal" />
                </svg>
                Median {formatPoints(leagueMedian)}
              </span>
            </span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((team) => {
          const isOwner = team.roster_id === ownerRosterId;
          const barX = x(team.lineup_points_per_week);
          return (
            <tr
              key={team.roster_id}
              data-owner={isOwner || undefined}
              className="border-t border-rule first:border-t-0 focus-within:bg-well hover:bg-well"
            >
              <td className="py-0 pr-2 text-right align-middle font-mono text-sm text-ink-muted">
                {team.power_rank}
              </td>
              <th scope="row" className="py-0 pr-3 align-middle font-normal">
                {/* Long team names truncate here (a cell's own max-width is ignored by tables). */}
                <div className="max-w-34 sm:max-w-64">
                  <div className="flex items-center gap-1.5">
                    <Link
                      href={teamHref(leagueId, team.roster_id, owner)}
                      className="min-w-0 truncate rounded-xs text-sm font-semibold text-ink underline decoration-transparent underline-offset-4 hover:decoration-signal hover:decoration-2"
                    >
                      {teamLabel(team)}
                    </Link>
                    {isOwner ? <YouTag /> : null}
                  </div>
                  <div className="truncate text-xs text-ink-muted">
                    {team.team_name ? `${team.manager} · ` : null}
                    <span className="font-mono">{formatRecord(team)}</span>
                  </div>
                </div>
              </th>
              <td className="h-12 p-0 pl-2 align-middle">
                {/* Room on the right for the longest bar's value label. */}
                <div className="relative pr-14">
                  <svg
                    aria-hidden="true"
                    viewBox={`0 0 100 ${ROW_HEIGHT}`}
                    preserveAspectRatio="none"
                    className="block h-12 w-full overflow-visible"
                  >
                    <rect
                      data-testid="power-bar"
                      x="0"
                      y={(ROW_HEIGHT - BAR_HEIGHT) / 2}
                      width={barX}
                      height={BAR_HEIGHT}
                      className="fill-ink"
                      fillOpacity={isOwner ? 1 : 0.2}
                    />
                    <line
                      data-testid="median-line"
                      x1={medianX}
                      x2={medianX}
                      y1="0"
                      y2={ROW_HEIGHT}
                      className="stroke-signal"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  <span
                    className="absolute top-1/2 -translate-y-1/2 pl-1.5 font-mono text-sm text-ink [text-shadow:0_0_3px_var(--color-paper),0_0_3px_var(--color-paper),0_0_3px_var(--color-paper)]"
                    style={{ left: `calc((100% - 3.5rem) * ${barX / 100})` }}
                  >
                    {formatPoints(team.lineup_points_per_week)}
                  </span>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
      {ticks.length > 1 ? (
        // The axis: tick values under the bar column. Hidden from screen readers, which
        // read each row's exact number instead.
        <tfoot aria-hidden="true">
          <tr className="border-t border-rule">
            <td />
            <td />
            <td className="p-0 pl-2">
              <div className="relative h-6 pr-14">
                {ticks.map((tick) => (
                  <span
                    key={tick}
                    className="absolute top-1 -translate-x-1/2 font-mono text-xs text-ink-faint"
                    style={{ left: `calc((100% - 3.5rem) * ${x(tick) / 100})` }}
                  >
                    {tick}
                  </span>
                ))}
              </div>
            </td>
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}
