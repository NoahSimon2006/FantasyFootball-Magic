// Written out in full: Tailwind only generates classes it finds as literal strings.
const FILL: Record<string, string> = {
  QB: "bg-pos-qb",
  RB: "bg-pos-rb",
  WR: "bg-pos-wr",
  TE: "bg-pos-te",
};

/**
 * The small Okabe-Ito square that goes before a position's letters. Decoration only (the
 * letters carry the meaning), so it is hidden from screen readers. Positions without a hue
 * (K, DEF, IDP) get a neutral square.
 */
export function PositionSquare({ position }: { position: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block size-2.5 shrink-0 ${FILL[position] ?? "bg-rule-strong"}`}
    />
  );
}
