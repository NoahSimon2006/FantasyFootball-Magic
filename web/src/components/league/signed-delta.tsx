import { formatSignedPoints } from "@/components/rankings/format";

/** Rise = blue, fall = orange (design direction §3); zero stays ink. Text is never colour alone. */
export function deltaTone(change: number): string {
  if (change > 0) return "text-rise";
  if (change < 0) return "text-fall";
  return "text-ink-muted";
}

/**
 * A change in points, signed ("+3.1", "−0.8") with an SVG triangle pointing the same way.
 * The sign carries the meaning; colour and the arrow only reinforce it. `unit` is appended
 * as plain text ("pts/wk").
 */
export function SignedDelta({
  change,
  unit,
  className = "",
}: {
  change: number;
  unit?: string;
  className?: string;
}) {
  // Rounded to the printed precision, so "+0.0" never shows with an arrow.
  const shown = Math.round(change * 10) / 10;
  return (
    <span
      className={`inline-flex items-baseline gap-1 font-mono font-medium whitespace-nowrap ${deltaTone(shown)} ${className}`}
    >
      {shown !== 0 ? (
        <svg
          viewBox="0 0 8 8"
          aria-hidden="true"
          className="size-2 self-center fill-current"
        >
          <path d={shown > 0 ? "M4 1 7.5 7h-7z" : "M4 7 .5 1h7z"} />
        </svg>
      ) : null}
      {formatSignedPoints(shown)}
      {unit ? <span className="font-sans font-normal"> {unit}</span> : null}
    </span>
  );
}
