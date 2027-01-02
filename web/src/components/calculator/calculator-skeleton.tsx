import { LABEL_CLASSES, PANEL_CLASSES } from "@/components/ui/styles";

import { TeamBadge } from "./team-badge";
import { TEAM_NAME } from "./trade-rules";

const BLOCK = "rounded-control bg-well motion-safe:animate-pulse";

/**
 * The calculator's shape while the page reads the league format from the URL. It ships in
 * the prerendered shell, so it mirrors the real layout to keep anything from jumping.
 */
export function CalculatorSkeleton() {
  return (
    <div aria-busy="true" className="space-y-6">
      <p role="status" className="sr-only">
        Loading the calculator…
      </p>
      <div className={`${PANEL_CLASSES} p-4 sm:p-6`}>
        <div className={`h-[4.625rem] ${BLOCK}`} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {(["a", "b"] as const).map((side) => (
          <div key={side} className={`${PANEL_CLASSES} p-4 sm:p-6`}>
            <p className="flex min-h-11 items-center gap-2.5 text-xl font-semibold text-ink">
              <TeamBadge side={side} />
              {TEAM_NAME[side]} gives
            </p>
            <p className={`${LABEL_CLASSES} mt-4 mb-1`}>
              Add a player to {TEAM_NAME[side]}
            </p>
            <div className={`h-11 ${BLOCK}`} />
            <div className={`mt-7.5 h-17 ${BLOCK}`} />
          </div>
        ))}
      </div>
    </div>
  );
}
