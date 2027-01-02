import { formatPoints } from "@/components/rankings/format";

import { PositionBadge } from "@/components/ui/position-badge";
import { MESSAGE_CLASSES, TABLE_FRAME_CLASSES } from "@/components/ui/styles";
import type { RosterPlayer, RosterRole } from "./types";

/** Group order: the valued positions first, then what Sleeper rosters but we don't value. */
const POSITION_ORDER = ["QB", "RB", "WR", "TE", "K", "DEF"];

const ROLE_LABEL: Record<RosterRole, string> = {
  starter: "Starter",
  bench: "Bench",
  reserve: "Reserve",
};

export interface RosterGroup {
  position: string;
  players: RosterPlayer[];
}

/**
 * Players grouped by position: QB, RB, WR, TE, K, DEF, then any other position (IDP, unknown)
 * alphabetically. Each group keeps the order it was given (the API sends value order).
 */
export function groupByPosition(
  players: readonly RosterPlayer[],
): RosterGroup[] {
  const groups = new Map<string, RosterPlayer[]>();
  for (const player of players) {
    const position = player.player.position;
    groups.set(position, [...(groups.get(position) ?? []), player]);
  }
  const rank = (position: string) => {
    const index = POSITION_ORDER.indexOf(position);
    return index === -1 ? POSITION_ORDER.length : index;
  };
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([position, members]) => ({ position, players: members }));
}

/** A 0–1 share as a whole percent: 0.909 → "91%". Out-of-range input is pinned to 0–100%. */
export function formatShare(share: number): string {
  return `${Math.round(Math.min(1, Math.max(0, share)) * 100)}%`;
}

const HEAD =
  "px-2 py-3 align-bottom text-xs font-medium text-ink-muted first:pl-4 last:pr-4 sm:first:pl-6 sm:last:pr-6";
const CELL =
  "px-2 py-2.5 align-middle first:pl-4 last:pr-4 sm:first:pl-6 sm:last:pr-6";
const NUMBER = `${CELL} text-right font-medium`;
const SUBLABEL = "block font-normal";

function PlayerRow({ entry }: { entry: RosterPlayer }) {
  const { player, valued } = entry;
  const team = player.team ?? "FA";

  return (
    <tr className="border-t border-rule transition-colors duration-150 hover:bg-paper">
      <th
        scope="row"
        className={`${CELL} font-semibold ${valued ? "text-ink" : "text-ink-muted"}`}
      >
        {player.name}
        {/* On phones the Team column is hidden, so the team rides under the name. */}
        <span className="block text-xs font-normal text-ink-muted sm:hidden">
          {team}
        </span>
      </th>
      <td className={`${CELL} hidden text-ink-muted sm:table-cell`}>{team}</td>
      {valued ? (
        <>
          <td className={`${CELL} text-ink`}>{ROLE_LABEL[entry.role]}</td>
          <td className={`${NUMBER} text-ink`}>
            {formatShare(entry.start_share)}
          </td>
          <td className={`${NUMBER} text-ink`}>
            {formatPoints(entry.lineup_cost)}
          </td>
          <td className={`${NUMBER} text-ink`}>{formatPoints(player.value)}</td>
        </>
      ) : (
        // Zeros would read as "worthless"; the truth is that we have no projection for him.
        <td colSpan={4} className={`${CELL} text-right text-ink-muted`}>
          not valued
        </td>
      )}
    </tr>
  );
}

/**
 * A team's roster grouped by position. For each player: whether he is in this week's best
 * lineup, the share of the remaining weeks he starts, the points per week the lineup loses
 * without him, and his trade value. A star on a bye this week reads "Bench" with a high
 * start share, which is the point of showing both.
 */
export function RosterTable({
  players,
  caption,
}: {
  players: readonly RosterPlayer[];
  caption: string;
}) {
  const groups = groupByPosition(players);

  return (
    <section aria-labelledby="roster-heading" className="mt-12">
      <h2 id="roster-heading" className="text-xl font-semibold text-ink">
        Roster
      </h2>

      {groups.length === 0 ? (
        <p className={`${MESSAGE_CLASSES} mt-4`}>No players on this roster.</p>
      ) : (
        <>
          <div
            role="region"
            aria-label={caption}
            tabIndex={0}
            className={`${TABLE_FRAME_CLASSES} mt-4`}
          >
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">{caption}</caption>
              <thead>
                <tr>
                  <th scope="col" className={HEAD}>
                    Player
                  </th>
                  <th scope="col" className={`${HEAD} hidden sm:table-cell`}>
                    Team
                  </th>
                  <th scope="col" className={HEAD}>
                    This week
                  </th>
                  <th scope="col" className={`${HEAD} text-right`}>
                    Starts
                    <span className={SUBLABEL}>of weeks</span>
                  </th>
                  <th scope="col" className={`${HEAD} text-right`}>
                    Lineup cost
                    <span className={SUBLABEL}>pts/wk</span>
                  </th>
                  <th scope="col" className={`${HEAD} text-right`}>
                    Value
                    <span className={SUBLABEL}>trade</span>
                  </th>
                </tr>
              </thead>
              {groups.map(({ position, players: members }) => (
                <tbody key={position}>
                  <tr className="border-t border-rule">
                    <th
                      scope="rowgroup"
                      colSpan={6}
                      className="px-4 pt-5 pb-2 text-sm font-semibold text-ink sm:px-6"
                    >
                      <span className="flex items-center gap-2.5">
                        <PositionBadge position={position} />
                        <span className="font-medium text-ink-muted">
                          {members.length}
                        </span>
                      </span>
                    </th>
                  </tr>
                  {members.map((entry) => (
                    <PlayerRow key={entry.player.player_id} entry={entry} />
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          <p className="mt-3 max-w-prose text-sm text-pretty text-ink-muted">
            <strong className="font-semibold text-ink">This week</strong> says
            whether he is in this week&rsquo;s best lineup;{" "}
            <strong className="font-semibold text-ink">Starts</strong> is the
            share of the remaining weeks he is in it.{" "}
            <strong className="font-semibold text-ink">Lineup cost</strong> is
            the points per week the best lineup loses without him.{" "}
            <strong className="font-semibold text-ink">Value</strong> is trade
            value: projected points over a replacement-level player. Kickers,
            defenses and IDP aren&rsquo;t valued.
          </p>
        </>
      )}
    </section>
  );
}
