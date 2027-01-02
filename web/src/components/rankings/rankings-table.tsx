import { positionFill } from "@/components/ui/position-badge";
import {
  describeForm,
  formatPoints,
  hasNoProjection,
  NO_PROJECTION,
} from "./format";
import { PlayerName } from "./player-name";
import { ThisWeek } from "./this-week";
import {
  TABLE_CELL_CLASSES as CELL_CLASSES,
  TABLE_FRAME_CLASSES,
  TABLE_HEAD_CLASSES as HEAD_CLASSES,
  NUMERIC_CELL_CLASSES as NUMERIC,
} from "@/components/ui/styles";
import type { PlayerValue } from "./types";

/** Bar length as a share of the page's top value, kept within 0–1. */
export function valueShare(value: number, topValue: number): number {
  if (topValue <= 0) return 0;
  return Math.min(1, Math.max(0, value / topValue));
}

/**
 * One page of ranked players. Each value gets a thin bar in its position's colour on a shared left baseline
 * (replacement level, value 0), so the drop-offs between tiers read at a glance. The bar is
 * decoration only: the number beside it carries the value.
 */
export function RankingsTable({
  players,
  caption,
}: {
  players: readonly PlayerValue[];
  caption: string;
}) {
  const week = players[0]?.this_week.week;
  const topValue = Math.max(0, ...players.map((player) => player.value));

  return (
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className={TABLE_FRAME_CLASSES}
    >
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className={`${HEAD_CLASSES} w-12 text-right`}>
              Rank
            </th>
            <th scope="col" className={HEAD_CLASSES}>
              Player
            </th>
            {/* A phone has room for the overall numbers only. */}
            <th
              scope="col"
              className={`${HEAD_CLASSES} hidden text-right md:table-cell`}
            >
              Scored per game
            </th>
            <th
              scope="col"
              className={`${HEAD_CLASSES} hidden text-right sm:table-cell`}
            >
              {week === undefined ? "This week" : `Week ${week}`}
              <span className="sr-only"> projected points</span>
            </th>
            <th scope="col" className={`${HEAD_CLASSES} text-right`}>
              Rest of season
              <span className="sr-only"> expected points</span>
            </th>
            <th scope="col" className={HEAD_CLASSES}>
              Value
              {/* Too wide for a phone, where it would push the bars off the edge. */}
              <span className="sr-only font-normal sm:not-sr-only sm:block">
                pts over replacement
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {players.map((player) => (
            <tr
              key={player.player_id}
              className="border-t border-rule transition-colors duration-150 hover:bg-paper"
            >
              <td className={`${CELL_CLASSES} ${NUMERIC} text-ink-muted`}>
                {player.overall_rank ?? "—"}
              </td>
              <th scope="row" className={`${CELL_CLASSES} font-normal`}>
                <PlayerName player={player} />
              </th>
              <td
                className={`${CELL_CLASSES} ${NUMERIC} hidden text-ink-muted md:table-cell`}
              >
                <span aria-hidden="true">
                  {player.form
                    ? formatPoints(player.form.points_per_game)
                    : "—"}
                  {player.form ? (
                    <span className="block text-xs whitespace-nowrap">
                      {player.form.games}{" "}
                      {player.form.games === 1 ? "game" : "games"},{" "}
                      {player.form.season}
                    </span>
                  ) : null}
                </span>
                <span className="sr-only">{describeForm(player.form)}</span>
              </td>
              <td className={`${CELL_CLASSES} ${NUMERIC} hidden sm:table-cell`}>
                <ThisWeek week={player.this_week} />
              </td>
              {hasNoProjection(player) ? (
                <td colSpan={2} className={`${CELL_CLASSES} text-ink-muted`}>
                  {NO_PROJECTION}
                </td>
              ) : (
                <>
                  <td className={`${CELL_CLASSES} ${NUMERIC}`}>
                    {formatPoints(player.ros_points)}
                  </td>
                  <td className={CELL_CLASSES}>
                    <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                      <span
                        aria-hidden="true"
                        className="block h-2 w-10 shrink-0 overflow-hidden rounded-full bg-well sm:w-20 lg:w-48"
                      >
                        <span
                          data-testid="value-bar"
                          className={`block h-full rounded-full ${positionFill(player.position)}`}
                          style={{
                            width: `${(valueShare(player.value, topValue) * 100).toFixed(1)}%`,
                          }}
                        />
                      </span>
                      <span className="font-semibold text-ink">
                        {formatPoints(player.value)}
                      </span>
                    </div>
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
