"""team_targets, team_waivers and evaluate_in_league on the three-team league of
tests/api/fake_sleeper_league.py.

The lineup numbers can be worked out from the player table there (one QB, RB, WR and TE
start; projections are flat over weeks 6 and 7). Team 1 benches RB r2 (15) and starts WR w1
(8); team 2 benches WR w3 (12) and starts RB r3 (10): that is the planted swap.
"""

import pytest
from sqlalchemy.orm import Session

from app.schemas.leagues import LeagueTradeRequest, LeagueTradeResponse
from app.schemas.players import PlayerRef
from app.services.leagues import (
    PlayerNotOnRosterError,
    RosterNotFoundError,
    evaluate_in_league,
    team_targets,
    team_waivers,
)
from tests.api.fake_sleeper_league import (
    ANALYSIS_LEAGUE_ID,
    ANALYSIS_PLAYERS,
    ANALYSIS_ROSTERS,
    FakeSleeperLeague,
    league_json,
    league_sleeper,
    make_reader,
    roster_json,
    seed_analysis_projections,
    three_team_sleeper,
)

USERS_PATH = f"/v1/league/{ANALYSIS_LEAGUE_ID}/users"
# A league with one bench spot: five active spots, so every five-man roster is full.
ONE_BENCH = ["QB", "RB", "WR", "TE", "BN", "IR"]
FREE_AGENTS = {"w5": ("WR", 11.0), "r5": ("RB", 7.0), "k1": ("K", 9.0)}


@pytest.fixture
def seeded(db_session: Session) -> Session:
    seed_analysis_projections(db_session)
    return db_session


@pytest.fixture
def with_free_agents(db_session: Session) -> Session:
    seed_analysis_projections(db_session, {**ANALYSIS_PLAYERS, **FREE_AGENTS})
    return db_session


def ids(refs: list[PlayerRef]) -> list[str]:
    return [ref.player_id for ref in refs]


# --- trade targets ---------------------------------------------------------------------------


def test_targets_find_the_planted_swap(seeded: Session) -> None:
    reader, _ = make_reader(three_team_sleeper())

    top = team_targets(seeded, reader, ANALYSIS_LEAGUE_ID, 1, limit=10).suggestions[0]

    assert (top.partner_roster_id, ids(top.give), ids(top.get)) == (2, ["r2"], ["w2"])
    assert (top.my_lineup_change, top.partner_lineup_change) == (6.0, 3.0)


def test_targets_report_how_many_trades_were_searched(seeded: Session) -> None:
    reader, _ = make_reader(three_team_sleeper())

    response = team_targets(seeded, reader, ANALYSIS_LEAGUE_ID, 1, limit=10)

    assert (response.roster_id, response.searched > 0) == (1, True)


def test_targets_name_the_partners_manager(seeded: Session) -> None:
    reader, _ = make_reader(three_team_sleeper())

    response = team_targets(seeded, reader, ANALYSIS_LEAGUE_ID, 1, limit=10)

    assert {s.partner_manager for s in response.suggestions} == {"Test User 2"}


def test_targets_call_an_orphaned_partner_team_n(seeded: Session) -> None:
    rosters = [
        roster_json(rid, players, owner=None if rid == 2 else "")
        for rid, players in ANALYSIS_ROSTERS.items()
    ]
    reader, _ = make_reader(league_sleeper(league_json(), rosters))

    top = team_targets(seeded, reader, ANALYSIS_LEAGUE_ID, 1, limit=10).suggestions[0]

    assert (top.partner_roster_id, top.partner_manager) == (2, "Team 2")


def test_targets_explain_both_lineups(seeded: Session) -> None:
    reader, _ = make_reader(three_team_sleeper())

    top = team_targets(seeded, reader, ANALYSIS_LEAGUE_ID, 1, limit=1).suggestions[0]

    assert [d.label for d in top.drivers] == [
        "Your lineup gains 6.0 pts/week",
        "Their lineup gains 3.0 pts/week",
    ]


def test_targets_cost_three_requests_cold_and_none_warm(seeded: Session) -> None:
    reader, client = make_reader(three_team_sleeper())

    team_targets(seeded, reader, ANALYSIS_LEAGUE_ID, 1, limit=10)
    cold = client.requests_made
    team_targets(seeded, reader, ANALYSIS_LEAGUE_ID, 2, limit=10)

    assert (cold, client.requests_made) == (3, 3)


def test_targets_refuse_an_unknown_roster_before_fetching_users(seeded: Session) -> None:
    fake = three_team_sleeper()
    reader, _ = make_reader(fake)

    with pytest.raises(RosterNotFoundError):
        team_targets(seeded, reader, ANALYSIS_LEAGUE_ID, 9, limit=10)
    assert USERS_PATH not in fake.requested


# --- waiver pickups --------------------------------------------------------------------------


def pickups(
    session: Session, fake: FakeSleeperLeague, roster_id: int
) -> list[tuple[str, float, str | None]]:
    reader, _ = make_reader(fake)
    response = team_waivers(session, reader, ANALYSIS_LEAGUE_ID, roster_id, limit=10)
    return [
        (p.player.player_id, p.lineup_gain, p.drop.player_id if p.drop else None)
        for p in response.pickups
    ]


def test_waivers_offer_unrostered_players_that_start(with_free_agents: Session) -> None:
    # w5 (11) beats w1 (8); r5 (7) can't start over r1, k1 isn't valued, and the better
    # receivers w2 and w3 are on team 2, so they're not free agents.
    assert pickups(with_free_agents, three_team_sleeper(), 1) == [("w5", 3.0, None)]


def test_waivers_drop_the_cheapest_player_when_the_roster_is_full(
    with_free_agents: Session,
) -> None:
    fake = three_team_sleeper(roster_positions=ONE_BENCH)  # five active spots, team 1 has five

    assert pickups(with_free_agents, fake, 1) == [("w5", 3.0, "w1")]


def test_a_player_on_injured_reserve_is_not_a_free_agent(with_free_agents: Session) -> None:
    rosters = [
        roster_json(1, ANALYSIS_ROSTERS[1]),
        roster_json(2, [*ANALYSIS_ROSTERS[2], "w5"], reserve=["w5"]),
        roster_json(3, ANALYSIS_ROSTERS[3], owner=None),
    ]

    assert pickups(with_free_agents, league_sleeper(league_json(), rosters), 1) == []


def test_waivers_cost_two_requests_cold_and_none_warm(with_free_agents: Session) -> None:
    fake = three_team_sleeper()
    reader, client = make_reader(fake)

    team_waivers(with_free_agents, reader, ANALYSIS_LEAGUE_ID, 1, limit=10)
    cold = client.requests_made
    team_waivers(with_free_agents, reader, ANALYSIS_LEAGUE_ID, 3, limit=10)

    assert (cold, client.requests_made, USERS_PATH in fake.requested) == (2, 2, False)


def test_waivers_refuse_an_unknown_roster(with_free_agents: Session) -> None:
    reader, _ = make_reader(three_team_sleeper())

    with pytest.raises(RosterNotFoundError):
        team_waivers(with_free_agents, reader, ANALYSIS_LEAGUE_ID, 9, limit=10)


# --- trades inside the league ----------------------------------------------------------------


def evaluate(
    session: Session,
    fake: FakeSleeperLeague,
    receives_a: list[str],
    receives_b: list[str],
    *,
    roster_a: int = 1,
    roster_b: int = 2,
) -> LeagueTradeResponse:
    reader, _ = make_reader(fake)
    body = LeagueTradeRequest(
        roster_a=roster_a, roster_b=roster_b, receives_a=receives_a, receives_b=receives_b
    )
    return evaluate_in_league(session, reader, ANALYSIS_LEAGUE_ID, body)


def test_a_trade_reports_both_lineup_changes(seeded: Session) -> None:
    response = evaluate(seeded, three_team_sleeper(), ["w3"], ["r2"])

    assert (response.lineup_a.change, response.lineup_b.change) == (4.0, 5.0)


def test_a_trade_says_who_starts_where_before_and_after(seeded: Session) -> None:
    response = evaluate(seeded, three_team_sleeper(), ["w3"], ["r2"])

    seats = [
        (seat.slot, seat.before and seat.before.player_id, seat.after and seat.after.player_id)
        for seat in response.lineup_a.seats
    ]
    # w3 (12 a week) takes w1's (8) spot; r2 was on the bench, so nobody else moves.
    assert seats == [("QB", "q1", "q1"), ("RB", "r1", "r1"), ("WR", "w1", "w3"), ("TE", "t1", "t1")]
    assert [seat.after.points for seat in response.lineup_a.seats if seat.after] == [20, 18, 12, 6]


def test_a_trade_splits_each_change_by_position(seeded: Session) -> None:
    response = evaluate(seeded, three_team_sleeper(), ["w3"], ["r2"])

    assert (response.lineup_a.by_position, response.lineup_b.by_position) == (
        {"QB": 0.0, "RB": 0.0, "WR": 4.0, "TE": 0.0},
        {"QB": 0.0, "RB": 5.0, "WR": 0.0, "TE": 0.0},
    )


def test_a_trade_keeps_the_calculators_market_and_adds_lineup_drivers(seeded: Session) -> None:
    market = evaluate(seeded, three_team_sleeper(), ["w3"], ["r2"]).market

    assert [p.player_id for p in market.side_a.players] == ["w3"]
    assert [d.kind for d in market.drivers][-2:] == ["lineup_change", "lineup_change"]
    assert [d.label for d in market.drivers][-2:] == [
        "Your lineup gains 4.0 pts/week",
        "Their lineup gains 5.0 pts/week",
    ]


def test_a_full_roster_cuts_its_cheapest_player(seeded: Session) -> None:
    # Team 2 takes two for one with no open spot, so it cuts r3, the bench player its new
    # lineup misses least; the incoming players are cut last.
    fake = three_team_sleeper(roster_positions=ONE_BENCH)

    response = evaluate(seeded, fake, ["w3"], ["r2", "w1"])

    assert ([p.player_id for p in response.lineup_b.dropped], response.lineup_a.dropped) == (
        ["r3"],
        [],
    )
    assert response.market.drivers[-1].label == "They'd drop Player r3 to make room"


def test_an_unvalued_player_trades_at_zero(with_free_agents: Session) -> None:
    rosters = [
        roster_json(1, ANALYSIS_ROSTERS[1]),
        roster_json(2, [*ANALYSIS_ROSTERS[2], "k1"]),
        roster_json(3, ANALYSIS_ROSTERS[3], owner=None),
    ]

    response = evaluate(with_free_agents, league_sleeper(league_json(), rosters), ["k1"], [])

    assert (response.market.side_a.players[0].value, response.market.verdict) == (0.0, "even")


def test_a_trade_refuses_a_player_the_sender_does_not_have(seeded: Session) -> None:
    with pytest.raises(PlayerNotOnRosterError, match="Roster 2 doesn't have player"):
        evaluate(seeded, three_team_sleeper(), ["w1"], ["r2"])  # w1 is team 1's


def test_a_trade_refuses_an_unknown_roster(seeded: Session) -> None:
    with pytest.raises(RosterNotFoundError):
        evaluate(seeded, three_team_sleeper(), ["w3"], ["r2"], roster_b=9)


def test_a_trade_costs_two_requests_cold_and_none_warm(seeded: Session) -> None:
    reader, client = make_reader(three_team_sleeper())
    body = LeagueTradeRequest(roster_a=1, roster_b=2, receives_a=["w3"], receives_b=["r2"])

    evaluate_in_league(seeded, reader, ANALYSIS_LEAGUE_ID, body)
    cold = client.requests_made
    evaluate_in_league(seeded, reader, ANALYSIS_LEAGUE_ID, body)

    assert (cold, client.requests_made) == (2, 2)
