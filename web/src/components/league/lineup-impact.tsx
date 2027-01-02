import { PANEL_CLASSES } from "@/components/ui/styles";
import { formatPoints } from "@/components/rankings/format";
import type { components } from "@/lib/api/schema";

import { SignedDelta } from "./signed-delta";
import { LABEL_CLASSES } from "@/components/ui/styles";

type LineupImpactOut = components["schemas"]["LineupImpactOut"];

const POSITION_ORDER = ["QB", "RB", "WR", "TE"];

/** Positions in lineup order (QB, RB, WR, TE), then any other slot the API names (FLEX…). */
export function positionChanges(
  byPosition: LineupImpactOut["by_position"],
): [string, number][] {
  const rank = (position: string) => {
    const index = POSITION_ORDER.indexOf(position);
    return index === -1 ? POSITION_ORDER.length : index;
  };
  return Object.entries(byPosition).sort(
    ([a], [b]) => rank(a) - rank(b) || a.localeCompare(b),
  );
}

/**
 * The largest per-position change across `impacts`, so both teams' bars share one scale and
 * can be compared. Never below 1 pt, so tiny changes don't fill the whole bar.
 */
export function impactScale(...impacts: LineupImpactOut[]): number {
  const changes = impacts.flatMap((impact) =>
    Object.values(impact.by_position).map(Math.abs),
  );
  return Math.max(1, ...changes);
}

/**
 * How one team's best weekly lineup changes in a trade: Before → After, a diverging bar per
 * position (rise right in blue, fall left in orange, always with a sign and arrow), and any
 * player the team must drop to make room.
 */
export function LineupImpact({
  impact,
  teamName,
  scale = impactScale(impact),
}: {
  impact: LineupImpactOut;
  teamName: string;
  /** Points that span half the bar; pass `impactScale(a, b)` to compare two teams. */
  scale?: number;
}) {
  const rows = positionChanges(impact.by_position);
  return (
    <section
      aria-label={`${teamName} lineup`}
      className={`${PANEL_CLASSES} p-5 sm:p-6`}
    >
      <h3 className="font-semibold text-ink">{teamName}</h3>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-3 text-sm">
        <span className="text-2xl font-semibold text-ink">
          {formatPoints(impact.before)}
          {" → "}
          {formatPoints(impact.after)}
        </span>
        <span className="text-ink-muted">pts/wk</span>
        <SignedDelta change={impact.change} />
      </p>

      {rows.length > 0 ? (
        <table className="mt-3 w-full text-sm">
          <caption className={`${LABEL_CLASSES} text-left`}>
            Change by position, pts/wk
          </caption>
          <tbody>
            {rows.map(([position, change]) => {
              const width = `${(Math.min(Math.abs(change), scale) / scale) * 50}%`;
              return (
                <tr
                  key={position}
                  className="border-b border-rule last:border-b-0"
                >
                  <th
                    scope="row"
                    className="w-12 py-1.5 text-left font-semibold"
                  >
                    {position}
                  </th>
                  <td className="py-1.5" aria-hidden="true">
                    <div className="relative h-3">
                      <div className="absolute inset-y-0 left-1/2 w-px bg-rule-strong" />
                      {change !== 0 ? (
                        <div
                          data-testid={`bar-${position}`}
                          className={`absolute inset-y-0 ${change > 0 ? "left-1/2 rounded-r-sm bg-rise" : "right-1/2 rounded-l-sm bg-fall"}`}
                          style={{ width }}
                        />
                      ) : null}
                    </div>
                  </td>
                  <td className="w-24 py-1.5 pl-3 text-right">
                    <SignedDelta change={change} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}

      <p className="mt-3 text-sm text-ink-muted">
        {impact.dropped.length > 0 ? (
          <>
            Must drop{" "}
            {impact.dropped.map((player, index) => (
              <span key={player.player_id}>
                {index > 0 ? ", " : null}
                <span className="font-semibold text-ink">{player.name}</span> (
                {player.position})
              </span>
            ))}{" "}
            to make room.
          </>
        ) : (
          "No drop needed: the roster has room."
        )}
      </p>
    </section>
  );
}
