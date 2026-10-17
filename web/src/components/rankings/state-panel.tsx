import type { ReactNode } from "react";

/** The one action a state panel offers (a link or a button): solid ink, 2px radius, and
 * the signal line under the label on hover. Same look as the league pages' action. */
export const ACTION_CLASSES =
  "inline-flex h-11 items-center rounded-xs bg-ink px-4 text-sm font-semibold text-paper decoration-signal decoration-2 underline-offset-4 hover:underline";

/**
 * Stands in for a data view that has nothing to show: data not loaded yet, a failed load,
 * or an empty page (shared with /trending). A ruled block, not a card: the title says what
 * happened; the body says why and what to do next.
 */
export function StatePanel({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="border-y border-rule py-8">
      <h2 className="font-display text-2xl font-bold text-balance text-ink">
        {title}
      </h2>
      <div className="mt-2 max-w-prose space-y-2 text-pretty text-ink-muted">
        {children}
      </div>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
