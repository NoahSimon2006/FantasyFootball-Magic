import { TEAM_NAME } from "./trade-rules";

/**
 * The calculator's shape while the page reads the league format from the URL. It ships in
 * the prerendered shell, so it mirrors the real layout to keep anything from jumping.
 */
export function CalculatorSkeleton() {
  return (
    <div aria-busy="true" className="space-y-8">
      <p role="status" className="sr-only">
        Loading the calculator…
      </p>
      <div className="h-14 animate-pulse rounded-xs bg-well" />
      <div className="grid border-b border-rule md:grid-cols-2 md:divide-x md:divide-rule">
        {(["a", "b"] as const).map((side) => (
          <div
            key={side}
            className="border-t border-rule py-5 md:px-6 md:first:pl-0 md:last:pr-0"
          >
            <p className="font-display text-xl font-bold text-ink-muted">
              {TEAM_NAME[side]} receives
            </p>
            <div className="mt-11 h-11 animate-pulse rounded-xs bg-well" />
            <div className="mt-3 h-16 border-y border-rule" />
          </div>
        ))}
      </div>
    </div>
  );
}
