import { formatPoints } from "@/components/rankings/format";
import type { components } from "@/lib/api/schema";

import { PositionSquare } from "./position-square";
import { SignedDelta } from "./signed-delta";
import { SECTION_TITLE_CLASSES } from "./styles";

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

/** Free agents worth adding, biggest lineup gain first, as a ruled list. */
export function WaiverList({ waivers }: { waivers: WaiverResponse }) {
  if (waivers.pickups.length === 0) {
    return (
      <p className="mt-4 border-y border-rule py-5 text-sm text-pretty text-ink-muted">
        No free agent would start for this team right now. Check again after the
        next waiver run.
      </p>
    );
  }
  return (
    <ul className="mt-4 border-y border-rule">
      {waivers.pickups.map(({ player, lineup_gain: gain, drop }) => (
        <li
          key={player.player_id}
          className="grid gap-1 border-t border-rule py-3 first:border-t-0 sm:grid-cols-[1fr_auto] sm:items-baseline sm:gap-6"
        >
          <div>
            <p className="flex flex-wrap items-center gap-x-2">
              <PositionSquare position={player.position} />
              <span className="font-semibold text-ink">Add {player.name}</span>
              <span className="text-xs text-ink-muted">
                {player.position} · {player.team ?? "FA"} · value{" "}
                <span className="font-mono">{formatPoints(player.value)}</span>
              </span>
            </p>
            <p className="mt-0.5 text-sm text-ink-muted">
              {drop ? (
                <>
                  Drop{" "}
                  <span className="font-semibold text-ink">{drop.name}</span> (
                  {drop.position})
                </>
              ) : (
                "There’s an open roster spot, so no one has to go."
              )}
            </p>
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
