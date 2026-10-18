import type { ReactNode } from "react";

export type ChipTone = "neutral" | "rise" | "fall" | "info";

// Each tone is a tinted fill + matching text + a faint border, all from the tokens in
// globals.css, so every chip follows the light/dark theme on its own.
const TONE_CLASSES: Record<ChipTone, string> = {
  neutral: "bg-well text-ink-muted border-rule",
  rise: "bg-rise-soft text-rise border-rise/30",
  fall: "bg-fall-soft text-fall border-fall/30",
  info: "bg-link-soft text-link border-link/30",
};

/**
 * A small square-cornered label (2px radius, never a pill). Colour is only a
 * reinforcement: put the meaning in the text (for example "+3.2" or "Rising"), never in
 * the tone alone.
 */
export function Chip({
  tone = "neutral",
  children,
}: {
  tone?: ChipTone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-xs border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}
