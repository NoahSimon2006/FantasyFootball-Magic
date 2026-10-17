import {
  formatSignedCount,
  formatSignedPoints,
} from "@/components/rankings/format";

const DIRECTION_CLASSES = {
  rise: "text-rise",
  fall: "text-fall",
} as const;

/**
 * A change shown three ways at once: arrow, sign, and colour (rise is blue, fall is
 * orange). Colour alone would fail colour-blind readers, so the arrow and the sign carry
 * the meaning without it. `data-direction` states the direction for tests and styling.
 */
export function Delta({
  change,
  unit,
}: {
  change: number;
  unit: "points" | "trades";
}) {
  const text =
    unit === "points" ? formatSignedPoints(change) : formatSignedCount(change);
  // Pick the direction from the number as displayed, so 0.04 can't show as "▲ 0.0".
  const shown =
    unit === "points" ? Math.round(change * 10) / 10 : Math.round(change);
  if (shown === 0) {
    return <span className="text-sm text-ink-muted">No change</span>;
  }
  const direction = shown > 0 ? "rise" : "fall";
  return (
    <span
      data-direction={direction}
      className={`inline-flex items-center gap-1 font-mono text-sm font-semibold whitespace-nowrap ${DIRECTION_CLASSES[direction]}`}
    >
      <span aria-hidden="true">{direction === "rise" ? "▲" : "▼"}</span>
      {text}
    </span>
  );
}
