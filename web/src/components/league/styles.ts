// Class lists shared by the league pages, written to the design direction (tasks/research/
// design-direction.md): hairline rules, 2px radius, mono numerals, no cards, pills or
// shadows. Colours are theme tokens only, so light and dark follow globals.css.

/** The one action a state offers (Retry, Back): solid ink, signal underline on hover. */
export const ACTION_CLASSES =
  "inline-flex h-11 items-center rounded-xs bg-ink px-4 text-sm font-semibold text-paper decoration-signal decoration-2 underline-offset-4 hover:underline";

/** An inline text link. */
export const TEXT_LINK_CLASSES =
  "rounded-xs text-ink underline decoration-rule-strong underline-offset-4 hover:decoration-signal hover:decoration-2";

/** A section heading on the league page ("Power rankings"). */
export const SECTION_TITLE_CLASSES =
  "font-display text-xl font-bold text-balance text-ink";

/** The 12px uppercase label used for column heads and small captions. */
export const LABEL_CLASSES =
  "text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase";
