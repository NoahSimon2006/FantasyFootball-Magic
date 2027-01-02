import { PANEL_CLASSES } from "@/components/ui/styles";
import type { ReactNode } from "react";

/**
 * Stands in for a data view that has nothing to show: data not loaded yet, a failed load,
 * or an empty page (shared with /trending). The title says what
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
    <div className={`${PANEL_CLASSES} px-5 py-8 sm:px-8`}>
      <h2 className="text-xl font-semibold text-balance text-ink">{title}</h2>
      <div className="mt-2 max-w-prose space-y-2 text-pretty text-ink-muted">
        {children}
      </div>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
