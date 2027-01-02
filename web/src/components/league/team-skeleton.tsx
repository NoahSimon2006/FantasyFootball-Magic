import { PANEL_CLASSES, PANEL_LIST_CLASSES } from "@/components/ui/styles";

/** Placeholder shaped like the team page (header stats, four strips, roster rows). */
export function TeamSkeleton() {
  return (
    <div role="status" className="pt-8 sm:pt-12">
      <span className="sr-only">Loading team…</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        <div className="h-4 w-28 rounded-md bg-well" />
        <div className="mt-6 h-9 w-64 max-w-full rounded-md bg-well" />
        <div className="mt-3 h-4 w-48 max-w-full rounded-md bg-well" />
        <div
          className={`${PANEL_CLASSES} mt-6 grid grid-cols-2 gap-4 p-4 sm:grid-cols-4 sm:px-6`}
        >
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="space-y-2">
              <div className="h-3 w-20 rounded-md bg-well" />
              <div className="h-5 w-16 rounded-md bg-well" />
            </div>
          ))}
        </div>

        <div className="mt-14 h-6 w-40 rounded-md bg-well" />
        <div className={`${PANEL_LIST_CLASSES} mt-4`}>
          {Array.from({ length: 4 }, (_, index) => (
            <div
              key={index}
              className="flex items-center gap-6 px-4 py-4 sm:px-6"
            >
              <div className="h-4 w-20 shrink-0 rounded-md bg-well" />
              <div className="h-2 flex-1 rounded-md bg-well" />
            </div>
          ))}
        </div>

        <div className="mt-14 h-6 w-24 rounded-md bg-well" />
        <div className={`${PANEL_LIST_CLASSES} mt-4`}>
          {Array.from({ length: 8 }, (_, index) => (
            <div
              key={index}
              className="flex items-center gap-4 px-4 py-3.5 sm:px-6"
            >
              <div className="h-4 w-36 max-w-full rounded-md bg-well" />
              <div className="ml-auto h-4 w-12 shrink-0 rounded-md bg-well" />
              <div className="h-4 w-12 shrink-0 rounded-md bg-well" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
