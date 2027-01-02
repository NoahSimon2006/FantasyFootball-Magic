import type { ReactNode } from "react";

export type ChipTone = "neutral" | "rise" | "fall" | "info";

// Each tone is a tinted fill + matching text, both from the tokens in
// globals.css, so every chip follows the light/dark theme on its own.
const TONE_CLASSES: Record<ChipTone, string> = {
  neutral: "bg-well text-ink-muted",
  rise: "bg-rise-soft text-rise",
  fall: "bg-fall-soft text-fall",
  info: "bg-link-soft text-link",
};

/**
 * A small rounded label. Colour is only a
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
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}
