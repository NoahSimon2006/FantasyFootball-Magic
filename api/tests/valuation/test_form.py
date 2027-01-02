"""Mixing real results into projections, with numbers small enough to check by hand."""

import pytest

from app.valuation.form import SeasonPoints, blend
from app.valuation.projection_values import WeeklyProjection

PROJECTED_TEN = WeeklyProjection("p1", week=6, pts_ppr=10.0, pts_half_ppr=9.0, pts_std=8.0)


def season(games: int, per_game: float, year: int = 2026) -> SeasonPoints:
    total = games * per_game
    return SeasonPoints(year, games, pts_ppr=total, pts_half_ppr=total, pts_std=total)


def test_a_player_with_no_games_keeps_his_projection_exactly() -> None:
    assert blend(PROJECTED_TEN, None, None) == PROJECTED_TEN


def test_this_seasons_games_pull_the_projection_toward_what_he_scored() -> None:
    mixed = blend(PROJECTED_TEN, season(5, 20.0), None)

    assert mixed.pts_ppr == pytest.approx((20 * 10 + 5 * 20) / 25)
    assert mixed.pts_std == pytest.approx((20 * 8 + 5 * 20) / 25)
    assert mixed.week == 6


def test_last_season_counts_as_at_most_four_games() -> None:
    mixed = blend(PROJECTED_TEN, None, season(17, 22.0, year=2025))

    assert mixed.pts_ppr == pytest.approx((20 * 10 + 4 * 22) / 24)


def test_results_matter_more_as_the_season_goes_on() -> None:
    pull = [blend(PROJECTED_TEN, season(games, 20.0), None).pts_ppr for games in (1, 8, 16)]

    assert pull == sorted(pull)
    assert pull[-1] < 20.0


def test_games_with_no_points_count_against_a_player() -> None:
    assert blend(PROJECTED_TEN, season(5, 0.0), None).pts_ppr == pytest.approx(8.0)


def test_points_per_game_follow_the_leagues_reception_scoring() -> None:
    points = SeasonPoints(2026, games=2, pts_ppr=40.0, pts_half_ppr=30.0, pts_std=20.0)

    assert [points.per_game(ppr) for ppr in (0.0, 0.5, 1.0)] == [10.0, 15.0, 20.0]
