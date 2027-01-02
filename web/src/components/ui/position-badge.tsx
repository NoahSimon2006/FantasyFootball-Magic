// Written out in full: Tailwind only generates classes it finds as literal strings.
const TONE: Record<string, string> = {
  QB: "bg-pos-qb-soft text-pos-qb-text",
  RB: "bg-pos-rb-soft text-pos-rb-text",
  WR: "bg-pos-wr-soft text-pos-wr-text",
  TE: "bg-pos-te-soft text-pos-te-text",
};

/** The same hues at full strength, for bars. Any other position gets a neutral bar. */
const FILL: Record<string, string> = {
  QB: "bg-pos-qb",
  RB: "bg-pos-rb",
  WR: "bg-pos-wr",
  TE: "bg-pos-te",
};

export function positionFill(position: string): string {
  return FILL[position] ?? "bg-ink-muted";
}

/**
 * A position's letters on a tint of its colour, one fixed width so names after it line up.
 * The letters carry the meaning. Positions without a colour (K, DEF, IDP) are neutral.
 */
export function PositionBadge({ position }: { position: string }) {
  return (
    <span
      className={`inline-grid h-6 w-9 shrink-0 place-items-center rounded-md text-xs font-semibold ${TONE[position] ?? "bg-well text-ink-muted"}`}
    >
      {position}
    </span>
  );
}
