// Class lists every page shares, so the site reads as one product. Colours, radii and type are
// tokens from globals.css, so light and dark follow on their own.

/** A working region: white (or graphite) on the page's grey. Panels never nest. */
export const PANEL_CLASSES = "rounded-panel border border-rule bg-card";

/** A panel whose whole content is a short message: nothing here yet, or what went wrong. */
export const MESSAGE_CLASSES = `${PANEL_CLASSES} px-5 py-6 text-sm text-pretty text-ink-muted sm:px-6`;

/** Goes on a list inside a panel, so row dividers run edge to edge and corners stay round. */
export const PANEL_LIST_CLASSES = `${PANEL_CLASSES} divide-y divide-rule overflow-hidden`;
/** One row of that list. */
export const PANEL_ROW_CLASSES = "px-4 py-4 sm:px-6";

/** A grey block standing in for text that is still loading. */
export const SKELETON_CLASSES = "rounded-md bg-well motion-safe:animate-pulse";

/** The main action of a screen or state (Evaluate, Retry). One per region. */
export const ACTION_CLASSES =
  "inline-flex h-11 items-center justify-center gap-2 rounded-control bg-accent px-5 text-sm font-semibold text-on-accent transition-colors duration-150 hover:bg-accent-strong disabled:cursor-not-allowed disabled:bg-well disabled:text-ink-faint";

/** A quieter action beside the main one (Clear, Change username). */
export const QUIET_ACTION_CLASSES =
  "inline-flex h-11 items-center justify-center rounded-control px-4 text-sm font-semibold text-ink-muted transition-colors duration-150 hover:bg-well hover:text-ink";

/** A text input or select. */
export const FIELD_CLASSES =
  "h-11 w-full rounded-control border border-rule-strong bg-card px-3 text-base text-ink placeholder:text-ink-faint disabled:opacity-60 sm:text-sm";

/** An inline text link. */
export const TEXT_LINK_CLASSES =
  "rounded-sm font-medium text-ink underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:decoration-ink";

/** A section heading inside a page ("Power rankings"). */
export const SECTION_TITLE_CLASSES =
  "text-xl font-semibold text-balance text-ink";

/** The small label over a control, a column or a figure. */
export const LABEL_CLASSES = "text-sm font-medium text-ink-muted";

/** The panel around a data table. It scrolls sideways only if text is zoomed. */
export const TABLE_FRAME_CLASSES = `${PANEL_CLASSES} overflow-x-auto`;
export const TABLE_HEAD_CLASSES =
  "px-2 py-3 text-xs font-medium text-ink-muted first:pl-4 last:pr-4 sm:px-4 sm:first:pl-6 sm:last:pr-6";
export const TABLE_CELL_CLASSES =
  "px-2 py-3 align-middle first:pl-4 last:pr-4 sm:px-4 sm:first:pl-6 sm:last:pr-6";
/** Add to a numeric cell (rank, value, count, delta). */
export const NUMERIC_CELL_CLASSES = "text-right";

/** The track that holds a set of options, one of them current. */
export const SEGMENTED_CLASSES =
  "inline-flex flex-wrap gap-1 rounded-control bg-well p-1";
/** One option in the track. */
export const SEGMENT_CLASSES =
  "inline-flex h-9 min-w-12 items-center justify-center rounded-md px-3.5 text-sm font-semibold transition-colors duration-150";
export const SEGMENT_IDLE_CLASSES = "text-ink-muted hover:text-ink";
export const SEGMENT_CURRENT_CLASSES = "bg-ink text-paper";
