// Test data for the trade targets, waivers and trades inside a league, typed with the
// generated API types so a schema change breaks them at compile time. Made-up names only.
import { makeAnswer } from "@/components/calculator/test-factories";
import type { components } from "@/lib/api/schema";

type Schemas = components["schemas"];
type PlayerRef = Schemas["PlayerRef"];
type PlayerValue = Schemas["PlayerValueOut"];

export function makePlayerRef(overrides: Partial<PlayerRef> = {}): PlayerRef {
  return {
    player_id: "test-player-1-2",
    name: "Test Player 1-2",
    position: "RB",
    team: "AAA",
    ...overrides,
  };
}

function makePlayerValue(overrides: Partial<PlayerValue> = {}): PlayerValue {
  return {
    player_id: "test-fa-1",
    name: "Test Free Agent 1",
    position: "WR",
    team: "BBB",
    ros_points: 88.4,
    value: 12.5,
    overall_rank: 140,
    position_rank: 55,
    this_week: { week: 7, status: "projected", points: 18.2, opponent: "PIT" },
    form: { season: 2026, games: 6, points_per_game: 19.4 },
    ...overrides,
  };
}

export function makeSuggestion(
  overrides: Partial<Schemas["TradeSuggestionOut"]> = {},
): Schemas["TradeSuggestionOut"] {
  return {
    partner_roster_id: 2,
    partner_manager: "Test User 2",
    give: [makePlayerRef()],
    get: [
      makePlayerRef({
        player_id: "test-player-2-4",
        name: "Test Player 2-4",
        position: "WR",
        team: "CCC",
      }),
    ],
    my_lineup_change: 3.1,
    partner_lineup_change: 0.4,
    value_gap: 2.2,
    drivers: [
      {
        kind: "lineup_change",
        side: "a",
        amount: 3.1,
        label: "Your lineup gains 3.1 pts/week",
      },
      {
        kind: "depth_adjustment",
        side: "b",
        amount: 1.4,
        label: "Test User 2 loses 1.4 value points to roster depth",
      },
    ],
    ...overrides,
  };
}

export function makeTargets(
  overrides: Partial<Schemas["TradeTargetsResponse"]> = {},
): Schemas["TradeTargetsResponse"] {
  return {
    roster_id: 1,
    searched: 1284,
    snapshot_date: "2026-10-20",
    suggestions: [makeSuggestion()],
    ...overrides,
  };
}

export function makePickup(
  overrides: Partial<Schemas["WaiverPickupOut"]> = {},
): Schemas["WaiverPickupOut"] {
  return {
    player: makePlayerValue(),
    lineup_gain: 1.8,
    drop: makePlayerRef({
      player_id: "test-player-1-7",
      name: "Test Player 1-7",
      position: "WR",
    }),
    ...overrides,
  };
}

export function makeWaivers(
  overrides: Partial<Schemas["WaiverResponse"]> = {},
): Schemas["WaiverResponse"] {
  return {
    roster_id: 1,
    snapshot_date: "2026-10-20",
    pickups: [makePickup()],
    ...overrides,
  };
}

/** A rank that moves in a 12-team league; override what the test is about. */
export function makeRankChange(
  overrides: Partial<Schemas["RankChangeOut"]> = {},
): Schemas["RankChangeOut"] {
  return {
    position: "OVERALL",
    before: 5,
    before_tied: false,
    after: 3,
    after_tied: false,
    of: 12,
    ...overrides,
  };
}

/** A starting spot before and after: [id, points], named after the id. */
export function makeSeat(
  slot: string,
  before: [string, number] | null,
  after: [string, number] | null,
): Schemas["LineupSeatOut"] {
  const player = (entry: [string, number] | null) =>
    entry === null
      ? null
      : {
          ...makePlayerRef({
            player_id: entry[0],
            name: entry[0].replace("test-player-", "Test Player "),
          }),
          points: entry[1],
        };
  return { slot, before: player(before), after: player(after) };
}

export function makeLineupImpact(
  overrides: Partial<Schemas["LineupImpactOut"]> = {},
): Schemas["LineupImpactOut"] {
  return {
    roster_id: 1,
    before: 118.4,
    after: 121.5,
    change: 3.1,
    by_position: { RB: -2.4, WR: 5.5 },
    dropped: [],
    seats: [
      makeSeat("RB", ["test-player-1-2", 14], ["test-player-1-5", 11.6]),
      makeSeat("WR", ["test-player-1-3", 9], ["test-player-2-4", 14.5]),
    ],
    ranks: [makeRankChange()],
    ...overrides,
  };
}

/** A league trade: roster 1 gets a WR for an RB; roster 2 must drop a bench player. */
export function makeLeagueTrade(
  overrides: Partial<Schemas["LeagueTradeResponse"]> = {},
): Schemas["LeagueTradeResponse"] {
  return {
    market: {
      side_a: {
        players: [
          makePlayerValue({
            player_id: "test-player-2-4",
            name: "Test Player 2-4",
            value: 49,
          }),
        ],
        raw_total: 49,
        adjusted_total: 49,
      },
      side_b: {
        players: [
          makePlayerValue({
            player_id: "test-player-1-2",
            name: "Test Player 1-2",
            position: "RB",
            value: 51.2,
          }),
        ],
        raw_total: 51.2,
        adjusted_total: 51.2,
      },
      verdict: "even",
      margin: 2.2,
      margin_share: 0.043,
      drivers: [],
      player_context: [],
      answer: makeAnswer({
        winner: "b",
        confidence: 0.53,
        value_a: 49,
        value_b: 51.2,
        players: [
          { player_id: "test-player-2-4", value: 49 },
          { player_id: "test-player-1-2", value: 51.2 },
        ],
      }),
      method: "projections_and_results_v1",
      snapshot_date: "2026-10-20",
      league_format: { teams: 12, ppr: 1, superflex: false },
    },
    lineup_a: makeLineupImpact(),
    lineup_b: makeLineupImpact({
      roster_id: 2,
      before: 115.7,
      after: 114.9,
      change: -0.8,
      by_position: { RB: 2.4, WR: -3.2 },
      dropped: [
        makePlayerRef({
          player_id: "test-player-2-7",
          name: "Test Player 2-7",
          position: "WR",
        }),
      ],
    }),
    ...overrides,
  };
}
