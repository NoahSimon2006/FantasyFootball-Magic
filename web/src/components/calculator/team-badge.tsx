import type { TradeSide } from "./trade-rules";

const LETTER: Record<TradeSide, string> = { a: "A", b: "B" };

/** The team's letter in a small square. Decorative: the team's name is always beside it. */
export function TeamBadge({ side }: { side: TradeSide }) {
  return (
    <span
      aria-hidden="true"
      className="inline-grid size-7 shrink-0 place-items-center rounded-lg bg-ink text-sm font-bold text-paper"
    >
      {LETTER[side]}
    </span>
  );
}
