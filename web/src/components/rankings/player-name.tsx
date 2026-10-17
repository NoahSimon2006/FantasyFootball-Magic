import type { components } from "@/lib/api/schema";

type PlayerLabel = Pick<
  components["schemas"]["PlayerRef"],
  "name" | "position" | "team"
>;

/** The position hue as a small square (Okabe-Ito, from globals.css). The letters beside it
 * carry the meaning; the square only helps scanning. */
const POSITION_SQUARE: Record<string, string> = {
  QB: "bg-pos-qb",
  RB: "bg-pos-rb",
  WR: "bg-pos-wr",
  TE: "bg-pos-te",
};

/**
 * A player's name over "WR · CIN" (shared with /trending). A player with a position but no
 * team is a free agent. An unknown player (no position) gets no second line.
 */
export function PlayerName({ player }: { player: PlayerLabel }) {
  const details = player.position
    ? `${player.position} · ${player.team ?? "FA"}`
    : null;
  const square = player.position ? POSITION_SQUARE[player.position] : undefined;
  return (
    <>
      <span className="block font-semibold text-ink">{player.name}</span>
      {details ? (
        <span className="flex items-center gap-1.5 text-xs font-normal text-ink-muted">
          {square ? (
            <span
              aria-hidden="true"
              className={`size-2 shrink-0 rounded-xs ${square}`}
            />
          ) : null}
          {details}
        </span>
      ) : null}
    </>
  );
}
