/** Placeholder shaped like the team page (header stats, four strips, roster rows). */
export function TeamSkeleton() {
  return (
    <div role="status" className="pt-8 sm:pt-12">
      <span className="sr-only">Loading team…</span>
      <div aria-hidden="true" className="motion-safe:animate-pulse">
        <div className="h-4 w-28 bg-well" />
        <div className="mt-6 h-9 w-64 max-w-full bg-well" />
        <div className="mt-3 h-4 w-48 max-w-full bg-well" />
        <div className="mt-6 grid grid-cols-2 gap-4 border-y border-rule py-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="space-y-2">
              <div className="h-3 w-20 bg-well" />
              <div className="h-5 w-16 bg-well" />
            </div>
          ))}
        </div>

        <div className="mt-14 h-6 w-40 bg-well" />
        <div className="mt-4 border-b border-rule">
          {Array.from({ length: 4 }, (_, index) => (
            <div
              key={index}
              className="flex items-center gap-6 border-t border-rule py-4"
            >
              <div className="h-4 w-20 shrink-0 bg-well" />
              <div className="h-2 flex-1 bg-well" />
            </div>
          ))}
        </div>

        <div className="mt-14 h-6 w-24 bg-well" />
        <div className="mt-4 border-b border-rule">
          {Array.from({ length: 8 }, (_, index) => (
            <div
              key={index}
              className="flex items-center gap-4 border-t border-rule py-3"
            >
              <div className="h-4 w-36 max-w-full bg-well" />
              <div className="ml-auto h-4 w-12 shrink-0 bg-well" />
              <div className="h-4 w-12 shrink-0 bg-well" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
