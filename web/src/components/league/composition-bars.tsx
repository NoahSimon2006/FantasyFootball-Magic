import { PANEL_CLASSES } from "@/components/ui/styles";
import Link from "next/link";

import { teamLabel } from "./format";
import { teamHref } from "./href";
import type { RosterPlayer, Team } from "./types";

const POSITIONS = ["QB", "RB", "WR", "TE"] as const;
type Position = (typeof POSITIONS)[number];

// Written out in full: Tailwind only generates classes it finds as literal strings.
const FILL: Record<Position, string> = {
  QB: "bg-pos-qb text-on-pos",
  RB: "bg-pos-rb text-on-pos",
  WR: "bg-pos-wr text-white",
  TE: "bg-pos-te text-on-pos",
};

/**
 * Below this share a segment is too narrow for its letters at phone width (the bar is
 * ~200px there, so 12% is ~24px), and the letters move to the text alternative only.
 */
const LETTER_MIN_SHARE = 0.12;

export interface Segment {
  position: Position;
  value: number;
  /** 0–1 of the team's QB+RB+WR+TE value. */
  share: number;
}

/**
 * Where a roster's trade value sits: each valued position's sum of player value as a share
 * of the four together (K and DEF carry no value in the model, so they're left out). A
 * roster with no value at all gets zero shares rather than NaN.
 */
export function compositionShares(players: readonly RosterPlayer[]): Segment[] {
  const sums = new Map<Position, number>(POSITIONS.map((p) => [p, 0]));
  for (const { player } of players) {
    const position = player.position as Position;
    if (sums.has(position)) {
      sums.set(position, (sums.get(position) ?? 0) + Math.max(0, player.value));
    }
  }
  const total = [...sums.values()].reduce((sum, value) => sum + value, 0);
  return POSITIONS.map((position) => {
    const value = sums.get(position) ?? 0;
    return { position, value, share: total > 0 ? value / total : 0 };
  });
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** "QB 18%, RB 41%, WR 33%, TE 8%": the bar as text, for screen readers. */
export function describeComposition(segments: readonly Segment[]): string {
  return segments
    .map(({ position, share }) => `${position} ${percent(share)}`)
    .join(", ");
}

/**
 * One stacked bar per team: the share of its roster value at each position, in the
 * Okabe-Ito position colours with the letters inside segments wide enough to hold them.
 * It's a table, so each row reads as the team plus a text description of its bar.
 */
export function CompositionBars({
  teams,
  leagueId,
  owner,
}: {
  teams: readonly Team[];
  leagueId: string;
  owner: string | null;
}) {
  return (
    <div className={`${PANEL_CLASSES} px-4 py-3 sm:px-6`}>
      <table className="w-full text-sm">
        <caption className="sr-only">
          Share of each team’s roster value by position
        </caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Team</th>
            <th scope="col">Value by position</th>
          </tr>
        </thead>
        <tbody>
          {teams.map((team) => {
            const segments = compositionShares(team.players);
            const empty = segments.every((segment) => segment.share === 0);
            const text = empty
              ? "No valued players"
              : describeComposition(segments);
            return (
              <tr key={team.roster_id}>
                <th
                  scope="row"
                  className="w-28 max-w-28 truncate py-2 pr-3 text-left font-semibold sm:w-48 sm:max-w-48"
                >
                  <Link
                    href={teamHref(leagueId, team.roster_id, owner)}
                    className="rounded-sm text-ink hover:underline hover:decoration-ink"
                  >
                    {teamLabel(team)}
                  </Link>
                </th>
                <td className="py-2">
                  <div
                    role="img"
                    aria-label={text}
                    className="flex h-7 w-full gap-0.5 overflow-hidden rounded-md"
                  >
                    {empty ? (
                      <div className="flex-1 bg-well" />
                    ) : (
                      segments
                        .filter((segment) => segment.share > 0)
                        .map((segment) => (
                          <div
                            key={segment.position}
                            data-position={segment.position}
                            className={`flex items-center justify-center overflow-hidden text-xs font-semibold ${FILL[segment.position]}`}
                            style={{ width: `${segment.share * 100}%` }}
                          >
                            {segment.share >= LETTER_MIN_SHARE
                              ? segment.position
                              : null}
                          </div>
                        ))
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
