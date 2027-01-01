"""The training side: features must not see the future, and seasons must not leak."""

from datetime import UTC, datetime

import pandas as pd
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import PlayerOutlookRow
from app.valuation.formats import LeagueFormat
from outcome_model.evaluate import PastTrade, score_trades
from outcome_model.features import STATS, SeasonFiles, season_table
from outcome_model.player_model import inputs, predict
from outcome_model.publish import publish

PLAYERS = {"g-star": 20.0, "g-solid": 12.0, "g-free": 8.0}


def make_files(season: int = 2026, *, weeks: int = 16, late_points: float = 0.0) -> SeasonFiles:
    """Three DEN running backs who score the same every week; `late_points` is added from
    week 6 on. Week 9 is the bye."""
    playing = [week for week in range(1, weeks + 1) if week != 9]
    stats = pd.DataFrame(
        [
            {"player": player, "week": week, "position": "RB", "team": "DEN"}
            | dict.fromkeys(STATS, 0.0)
            | {"points": points + (late_points if week >= 6 else 0.0)}
            for player, points in PLAYERS.items()
            for week in playing
        ]
    )
    roster = pd.DataFrame(
        {
            "gsis_id": list(PLAYERS),
            "sleeper_id": ["1", "2", "3"],
            "team": "DEN",
            "position": "RB",
            "years_exp": 3,
            "draft_number": [1, 40, None],
        }
    ).set_index("gsis_id")
    first = pd.Timestamp(f"{season}-09-13 17:00", tz="UTC")
    games = pd.DataFrame(
        {
            "week": [week for week in range(1, 19) if week != 9],
            "team": "DEN",
            "kickoff": [first + pd.Timedelta(weeks=w - 1) for w in range(1, 19) if w != 9],
        }
    )
    return SeasonFiles(season, games, stats, roster, injuries={("g-star", 5): 4})


def table(**changes: float) -> pd.DataFrame:
    return season_table(make_files(**changes), make_files(2025))  # type: ignore[arg-type]


def test_features_for_a_week_ignore_everything_from_that_week_on() -> None:
    normal, different_future = table(), table(late_points=30.0)
    features = [c for c in normal.columns if not c.startswith("after_")]
    early = normal.week <= 6  # week 6 is the first game that differs
    pd.testing.assert_frame_equal(
        normal.loc[early, features], different_future.loc[early, features]
    )
    assert (normal.after_points[early] != different_future.after_points[early]).all()


def test_outcome_counts_games_from_that_week_through_week_16() -> None:
    row = table().query("player == 'g-star' and week == 8").iloc[0]
    # Weeks 8 and 10-16: eight games, with the week 9 bye left out.
    assert (row.games_left, row.after_games, row.after_points) == (8, 8, 160.0)


def test_the_injury_feature_is_last_weeks_report_never_this_weeks() -> None:
    star = table().query("player == 'g-star'").set_index("week").injury
    assert (star[5], star[6], star[7]) == (0, 4, 0)


def test_weeks_nobody_has_reached_are_left_out() -> None:
    assert table(weeks=7).week.max() == 8


def test_training_on_the_season_being_predicted_is_refused() -> None:
    with pytest.raises(ValueError, match="only on seasons before"):
        predict(table(), table())


def test_rounding_noise_never_reaches_the_model() -> None:
    rows = table()
    noisy = rows.assign(mean_points=rows.mean_points + 1e-14, last_points=rows.last_points - 1e-14)
    pd.testing.assert_frame_equal(inputs(rows), inputs(noisy), check_exact=True)


def predicted() -> pd.DataFrame:
    """The table with made-up predictions: each player keeps scoring what he has."""
    rows = table()
    return rows.assign(
        standard_points=rows.mean_points, receptions=0.0, games_share=1.0, spread=1.0
    )


def test_a_trade_is_scored_from_the_first_kickoff_after_it() -> None:
    # Made on Monday after week 4, so weeks 5-8 and 10-16 count: 11 games.
    trade = PastTrade(
        league_id="L",
        made_at=datetime(2026, 10, 5, tzinfo=UTC),
        fmt=LeagueFormat(teams=1, ppr=1.0, slots={"RB": 2}),
        sides=(("1",), ("2",)),
    )
    scored, left_out = score_trades([trade], make_files(), predicted())
    row = scored.iloc[0]
    assert not left_out
    # Replacement is the third back, 8 a game: (20 - 8) x 11 against (12 - 8) x 11.
    assert row.actual == pytest.approx(12 * 11 - 4 * 11)
    assert row.expected == pytest.approx(row.actual, abs=0.01)


def test_trades_before_the_first_games_are_counted_as_left_out() -> None:
    trade = PastTrade("L", datetime(2026, 9, 1, tzinfo=UTC), LeagueFormat(), (("1",), ("2",)))
    scored, left_out = score_trades([trade], make_files(), predicted())
    assert scored.empty
    assert left_out == {"before the end of week 1": 1}


def test_publishing_replaces_the_season_under_sleeper_ids(db_session: Session) -> None:
    files, rows = make_files(), predicted()
    publish(db_session, files, rows, trained_through=2025)
    stored = publish(db_session, files, rows[rows.week == 5], trained_through=2025)
    saved = db_session.scalars(select(PlayerOutlookRow)).all()
    assert stored == len(saved) == 3
    assert {(row.player_id, row.week) for row in saved} == {("1", 5), ("2", 5), ("3", 5)}
