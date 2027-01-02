// Test data builders and a fake API for the calculator's tests (not used by app code).
import { createApiClient } from "@/lib/api/client";

import type { TradeEvaluation } from "./evaluate-trade";
import type { PlayerRef } from "./trade-rules";

type PlayerValue = TradeEvaluation["side_a"]["players"][number];
type PlayerContext = TradeEvaluation["player_context"][number];
type Availability = PlayerContext["availability"];
type TradeAnswer = NonNullable<TradeEvaluation["answer"]>;

export function makePlayer(overrides: Partial<PlayerRef> = {}): PlayerRef {
  return {
    player_id: "7564",
    name: "Ja'Marr Chase",
    position: "WR",
    team: "CIN",
    ...overrides,
  };
}

/** `count` distinct players, e.g. to fill a side. */
export function makePlayers(count: number): PlayerRef[] {
  return Array.from({ length: count }, (_, index) =>
    makePlayer({ player_id: `p${index + 1}`, name: `Player ${index + 1}` }),
  );
}

export function makePlayerValue(
  overrides: Partial<PlayerValue> = {},
): PlayerValue {
  return {
    player_id: "7564",
    name: "Ja'Marr Chase",
    position: "WR",
    team: "CIN",
    ros_points: 180.2,
    value: 60.5,
    overall_rank: 3,
    position_rank: 1,
    this_week: { week: 7, status: "projected", points: 18.2, opponent: "PIT" },
    form: { season: 2026, games: 6, points_per_game: 19.4 },
    ...overrides,
  };
}

/** An injured player, kicker or defense: the API sends zeros and no ranks. */
export function makeUnprojected(
  overrides: Partial<PlayerValue> = {},
): PlayerValue {
  return makePlayerValue({
    player_id: "DEN",
    name: "Denver Broncos",
    position: "DEF",
    team: "DEN",
    ros_points: 0,
    value: 0,
    overall_rank: null,
    position_rank: null,
    this_week: {
      week: 7,
      status: "not_projected",
      points: 0,
      opponent: null,
    },
    form: null,
    ...overrides,
  });
}

/** A side whose players are all worth 0. */
export function makeWorthlessSide(
  player: PlayerValue,
): TradeEvaluation["side_a"] {
  return { players: [player], raw_total: 0, adjusted_total: 0 };
}

/** A week-17 listing with no details; override what the test is about. */
export function makeReport(
  overrides: Partial<Availability["report"]> = {},
): Availability["report"] {
  return {
    state: "listed",
    season: 2026,
    week: 17,
    injury: null,
    non_injury_reason: null,
    practice_status: null,
    game_status: null,
    published_at: "2027-01-01T07:01:06Z",
    ...overrides,
  };
}

export function makeAvailability(
  overrides: Partial<Availability> = {},
): Availability {
  return {
    sleeper_status: null,
    sleeper_body_part: null,
    sleeper_as_of: "2026-12-31T12:00:00Z",
    report: makeReport(),
    ...overrides,
  };
}

/** Facts for makePlayerValue()'s player: no usage, no teammates. */
export function makePlayerContext(
  overrides: Partial<PlayerContext> = {},
): PlayerContext {
  return {
    player_id: "7564",
    availability: makeAvailability(),
    usage: null,
    supporting_cast: [],
    ...overrides,
  };
}

/** An estimate that leans to Team A; override what the test is about. */
export function makeOutcome(
  overrides: Partial<TradeEvaluation["outcome_estimate"]> = {},
): TradeEvaluation["outcome_estimate"] {
  return {
    state: "estimated",
    win_probability_a: 0.63,
    expected_a: 52.4,
    expected_b: 38.1,
    missing_player_ids: [],
    season: 2026,
    from_week: 7,
    through_week: 16,
    trained_through: 2025,
    ...overrides,
  };
}

/** The trained model's answer: Team A is ahead, 62% sure. Override what the test is about. */
export function makeAnswer(overrides: Partial<TradeAnswer> = {}): TradeAnswer {
  return {
    winner: "a",
    confidence: 0.62,
    method: "model",
    backup_reason: null,
    backup_player_ids: [],
    value_a: 52.4,
    value_b: 38.1,
    players: [
      { player_id: "7564", value: 52.4 },
      { player_id: "9509", value: 38.1 },
    ],
    not_counted: [],
    season: 2026,
    from_week: 7,
    through_week: 16,
    ...overrides,
  };
}

/** A 1-for-1 trade that Team A wins by 10.5 value points. */
export function makeEvaluation(
  overrides: Partial<TradeEvaluation> = {},
): TradeEvaluation {
  return {
    side_a: {
      players: [makePlayerValue()],
      raw_total: 60.5,
      adjusted_total: 60.5,
    },
    side_b: {
      players: [
        makePlayerValue({
          player_id: "9509",
          name: "Bijan Robinson",
          position: "RB",
          team: "ATL",
          ros_points: 171.4,
          value: 50,
          overall_rank: 7,
          position_rank: 2,
        }),
      ],
      raw_total: 50,
      adjusted_total: 50,
    },
    verdict: "a",
    margin: 10.5,
    margin_share: 0.1736,
    drivers: [
      {
        kind: "value_gap",
        side: "a",
        amount: 10.5,
        label: "Team A gets 10.5 more value points (17% of the larger side)",
      },
    ],
    player_context: [],
    answer: makeAnswer(),
    outcome_estimate: makeOutcome(),
    method: "projections_and_results_v1",
    snapshot_date: "2026-10-14",
    league_format: { teams: 12, ppr: 1, superflex: false },
    ...overrides,
  };
}

/** A response in the API's error shape. */
export function apiErrorResponse(
  status: number,
  code: string,
  message: string,
): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** A typed API client whose fetch is `respond`. Records every request it receives. */
export function fakeApiClient(
  respond: (request: Request) => Response | Promise<Response>,
) {
  const requests: Request[] = [];
  const client = createApiClient({
    baseUrl: "http://api.test",
    fetch: async (request: Request) => {
      requests.push(request);
      return respond(request);
    },
  });
  return { client, requests };
}
