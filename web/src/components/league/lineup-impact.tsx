import { formatPoints } from "@/components/rankings/format";
import { LABEL_CLASSES, PANEL_CLASSES } from "@/components/ui/styles";

import { SignedDelta } from "./signed-delta";
import type { LineupImpactOut } from "./types";

type Seat = LineupImpactOut["seats"][number];
type SeatPlayer = NonNullable<Seat["before"]>;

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

/** Sleeper's slot codes as people say them; the rest (QB, RB, FLEX…) already read well. */
const SLOT_LABEL: Record<string, string> = {
  SUPER_FLEX: "SFLEX",
  REC_FLEX: "W/T",
  WRRB_FLEX: "W/R",
};

const LIST = new Intl.ListFormat("en-US", {
  style: "long",
  type: "conjunction",
});

/** Who starts only after the trade, and who started only before it. */
export function lineupMoves(seats: readonly Seat[]): {
  starts: SeatPlayer[];
  stops: SeatPlayer[];
} {
  const before = seats.flatMap((seat) => seat.before ?? []);
  const after = seats.flatMap((seat) => seat.after ?? []);
  const missing = (from: SeatPlayer[], other: SeatPlayer[]) =>
    from.filter((p) => !other.some((o) => o.player_id === p.player_id));
  return { starts: missing(after, before), stops: missing(before, after) };
}

/**
 * How one team's best weekly lineup changes in a trade: Before → After, a diverging bar per
 * position (rise right in blue, fall left in orange, always with a sign and arrow), who sits
 * in each starting spot, and any player the team must drop to make room.
 */
export function LineupImpact({
  impact,
  teamName,
  traded = [],
  scale = impactScale(impact),
}: {
  impact: LineupImpactOut;
  teamName: string;
  /** Ids in the trade: someone who stops starting was either traded away or benched. */
  traded?: readonly string[];
  /** Points that span half the bar; pass `impactScale(a, b)` to compare two teams. */
  scale?: number;
}) {
  const rows = positionChanges(impact.by_position);
  return (
    <section aria-label={teamName} className={`${PANEL_CLASSES} p-5 sm:p-6`}>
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

      <Seats seats={impact.seats} traded={traded} />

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

function Seats({
  seats,
  traded,
}: {
  seats: readonly Seat[];
  traded: readonly string[];
}) {
  if (seats.length === 0) return null;
  const { starts, stops } = lineupMoves(seats);
  const benched = stops.filter((p) => !traded.includes(p.player_id));
  const gone = stops.filter((p) => traded.includes(p.player_id));
  const names = (players: SeatPlayer[]) =>
    LIST.format(players.map((player) => player.name));
  return (
    <div className="mt-5">
      <p className="text-sm text-pretty text-ink">
        {starts.length + stops.length === 0
          ? "The same players start as before."
          : [
              starts.length > 0 ? `Starts now: ${names(starts)}.` : null,
              benched.length > 0
                ? `Goes to the bench: ${names(benched)}.`
                : null,
              gone.length > 0
                ? `Traded out of the lineup: ${names(gone)}.`
                : null,
            ]
              .filter((part) => part !== null)
              .join(" ")}
      </p>
      <table className="mt-3 w-full table-fixed text-sm">
        <caption className={`${LABEL_CLASSES} pb-1 text-left`}>
          Starters in a normal week, with everyone playing
        </caption>
        <thead className="text-xs text-ink-muted">
          <tr className="border-b border-rule">
            <th scope="col" className="w-14 py-1.5 text-left font-medium">
              Spot
            </th>
            <th scope="col" className="py-1.5 text-left font-medium">
              Before
            </th>
            <th scope="col" className="py-1.5 pl-3 text-left font-medium">
              After
            </th>
          </tr>
        </thead>
        <tbody>
          {seats.map(({ slot, before, after }, index) => {
            const changed = before?.player_id !== after?.player_id;
            return (
              // A lineup can have two RB spots, so the slot alone isn't unique.
              <tr key={`${slot}-${index}`} className="border-b border-rule">
                <th
                  scope="row"
                  className="py-2 text-left align-top font-semibold"
                >
                  {SLOT_LABEL[slot] ?? slot}
                </th>
                <td className="py-2 align-top text-ink-muted">
                  <SeatCell player={before} />
                </td>
                <td
                  className={`py-2 pl-3 align-top ${changed ? "font-semibold text-ink" : "text-ink-muted"}`}
                >
                  <SeatCell player={after} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SeatCell({ player }: { player: SeatPlayer | null }) {
  if (player === null) return <>Empty</>;
  return (
    <>
      <span className="block wrap-anywhere">{player.name}</span>
      <span className="block text-xs">{formatPoints(player.points)} pts</span>
    </>
  );
}
