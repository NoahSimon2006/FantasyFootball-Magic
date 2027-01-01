"""The outcome arithmetic, on players simple enough to check by hand."""

import math
from dataclasses import replace

import pytest

from app.valuation.formats import LeagueFormat
from app.valuation.outcome import (
    WIN_PROBABILITY_SCALE,
    OutcomeEstimate,
    PlayerOutlook,
    estimate_outcome,
    replacement_per_game,
)

STAR = PlayerOutlook(
    position="RB", standard_points=18, receptions=2, games_share=1.0, games_left=5, spread=1
)
LEVEL = {"QB": 15.0, "RB": 10.0, "WR": 10.0, "TE": 8.0}


def estimate(a: list[PlayerOutlook], b: list[PlayerOutlook], ppr: float = 1.0) -> OutcomeEstimate:
    return estimate_outcome(a, b, LEVEL, ppr=ppr)


def test_a_sure_star_is_worth_his_edge_over_replacement_times_his_games() -> None:
    # 18 + 2 catches = 20 a game, 10 above replacement, 5 games. Ten spreads above the floor,
    # so the "could turn out worse than a free agent" part is nil.
    assert estimate([STAR], [STAR]).expected_a == pytest.approx(50)


def test_receptions_count_only_as_much_as_the_league_says() -> None:
    assert estimate([STAR], [STAR], ppr=0.0).expected_a == pytest.approx(40)


def test_expected_missed_games_lower_the_expected_value() -> None:
    often_hurt = replace(STAR, games_share=0.6)
    assert estimate([often_hurt], [STAR]).expected_a == pytest.approx(30)


def test_a_replacement_level_player_still_has_upside() -> None:
    # Edge 0: the positive half of a normal distribution averages spread / sqrt(2 pi) a game.
    average = replace(STAR, standard_points=8, spread=4)
    assert estimate([average], [STAR]).expected_a == pytest.approx(5 * 4 / math.sqrt(2 * math.pi))


def test_identical_sides_are_a_coin_flip() -> None:
    assert estimate([STAR], [STAR]).win_probability_a == 0.5


def test_swapping_the_sides_mirrors_the_probability() -> None:
    other = replace(STAR, standard_points=15, games_share=0.8, spread=4)
    forward, backward = estimate([STAR], [other]), estimate([other], [STAR])
    assert forward.win_probability_a > 0.5
    assert forward.win_probability_a == pytest.approx(1 - backward.win_probability_a)


def test_more_uncertainty_pulls_the_probability_toward_even() -> None:
    worse = replace(STAR, standard_points=15, spread=2)
    shaky = replace(worse, spread=6)
    assert estimate([STAR], [worse]).win_probability_a > estimate([STAR], [shaky]).win_probability_a


def test_the_probability_is_the_scaled_margin_in_standard_deviations() -> None:
    # Far above replacement the floor never binds, so each side's variance is (spread x games)^2.
    better = replace(STAR, standard_points=19)
    deviations = (55 - 50) / math.sqrt(5**2 + 5**2)
    expected = 1 / (1 + math.exp(-WIN_PROBABILITY_SCALE * deviations))
    assert estimate([better], [STAR]).win_probability_a == pytest.approx(expected, abs=1e-6)


def test_players_with_no_games_left_are_a_coin_flip_not_an_error() -> None:
    done = replace(STAR, games_left=0)
    result = estimate([done], [done])
    assert (result.win_probability_a, result.expected_a) == (0.5, 0.0)


def test_replacement_is_the_best_player_nobody_would_start() -> None:
    outlooks = {f"rb{i}": replace(STAR, standard_points=20 - i, receptions=0) for i in range(5)}
    fmt = LeagueFormat(teams=2, ppr=1.0, slots={"RB": 1})
    assert replacement_per_game(outlooks, fmt)["RB"] == 18  # two start; the third is free
