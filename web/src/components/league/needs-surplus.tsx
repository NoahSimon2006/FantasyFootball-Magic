import { formatPoints } from "@/components/rankings/format";

import { PlayerName } from "@/components/rankings/player-name";
import { PositionBadge } from "@/components/ui/position-badge";
import { PANEL_CLASSES } from "@/components/ui/styles";
import { rankLabel } from "./position-strip";
import { formatShare } from "./roster-table";
import type { Grade, RosterPlayer, Team } from "./types";

export interface Need {
  position: string;
  /** This team's grade at that position, when the API sent one. */
  grade: Grade | undefined;
}

/** The team's needs, best upgrade first (the API's order), each with the team's rank there. */
export function resolveNeeds(team: Team): Need[] {
  return team.needs.map((position) => ({
    position,
    grade: team.grades.find((grade) => grade.position === position),
  }));
}

/**
 * The API names surplus players by id; this turns them into this roster's player rows, in
 * the API's order. An id that isn't on the roster is skipped rather than shown as a bare id.
 */
export function resolveSurplus(team: Team): RosterPlayer[] {
  const byId = new Map(
    team.players.map((entry) => [entry.player.player_id, entry]),
  );
  return team.surplus.flatMap((id) => {
    const entry = byId.get(id);
    return entry ? [entry] : [];
  });
}

const LIST = "mt-4 divide-y divide-rule border-t border-rule";
const EMPTY =
  "mt-4 border-t border-rule pt-4 text-sm text-pretty text-ink-muted";
const COLUMN = `${PANEL_CLASSES} p-5 sm:p-6`;

/** Where this team is thin (needs) and what it can spare in a trade (surplus). */
export function NeedsSurplus({ team }: { team: Team }) {
  const needs = resolveNeeds(team);
  const surplus = resolveSurplus(team);

  return (
    <section aria-labelledby="needs-surplus-heading" className="mt-12">
      <h2 id="needs-surplus-heading" className="text-xl font-semibold text-ink">
        Needs and surplus
      </h2>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className={COLUMN}>
          <h3 className="font-semibold text-ink">Needs</h3>
          <p className="mt-1 text-sm text-pretty text-ink-muted">
            Positions where adding the league&rsquo;s median starter would raise
            this lineup most, biggest gain first.
          </p>
          {needs.length > 0 ? (
            <ol aria-label="Needs" className={LIST}>
              {needs.map(({ position, grade }) => (
                <li
                  key={position}
                  className="flex items-center justify-between gap-4 py-3 text-sm last:pb-0"
                >
                  <PositionBadge position={position} />
                  {grade ? (
                    <span className="text-ink-muted">
                      <span className="font-medium text-ink">
                        {rankLabel(grade)}
                      </span>{" "}
                      in the league
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className={EMPTY}>
              No clear need: a league-median starter wouldn&rsquo;t raise this
              lineup at any position.
            </p>
          )}
        </div>

        <div className={COLUMN}>
          <h3 className="font-semibold text-ink">Surplus</h3>
          <p className="mt-1 text-sm text-pretty text-ink-muted">
            Players worth more in a trade than in this lineup, bench players
            first.
          </p>
          {surplus.length > 0 ? (
            <ol aria-label="Surplus" className={LIST}>
              {surplus.map(({ player, start_share }) => (
                <li
                  key={player.player_id}
                  className="flex items-center justify-between gap-4 py-3 text-sm last:pb-0"
                >
                  <PlayerName player={player} />
                  <span className="shrink-0 text-right">
                    <span className="block text-ink-muted">
                      value{" "}
                      <span className="font-medium text-ink">
                        {formatPoints(player.value)}
                      </span>
                    </span>
                    <span className="block text-xs text-ink-muted">
                      starts {formatShare(start_share)}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className={EMPTY}>
              Nobody on this roster is worth clearly more in a trade than in
              this lineup.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
