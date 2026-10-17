// Small formatting helpers shared by the league components. Numbers and dates themselves use
// components/rankings/format.ts (fixed en-US, so server output never varies by machine).

import type { Team } from "./types";

/** A win-loss record with an en dash, plus ties only when there are any: "4–2", "4–1–1". */
export function formatRecord(
  team: Pick<Team, "wins" | "losses" | "ties">,
): string {
  const record = `${team.wins}–${team.losses}`;
  return team.ties > 0 ? `${record}–${team.ties}` : record;
}

/** The name a team goes by: its Sleeper team name when set, else the manager's name. */
export function teamLabel(team: Pick<Team, "team_name" | "manager">): string {
  return team.team_name?.trim() || team.manager;
}

/** The median of `values` (the mean of the middle two for an even count); NaN when empty. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}
