// Which roster a player is on, and what that means for the trade being built. Pure: the
// calculator calls these from its event handlers, and they are tested without rendering.
import type { Team } from "@/components/league/types";
import { PPR_OPTIONS, type LeagueFormatParams } from "@/lib/league-format";

import type { PlayerRef, TradePicks } from "./trade-rules";

/** The team whose roster has `playerId`, or null: a free agent in this league. */
export function ownerOf(playerId: string, teams: readonly Team[]): Team | null {
  return (
    teams.find((team) =>
      team.players.some(({ player }) => player.player_id === playerId),
    ) ?? null
  );
}

export function rosterIds(team: Team | null): string[] {
  return team?.players.map(({ player }) => player.player_id) ?? [];
}

/**
 * The trade partner a set of picks points to: the first player Team B gives who is on
 * someone else's roster says whose trade this is.
 */
export function partnerFromPicks(
  given: readonly PlayerRef[],
  teams: readonly Team[],
  mine: Team,
): Team | null {
  for (const player of given) {
    const owner = ownerOf(player.player_id, teams);
    if (owner !== null && owner.roster_id !== mine.roster_id) return owner;
  }
  return null;
}

/** Splits `given` into who can stay when Team B becomes `partner`, and who can't. */
export function splitByRoster(
  given: readonly PlayerRef[],
  partner: Team,
): { kept: PlayerRef[]; removed: PlayerRef[] } {
  const roster = new Set(rosterIds(partner));
  return {
    kept: given.filter((player) => roster.has(player.player_id)),
    removed: given.filter((player) => !roster.has(player.player_id)),
  };
}

/** A pick that isn't on the roster of the team giving him, so no lineup can be worked out. */
export interface OffRoster {
  player: PlayerRef;
  team: Team;
}

/** The first such pick, or null when every player is where the trade says he is. */
export function findOffRoster(
  picks: TradePicks,
  mine: Team,
  partner: Team,
): OffRoster | null {
  for (const [given, team] of [
    [picks.a, mine],
    [picks.b, partner],
  ] as const) {
    const roster = new Set(rosterIds(team));
    const player = given.find((pick) => !roster.has(pick.player_id));
    if (player !== undefined) return { player, team };
  }
  return null;
}

/**
 * A league's format as the market calculator takes it. Leagues can score any number per
 * catch; the market endpoint knows three, so the nearest one is used (and shown).
 */
export function marketFormat(format: {
  teams: number;
  ppr: number;
  superflex: boolean;
}): LeagueFormatParams {
  const nearest = PPR_OPTIONS.reduce((best, option) =>
    Math.abs(option.value - format.ppr) < Math.abs(best.value - format.ppr)
      ? option
      : best,
  );
  return {
    teams: format.teams,
    ppr: nearest.value,
    superflex: format.superflex,
  };
}
