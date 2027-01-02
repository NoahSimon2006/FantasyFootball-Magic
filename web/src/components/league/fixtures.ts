// Test data factories for the league pages. Typed with the generated API types (through
// ./types), so a schema change breaks the fixtures at compile time. Names are made up
// ("Test User N", "Test Team N", "Test Player N"); never put real usernames here.
import type {
  Grade,
  GradePosition,
  LeagueAnalysis,
  LeagueSummary,
  Notice,
  PlayerValue,
  RosterPlayer,
  Team,
  UserLeagues,
} from "./types";
import { GRADE_POSITIONS } from "./types";

export function makeGrade(overrides: Partial<Grade> = {}): Grade {
  return {
    position: "RB",
    rank: 3,
    of: 12,
    tied: false,
    score: 41.2,
    league_median: 35.0,
    z: 0.6,
    ...overrides,
  };
}

function makePlayer(overrides: Partial<PlayerValue> = {}): PlayerValue {
  return {
    player_id: "test-player-1",
    name: "Test Player 1",
    position: "RB",
    team: "AAA",
    ros_points: 150.5,
    value: 42.0,
    overall_rank: 20,
    position_rank: 8,
    this_week: { week: 7, status: "projected", points: 18.2, opponent: "PIT" },
    form: { season: 2026, games: 6, points_per_game: 19.4 },
    ...overrides,
  };
}

/** A rostered player. `player` overrides merge into the default player, not replace it. */
export function makeRosterPlayer(
  overrides: Omit<Partial<RosterPlayer>, "player"> & {
    player?: Partial<PlayerValue>;
  } = {},
): RosterPlayer {
  const { player, ...rest } = overrides;
  return {
    player: makePlayer(player),
    role: "starter",
    start_share: 1,
    lineup_cost: 0,
    age: 25,
    valued: true,
    ...rest,
  };
}

export function makeTeam(overrides: Partial<Team> = {}): Team {
  return {
    roster_id: 1,
    owner_id: "test-user-1",
    manager: "Test User 1",
    team_name: "Test Team 1",
    power_rank: 1,
    lineup_points_per_week: 118.4,
    wins: 4,
    losses: 2,
    ties: 0,
    points_for: 712.3,
    max_points_for: 801.9,
    roster_value: 260.5,
    value_weighted_age: 26.1,
    grades: GRADE_POSITIONS.map((position) => makeGrade({ position })),
    needs: ["TE"],
    surplus: [],
    players: [makeRosterPlayer()],
    ...overrides,
  };
}

export function makeLeagueSummary(
  overrides: Partial<LeagueSummary> = {},
): LeagueSummary {
  return {
    league_id: "1000000000000000001",
    name: "Test League 1",
    season: 2026,
    status: "in_season",
    kind: "redraft",
    league_format: { teams: 12, ppr: 1, superflex: false },
    supported: true,
    unsupported_reason: null,
    ...overrides,
  };
}

export function makeUserLeagues(
  overrides: Partial<UserLeagues> = {},
): UserLeagues {
  return {
    user_id: "test-user-1",
    season: 2026,
    leagues: [
      makeLeagueSummary(),
      makeLeagueSummary({
        league_id: "1000000000000000002",
        name: "Test League 2",
        league_format: { teams: 10, ppr: 0.5, superflex: true },
      }),
    ],
    ...overrides,
  };
}

export function makeNotice(overrides: Partial<Notice> = {}): Notice {
  return {
    code: "K_DEF_NOT_VALUED",
    message:
      "Kickers and team defenses aren't valued; their slots are skipped.",
    ...overrides,
  };
}

// Points over replacement per week: a base and a per-place step for each group, so the
// columns have realistic, different spreads.
const GROUP_SCALE: Record<GradePosition, { base: number; step: number }> = {
  QB: { base: 2, step: 0.9 },
  RB: { base: 8, step: 2.6 },
  WR: { base: 10, step: 3.1 },
  TE: { base: 0, step: 1.2 },
  BENCH: { base: 20, step: 6.5 },
};

// Starting slots each team's fixture roster fills, plus one bench player.
const ROSTER_SHAPE = ["QB", "RB", "RB", "WR", "WR", "TE"] as const;

/**
 * A whole, internally consistent league of `teamCount` teams (the arguments a heatmap or
 * power chart test needs):
 *
 * - Team n (1-based) has `power_rank` n, and `lineup_points_per_week` falls strictly with n.
 * - Each group's grades are computed from that group's scores the way the API does:
 *   competition ranks (descending score; ties share the rank and set `tied`), `of` =
 *   teamCount, `league_median` the median score, `z` the population z-score.
 * - Group orders differ (a different stride through the teams per group), so a team can
 *   be 1st overall and mid-pack at RB, which is what makes the heatmap worth looking at.
 * - `needs` is the team's worst-ranked starting group, `surplus` is its first bench player (an id).
 *
 * Pass `overrides` to replace top-level fields (e.g. `notices`).
 */
export function makeAnalysis(
  teamCount = 12,
  overrides: Partial<LeagueAnalysis> = {},
): LeagueAnalysis {
  const indices = Array.from({ length: teamCount }, (_, i) => i);
  const scoresByGroup = new Map<GradePosition, number[]>();
  GRADE_POSITIONS.forEach((position, g) => {
    const stride = coprimeStride(teamCount, g);
    const { base, step } = GROUP_SCALE[position];
    scoresByGroup.set(
      position,
      indices.map((i) => round1(base + step * ((i * stride + g) % teamCount))),
    );
  });

  const gradesByGroup = new Map<GradePosition, Grade[]>();
  for (const position of GRADE_POSITIONS) {
    gradesByGroup.set(
      position,
      gradeGroup(position, scoresByGroup.get(position) ?? []),
    );
  }

  const teams = indices.map((i): Team => {
    const n = i + 1;
    const grades = GRADE_POSITIONS.map(
      (position) => gradesByGroup.get(position)?.[i] ?? makeGrade({ position }),
    );
    const starting = grades.filter((grade) => grade.position !== "BENCH");
    const byRank = [...starting].sort((a, b) => a.rank - b.rank);
    const players = rosterFor(n);
    return makeTeam({
      roster_id: n,
      owner_id: `test-user-${n}`,
      manager: `Test User ${n}`,
      team_name: `Test Team ${n}`,
      power_rank: n,
      lineup_points_per_week: round1(126 - 2.7 * i),
      wins: Math.max(0, 6 - Math.floor(i / 2)),
      losses: Math.min(6, Math.floor(i / 2)),
      ties: 0,
      points_for: round1(760 - 9.4 * i),
      max_points_for: round1(830 - 8.1 * i),
      roster_value: round1(players.reduce((sum, p) => sum + p.player.value, 0)),
      value_weighted_age: round1(24 + (i % 5) * 0.8),
      grades,
      needs: byRank.slice(-1).map((grade) => grade.position),
      // Player ids, like the API sends: the first bench player.
      surplus: players
        .filter((p) => p.role === "bench")
        .slice(0, 1)
        .map((p) => p.player.player_id),
      players,
    });
  });

  return {
    league: makeLeagueSummary({
      league_format: { teams: teamCount, ppr: 1, superflex: false },
    }),
    snapshot_date: "2026-10-20",
    from_week: 7,
    through_week: 17,
    method: "projections_and_results_v1",
    notices: [],
    teams,
    ...overrides,
  };
}

function rosterFor(team: number): RosterPlayer[] {
  const starters = ROSTER_SHAPE.map((position, slot) =>
    makeRosterPlayer({
      player: {
        player_id: `test-player-${team}-${slot + 1}`,
        name: `Test Player ${team}-${slot + 1}`,
        position,
        value: round1(60 - 3 * slot - team),
      },
    }),
  );
  const bench = makeRosterPlayer({
    role: "bench",
    start_share: 0.1,
    lineup_cost: 0,
    player: {
      player_id: `test-player-${team}-7`,
      name: `Test Player ${team}-7`,
      position: "WR",
      value: round1(18 - team / 2),
    },
  });
  return [...starters, bench];
}

/** Grades for one group, computed from its scores like the API's `grade_league`. */
function gradeGroup(position: GradePosition, scores: number[]): Grade[] {
  const n = scores.length;
  const mean = scores.reduce((sum, s) => sum + s, 0) / n;
  const sd = Math.sqrt(scores.reduce((sum, s) => sum + (s - mean) ** 2, 0) / n);
  const sorted = [...scores].sort((a, b) => a - b);
  const median =
    n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;

  return scores.map((score) => {
    const better = scores.filter((other) => other > score).length;
    const same = scores.filter((other) => other === score).length;
    return {
      position,
      rank: better + 1,
      of: n,
      tied: same > 1,
      score,
      league_median: round1(median),
      z: sd === 0 ? 0 : Math.round(((score - mean) / sd) * 100) / 100,
    };
  });
}

/** The g-th stride (from 1 up) sharing no factor with n, so the walk visits every team once. */
function coprimeStride(n: number, g: number): number {
  const candidates = [1, 5, 7, 11, 13, 17, 19, 23].filter(
    (k) => gcd(k, n) === 1,
  );
  return candidates[g % candidates.length] ?? 1;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
