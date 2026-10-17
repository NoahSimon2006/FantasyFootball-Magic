"""In-league trades on tiny leagues whose lineups can be worked out on paper (see `factories`)."""

from app.valuation.league_trade import (
    LeagueTradeEvaluation,
    LineupImpact,
    evaluate_league_trade,
    lineup_impact,
)
from app.valuation.trade import evaluate_trade
from tests.valuation.factories import TinyLeague, make_league


def impact(
    league: TinyLeague,
    roster_id: int,
    incoming: list[str],
    *,
    outgoing: tuple[str, ...] = (),
    roster_limit: int | None,
) -> LineupImpact:
    return lineup_impact(
        league.rosters[roster_id],
        outgoing,
        incoming,
        league.values,
        league.weekly,
        league.positions,
        league.slots,
        roster_limit=roster_limit,
    )


def trade(
    league: TinyLeague, receives_a: list[str], receives_b: list[str], roster_limit: int | None
) -> LeagueTradeEvaluation:
    """Team 1 is team A, team 2 is team B."""
    return evaluate_league_trade(
        league.rosters[1],
        league.rosters[2],
        receives_a,
        receives_b,
        league.values,
        league.weekly,
        league.positions,
        league.slots,
        roster_limit,
    )


# Team 1 sends RB2 (a bench back) for two starting receivers, WR3 and WR4. One RB and two WR
# seats, a 4-player roster limit, both rosters full:
#   team 1 before: RB1 20, WR1 10 + WR2 3 = 33; after: RB1 20, WR3 16 + WR4 14 = 50, with five
#     players, so it cuts one. WR1 and WR2 no longer start (both cost 0); WR2 is worth less.
#   team 2 before: RB3 8, WR3 16 + WR4 14 = 38; after: RB2 12, WR5 13 + nobody = 25.
TWO_FOR_ONE_ROSTERS = {
    1: {"RB1": 20, "RB2": 12, "WR1": 10, "WR2": 3},
    2: {"RB3": 8, "WR3": 16, "WR4": 14, "WR5": 13},
}
TWO_FOR_ONE = make_league(TWO_FOR_ONE_ROSTERS, {"RB": 1, "WR": 2})


def test_a_two_for_one_makes_the_team_taking_two_cut_one_and_the_other_team_nobody() -> None:
    result = trade(TWO_FOR_ONE, ["WR3", "WR4"], ["RB2"], roster_limit=4)

    assert (result.team_a.dropped, result.team_b.dropped) == (("WR2",), ())
    assert (result.team_a.change, result.team_b.change) == (17.0, -13.0)


def test_the_change_is_split_by_the_position_of_the_starters() -> None:
    result = trade(TWO_FOR_ONE, ["WR3", "WR4"], ["RB2"], roster_limit=4)

    assert result.team_a.by_position == {"QB": 0.0, "RB": 0.0, "WR": 17.0, "TE": 0.0}
    assert result.team_b.by_position == {"QB": 0.0, "RB": 4.0, "WR": -17.0, "TE": 0.0}


def test_the_market_verdict_is_the_calculators_for_the_same_players() -> None:
    result = trade(TWO_FOR_ONE, ["WR3", "WR4"], ["RB2"], roster_limit=4)

    assert result.market == evaluate_trade(["WR3", "WR4"], ["RB2"], TWO_FOR_ONE.values)


def test_without_a_known_roster_limit_nobody_is_cut() -> None:
    result = trade(TWO_FOR_ONE, ["WR3", "WR4"], ["RB2"], roster_limit=None)

    assert (result.team_a.dropped, result.team_a.after) == ((), 50.0)


def test_a_roster_already_over_the_limit_is_not_cut_for_a_one_for_one() -> None:
    # Team 1 has 4 players under a 3-player limit (the league shrank its bench); a 1-for-1
    # leaves it at 4, so the trade forces no cut.
    result = trade(TWO_FOR_ONE, ["WR3"], ["RB2"], roster_limit=3)

    assert result.team_a.dropped == ()


def test_the_cut_is_the_lowest_cost_player_who_did_not_just_arrive() -> None:
    # One RB and one WR seat, two weeks, RB1 on bye in week 2. Taking in WR3 puts the 4-player
    # roster at 5. Lineup cost of each player (points per week lost without him):
    #   RB1 5 (RB2 replaces him in week 1), RB2 5 (nobody covers RB1's bye),
    #   WR1 2 (WR3 replaces him), WR2 0 (never starts), WR3 0 but he just arrived.
    # Cutting the lowest-scoring bench player would cut RB2, the lowest value would cut WR3.
    league = make_league(
        {1: {"RB1": 20, "RB2": 10, "WR1": 15, "WR2": 11}},
        {"RB": 1, "WR": 1},
        free_agents={"WR3": 13},
        byes={"RB1": {2}},
        values={"WR3": 18},
    )

    result = impact(league, 1, ["WR3"], roster_limit=4)

    assert result.dropped == ("WR2",)


def test_cuts_are_made_one_at_a_time_so_two_backups_are_not_both_cut() -> None:
    # RB2 and RB3 both cover RB1's week-3 bye, so each one alone costs 0. Cutting two players
    # by those first costs would cut both and leave week 3 without a running back (8 points).
    # Recomputed after the first cut, RB3 costs 8/3 and WR2 (WR1's week-1 cover) costs 6/3.
    league = make_league(
        {1: {"RB1": 20, "RB2": 8, "RB3": 8, "WR1": 15, "WR2": 6}},
        {"RB": 1, "WR": 1, "TE": 1},
        free_agents={"TE1": 6, "TE2": 5},
        weeks=3,
        byes={"RB1": {3}, "WR1": {1}},
    )

    result = impact(league, 1, ["TE1", "TE2"], roster_limit=5)

    assert result.dropped == ("RB2", "WR2")


def test_players_we_do_not_value_are_cut_only_after_the_ones_we_do() -> None:
    # A kicker's lineup cost reads 0 only because we don't project kickers; cutting him would
    # be advice we can't back up, so the bench receiver goes even though he is worth more.
    league = make_league(
        {1: {"RB1": 20, "WR1": 15, "WR2": 5, "PK1": 9}},
        {"RB": 1, "WR": 1},
        free_agents={"WR3": 12},
        positions={"PK1": "K"},
        values={"PK1": 0.0},
    )

    result = impact(league, 1, ["WR3"], roster_limit=4)

    assert result.dropped == ("WR2",)


def test_a_player_sent_away_frees_his_spot() -> None:
    league = make_league(
        {1: {"RB1": 20, "WR1": 15, "WR2": 5}},
        {"RB": 1, "WR": 1},
        free_agents={"WR3": 17},
    )

    result = impact(league, 1, ["WR3"], outgoing=("WR1",), roster_limit=3)

    assert (result.dropped, result.change) == ((), 2.0)


def test_with_no_weeks_left_nothing_changes() -> None:
    league = make_league(TWO_FOR_ONE_ROSTERS, {"RB": 1, "WR": 2}, weeks=0)

    result = trade(league, ["WR3", "WR4"], ["RB2"], roster_limit=None)

    assert (result.team_a.before, result.team_a.after, result.team_a.change) == (0.0, 0.0, 0.0)
