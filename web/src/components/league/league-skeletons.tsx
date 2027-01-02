// Loading placeholders for the league pages: flat blocks in the shape of what's coming, so
// the page doesn't jump when it arrives. Each announces itself once as a status.

import {
  PANEL_LIST_CLASSES,
  PANEL_ROW_CLASSES,
  SKELETON_CLASSES,
} from "@/components/ui/styles";

/** Stands in for a user's league list while Sleeper answers. */
export function LeagueListSkeleton() {
  return (
    <div role="status" className="mt-8">
      <span className="sr-only">Loading leagues…</span>
      <div aria-hidden="true">
        <div className={`${SKELETON_CLASSES} h-6 w-56`} />
        <ul className={`${PANEL_LIST_CLASSES} mt-4`}>
          {[0, 1, 2].map((row) => (
            <li key={row} className={PANEL_ROW_CLASSES}>
              <div className={`${SKELETON_CLASSES} h-5 w-48`} />
              <div className={`${SKELETON_CLASSES} mt-2 h-4 w-64 max-w-full`} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Stands in for a whole league analysis: header, power chart, heatmap. */
export function LeagueAnalysisSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading league analysis…</span>
      <div aria-hidden="true">
        <div className="pt-8 pb-6 sm:pt-12 sm:pb-8">
          <div className={`${SKELETON_CLASSES} h-4 w-24`} />
          <div className={`${SKELETON_CLASSES} mt-4 h-10 w-72 max-w-full`} />
          <div className={`${SKELETON_CLASSES} mt-4 h-5 w-60 max-w-full`} />
          <div className={`${SKELETON_CLASSES} mt-3 h-4 w-80 max-w-full`} />
        </div>
        <div className={`${SKELETON_CLASSES} h-6 w-44`} />
        <div className={`${PANEL_LIST_CLASSES} mt-4`}>
          {Array.from({ length: 8 }, (_, row) => (
            <div
              key={row}
              className="flex h-12 items-center gap-3 px-4 sm:px-6"
            >
              <div className={`${SKELETON_CLASSES} h-4 w-28 shrink-0`} />
              <div
                className={`${SKELETON_CLASSES} h-4.5`}
                style={{ width: `${70 - row * 6}%` }}
              />
            </div>
          ))}
        </div>
        <div className={`${SKELETON_CLASSES} mt-12 h-6 w-44`} />
        <div className={`${SKELETON_CLASSES} mt-4 h-72 w-full`} />
      </div>
    </div>
  );
}
