import { formatPoints } from "@/components/rankings/format";
import type { components } from "@/lib/api/schema";

import { PositionBadge } from "@/components/ui/position-badge";
import { MESSAGE_CLASSES, PANEL_LIST_CLASSES } from "@/components/ui/styles";
import { SignedDelta } from "./signed-delta";
import { SECTION_TITLE_CLASSES } from "@/components/ui/styles";

type WaiverResponse = components["schemas"]["WaiverResponse"];

export const WAIVERS_TITLE_ID = "waivers-title";

export function WaiverListHeading() {
  return (
    <>
      <h2 id={WAIVERS_TITLE_ID} className={SECTION_TITLE_CLASSES}>
        Waiver pickups
      </h2>
      <p className="mt-1 max-w-prose text-sm text-pretty text-ink-muted">
        Unrostered players who would most raise this team’s best weekly lineup,
        and who to drop to make room. Gains are model projections.
      </p>
    </>
  );
}

/** Free agents worth adding, biggest lineup gain first. */
export function WaiverList({ waivers }: { waivers: WaiverResponse }) {
  if (waivers.pickups.length === 0) {
    return (
      <p className={`${MESSAGE_CLASSES} mt-4`}>
        No free agent would start for this team right now. Check again after the
        next waiver run.
      </p>
    );
  }
  return (
    <ul className={`${PANEL_LIST_CLASSES} mt-4`}>
      {waivers.pickups.map(({ player, lineup_gain: gain, drop }) => (
        <li
          key={player.player_id}
          className="grid gap-2 px-4 py-4 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-6 sm:px-6"
        >
          <div className="flex items-start gap-3">
            <PositionBadge position={player.position} />
            <div>
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold text-ink">
                  Add {player.name}
                </span>
                <span className="text-xs text-ink-muted">
                  {player.team ?? "Free agent"} · value{" "}
                  {formatPoints(player.value)}
                </span>
              </p>
              <p className="mt-0.5 text-sm text-ink-muted">
                {drop ? (
                  <>
                    Drop{" "}
                    <span className="font-semibold text-ink">{drop.name}</span>{" "}
                    ({drop.position})
                  </>
                ) : (
                  "There’s an open roster spot, so no one has to go."
                )}
              </p>
            </div>
          </div>
          <p className="text-sm">
            <span className="sr-only">Lineup gain </span>
            <SignedDelta change={gain} unit="pts/wk" />
          </p>
        </li>
      ))}
    </ul>
  );
}
