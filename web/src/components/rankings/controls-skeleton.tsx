/**
 * Holds the place of the format picker and a row of filter segments until the URL is read
 * (shared with /trending), so the controls don't push the page down when they appear.
 */
export function ControlsSkeleton({ pills }: { pills: number }) {
  return (
    <div
      aria-hidden="true"
      className="flex flex-wrap items-end gap-x-8 gap-y-4"
    >
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        {[0, 1].map((index) => (
          <div key={index} className="w-36">
            <div className="mb-1 h-4 w-20 rounded-md bg-well" />
            <div className="h-11 rounded-control border border-rule bg-card" />
          </div>
        ))}
        <div className="h-11 w-28 rounded-control bg-well" />
      </div>
      <div>
        <div className="mb-1 h-4 w-16 rounded-md bg-well" />
        <div
          className="h-11 max-w-full rounded-control bg-well"
          style={{ width: `${pills * 3.75}rem` }}
        />
      </div>
    </div>
  );
}
