"""Team strength math on leagues small enough to check by hand."""

import pytest

from app.valuation.lineup import season_lineup
from app.valuation.team_strength import (
    Grade,
    bench_value,
    grade_league,
    group_points_over_replacement,
    league_median_starters,
    power_ranks,
    surplus_and_needs,
    value_weighted_age,
)

# --- grade_league ------------------------------------------------------------------------

# The textbook set: mean 5, population standard deviation exactly 2.
CLASSIC = [2.0, 4.0, 4.0, 4.0, 5.0, 5.0, 7.0, 9.0]


def one_group(scores: list[float]) -> dict[int, dict[str, float]]:
    return {team: {"RB": score} for team, score in enumerate(scores, start=1)}


def test_grades_have_hand_computed_z_scores_with_population_sigma() -> None:
    grades = grade_league(one_group(CLASSIC))

    z = [grades[team]["RB"].z for team in range(1, 9)]
    assert z == pytest.approx([-1.5, -0.5, -0.5, -0.5, 0.0, 0.0, 1.0, 2.0])


def test_grades_use_competition_ranking_for_ties() -> None:
    grades = grade_league(one_group(CLASSIC))

    ranks = [(grades[team]["RB"].rank, grades[team]["RB"].tied) for team in range(1, 9)]
    assert ranks == [
        (8, False),  # 2 is last
        (5, True),  # three teams share 4: T-5th, and the next rank would be 8th
        (5, True),
        (5, True),
        (3, True),  # two teams share 5: T-3rd
        (3, True),
        (2, False),
        (1, False),
    ]


def test_grades_are_a_frozen_value() -> None:
    grade = grade_league(one_group(CLASSIC))[8]["RB"]

    assert (grade.rank, grade.tied, grade.of) == (1, False, 8)
    assert grade.z == pytest.approx(2.0)
    with pytest.raises(AttributeError):
        grade.rank = 2  # type: ignore[misc]


def test_a_league_with_no_spread_ties_every_team_at_first_with_zero_z() -> None:
    grades = grade_league(one_group([5.0, 5.0, 5.0, 5.0]))

    assert all(g["RB"] == Grade(rank=1, tied=True, of=4, z=0.0) for g in grades.values())


def test_float_noise_does_not_break_a_tie() -> None:
    grades = grade_league(one_group([0.1 + 0.2, 0.3, 0.9]))

    assert (grades[1]["RB"].rank, grades[1]["RB"].tied) == (2, True)
    assert (grades[2]["RB"].rank, grades[2]["RB"].tied) == (2, True)
    assert grades[1]["RB"].z == grades[2]["RB"].z
    assert grades[3]["RB"].rank == 1


@pytest.mark.parametrize("teams", [10, 12, 14])
def test_rank_out_of_follows_the_leagues_team_count(teams: int) -> None:
    grades = grade_league(one_group([float(i) for i in range(teams)]))

    assert {g["RB"].of for g in grades.values()} == {teams}
    assert sorted(g["RB"].rank for g in grades.values()) == list(range(1, teams + 1))
    assert grades[teams]["RB"].rank == 1  # the highest score is team `teams`


def test_each_group_is_graded_independently() -> None:
    grades = grade_league({1: {"QB": 10.0, "RB": 1.0}, 2: {"QB": 20.0, "RB": 0.0}})

    assert (grades[1]["QB"].rank, grades[1]["RB"].rank) == (2, 1)
    assert (grades[2]["QB"].rank, grades[2]["RB"].rank) == (1, 2)
    assert grades[1]["QB"].z == pytest.approx(-1.0)


def test_a_one_team_league_has_rank_one_and_no_tie() -> None:
    assert grade_league({7: {"QB": 3.0}})[7]["QB"] == Grade(rank=1, tied=False, of=1, z=0.0)


def test_grading_an_empty_league_gives_nothing() -> None:
    assert grade_league({}) == {}


def test_teams_with_different_groups_are_rejected() -> None:
    with pytest.raises(ValueError, match="different groups"):
        grade_league({1: {"QB": 1.0}, 2: {"RB": 1.0}})


# --- power_ranks -------------------------------------------------------------------------


def test_power_ranks_order_teams_by_lineup_points() -> None:
    assert power_ranks({1: 100.0, 2: 120.0, 3: 110.0}) == {1: 3, 2: 1, 3: 2}


def test_power_ranks_share_a_rank_for_ties_and_skip_the_next() -> None:
    assert power_ranks({1: 100.0, 2: 120.0, 3: 120.0, 4: 90.0}) == {1: 3, 2: 1, 3: 1, 4: 4}


def test_power_ranks_of_nobody_is_empty() -> None:
    assert power_ranks({}) == {}


# --- group_points_over_replacement -------------------------------------------------------

POSITIONS = {"QB1": "QB", "QB2": "QB", "RB1": "RB"}


def test_group_points_over_replacement_is_points_per_week_above_replacements_share() -> None:
    weekly = {1: {"QB1": 20.0, "RB1": 10.0}, 2: {"QB1": 18.0, "RB1": 12.0}}
    season = season_lineup(["QB1", "RB1"], weekly, POSITIONS, {"QB": 1, "RB": 1})

    result = group_points_over_replacement(season, {"QB": 30.0, "RB": 10.0}, weeks=2)

    # QB: (38 - 2 starts x 30/2) / 2 weeks = 4.0.  RB: (22 - 2 x 10/2) / 2 = 6.0.
    assert result == {"QB": 4.0, "RB": 6.0, "WR": 0.0, "TE": 0.0}


def test_a_week_without_a_starter_gets_no_replacement_credit_or_penalty() -> None:
    weekly = {1: {"QB1": 20.0}, 2: {}}  # QB1 on bye in week 2
    season = season_lineup(["QB1"], weekly, POSITIONS, {"QB": 1})

    result = group_points_over_replacement(season, {"QB": 30.0}, weeks=2)

    assert result["QB"] == pytest.approx((20.0 - 15.0) / 2)


def test_group_points_over_replacement_needs_at_least_one_week() -> None:
    season = season_lineup([], {}, {}, {"QB": 1})

    with pytest.raises(ValueError, match="weeks"):
        group_points_over_replacement(season, {}, weeks=0)


# --- bench_value and value_weighted_age --------------------------------------------------


def test_bench_value_sums_value_of_players_outside_the_lineup() -> None:
    values = {"a": 10.0, "b": 5.0, "c": 3.0}

    assert bench_value(values, ["a", "b", "c", "k"], {"a"}) == 8.0  # k has no value: counts 0


def test_bench_value_of_a_roster_with_everyone_starting_is_zero() -> None:
    assert bench_value({"a": 10.0}, ["a"], ["a"]) == 0.0


def test_value_weighted_age_weights_by_value() -> None:
    # (10 x 20 + 30 x 30) / 40 = 27.5
    assert value_weighted_age({"a": 10.0, "b": 30.0}, {"a": 20, "b": 30}) == 27.5


def test_value_weighted_age_skips_players_without_an_age_or_value() -> None:
    values = {"a": 10.0, "b": 30.0, "c": 0.0, "d": 50.0}

    assert value_weighted_age(values, {"a": 20, "b": None, "c": 40}) == 20.0


def test_value_weighted_age_is_none_when_no_valued_player_has_an_age() -> None:
    assert value_weighted_age({"a": 10.0}, {}) is None
    assert value_weighted_age({"a": 0.0}, {"a": 25}) is None
    assert value_weighted_age({}, {"a": 25}) is None


# --- surplus_and_needs -------------------------------------------------------------------

SN_SLOTS = {"QB": 1, "RB": 1, "WR": 1}
SN_POSITIONS = {"qb": "QB", "rb1": "RB", "rb2": "RB", "wr": "WR"}
SN_WEEKLY = {
    week: {"qb": 20.0, "rb1": 10.0, "rb2": 4.0, "wr": 6.0} for week in (1, 2)
}  # two identical weeks


def test_a_position_with_nobody_is_the_need_when_a_median_starter_would_start() -> None:
    weekly = {1: {"QB1": 20.0, "RB1": 15.0}, 2: {"QB1": 20.0, "RB1": 15.0}}
    median = {"QB": {1: 18.0, 2: 18.0}, "RB": {1: 12.0, 2: 12.0}, "WR": {1: 8.0, 2: 9.0}}

    needs = surplus_and_needs(
        ["QB1", "RB1"], weekly, {"QB1": "QB", "RB1": "RB"}, SN_SLOTS, {}, median
    )

    # No WR at all: the median starter adds (8 + 9) / 2 = 8.5 per week. QB and RB don't improve.
    assert needs.needs == ("WR",)
    assert needs.need_gains == {"QB": 0.0, "RB": 0.0, "WR": 8.5, "TE": 0.0}


def test_needs_are_ordered_by_gain_and_skip_positions_the_league_does_not_start() -> None:
    weekly = {1: {"QB1": 20.0, "RB1": 5.0}}
    median = {"QB": {1: 10.0}, "RB": {1: 9.0}, "WR": {1: 7.0}, "TE": {1: 12.0}}

    needs = surplus_and_needs(
        ["QB1", "RB1"], weekly, {"QB1": "QB", "RB1": "RB"}, SN_SLOTS, {}, median
    )

    # RB gains 9 - 5 = 4, WR gains 7. TE isn't startable in this league (no TE or FLEX slot).
    assert needs.needs == ("WR", "RB")
    assert needs.need_gains["TE"] == 0.0


def test_needs_average_over_all_remaining_weeks() -> None:
    weekly = {1: {"RB1": 5.0}, 2: {"RB1": 5.0}}
    median = {"RB": {1: 9.0}}  # the median profile only covers week 1

    needs = surplus_and_needs(["RB1"], weekly, {"RB1": "RB"}, {"RB": 1}, {}, median)

    assert needs.need_gains["RB"] == pytest.approx((9.0 - 5.0) / 2)


def test_surplus_lists_bench_players_first_then_starters_by_score() -> None:
    roster = ["qb", "rb1", "rb2", "wr"]
    values = {"qb": 40.0, "rb1": 30.0, "rb2": 20.0, "wr": 15.0}

    result = surplus_and_needs(roster, SN_WEEKLY, SN_POSITIONS, SN_SLOTS, values, {})

    # Season-point lineup costs: rb2 0 (never starts), rb1 (10 - 4) x 2 = 12, wr 6 x 2 = 12,
    # qb 20 x 2 = 40. Scores: rb2 20, rb1 18, wr 3, qb 0 (dropped: not positive).
    assert result.surplus == ("rb2", "rb1", "wr")


def test_bench_players_come_first_even_with_a_lower_score_and_the_limit_applies() -> None:
    roster = ["qb", "rb1", "rb2", "wr"]
    values = {"qb": 40.0, "rb1": 30.0, "rb2": 5.0, "wr": 15.0}

    result = surplus_and_needs(
        roster, SN_WEEKLY, SN_POSITIONS, SN_SLOTS, values, {}, surplus_limit=2
    )

    assert result.surplus == ("rb2", "rb1")  # rb2 scores 5 < rb1's 18 but sits on the bench


def test_players_whose_cost_exceeds_their_value_or_with_no_value_are_not_surplus() -> None:
    roster = ["rb1", "wr", "rb2"]
    values = {"rb1": 30.0, "wr": 10.0}  # wr: 10 - 12 < 0; rb2 has no value

    result = surplus_and_needs(roster, SN_WEEKLY, SN_POSITIONS, SN_SLOTS, values, {})

    assert result.surplus == ("rb1",)


def test_an_empty_roster_has_no_surplus_and_no_gain_without_weeks() -> None:
    result = surplus_and_needs([], {}, {}, SN_SLOTS, {}, {"QB": {1: 10.0}})

    assert result.surplus == ()
    assert result.needs == ()


# --- league_median_starters --------------------------------------------------------------


def test_league_median_starters_takes_the_median_of_each_positions_starters_per_week() -> None:
    weekly = {
        1: {"a": 10.0, "b": 20.0, "c": 40.0, "t": 5.0},
        2: {"a": 8.0, "b": 12.0, "c": 30.0},  # the tight end is on bye
    }
    positions = {"a": "RB", "b": "RB", "c": "RB", "t": "TE"}
    slots = {"RB": 1, "TE": 1}
    lineups = {
        1: season_lineup(["a", "t"], weekly, positions, slots),
        2: season_lineup(["b"], weekly, positions, slots),
        3: season_lineup(["c"], weekly, positions, slots),
    }

    median = league_median_starters(lineups, weekly, positions)

    assert median["RB"] == {1: 20.0, 2: 12.0}  # medians of (10, 20, 40) and (8, 12, 30)
    assert median["TE"] == {1: 5.0}  # nobody started a tight end in week 2


def test_league_median_starters_averages_the_middle_pair_for_an_even_count() -> None:
    weekly = {1: {"a": 10.0, "b": 20.0}}
    positions = {"a": "RB", "b": "RB"}
    lineups = {
        1: season_lineup(["a"], weekly, positions, {"RB": 1}),
        2: season_lineup(["b"], weekly, positions, {"RB": 1}),
    }

    assert league_median_starters(lineups, weekly, positions) == {"RB": {1: 15.0}}
