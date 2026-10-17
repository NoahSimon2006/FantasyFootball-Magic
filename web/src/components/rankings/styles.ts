// Class lists shared by the /rankings and /trending tables and filter links, so both pages
// read as one product. Written to the design direction: hairline rules, 2px radius, mono
// numerals, no cards, pills or shadows. All colours are theme tokens from globals.css.

/** The frame around a data table: a hairline above and below, no box. It scrolls sideways
 * only if text is zoomed. */
export const TABLE_FRAME_CLASSES = "overflow-x-auto border-y border-rule";
export const TABLE_HEAD_CLASSES =
  "px-2 py-2.5 text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase sm:px-4";
export const TABLE_CELL_CLASSES = "px-2 py-2.5 align-middle sm:px-4";
/** Add to a numeric cell (rank, value, count, delta): mono, tabular, right-aligned. */
export const NUMERIC_CELL_CLASSES = "text-right font-mono";

/** The list that holds filter options: one outlined, 2px-radius segmented control. */
export const SEGMENTED_CLASSES =
  "inline-flex flex-wrap divide-x divide-rule-strong overflow-hidden rounded-xs border border-rule-strong";

/** One segment of a filter control. Idle ones are plain; the current one is filled. */
export const PILL_CLASSES =
  "inline-flex h-9 min-w-12 items-center justify-center px-3.5 text-sm font-semibold";
export const PILL_IDLE_CLASSES = "bg-card text-ink hover:bg-well";
/** Ink fill with the signal line along its bottom edge (a current-state line, not text). */
export const PILL_CURRENT_CLASSES =
  "bg-ink text-paper shadow-[inset_0_-2px_0_var(--color-signal)]";

/** The small uppercase label above a control group, matching the format picker's labels. */
export const CONTROL_LABEL_CLASSES =
  "mb-1 text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase";
