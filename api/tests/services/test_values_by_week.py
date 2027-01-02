"""Values from projections plus real results, from before week 1 to after the last week.

A 1-team league starting one QB, so the second QB is replacement level.
"""

from datetime import UTC, date, datetime, timedelta
from types import MappingProxyType

import pytest
from sqlalchemy.orm import Session

from app.config import Settings
from app.services import values as values_service
from app.services.player_values_out import player_value_out
from app.services.trending import value_moves
from app.services.values import ValuesResult, compute_values, load_snapshot
from app.valuation.formats import LeagueFormat
from tests.seed import (
    add_player,
    add_results,
    add_schedule,
    add_snapshot,
    monday_night,
)

ONE_QB_TEAM = LeagueFormat(teams=1, slots=MappingProxyType({"QB": 1}))
ALL_WEEKS = tuple(range(1, 19))


@pytest.fixture(autouse=True)
def unpinned(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(_env_file=None, values_snapshot_date=None)
    monkeypatch.setattr(values_service, "get_settings", lambda: settings)


def it_is(monkeypatch: pytest.MonkeyPatch, day: date, hour: int = 18) -> None:
    now = datetime(day.year, day.month, day.day, hour, tzinfo=UTC)
    monkeypatch.setattr(values_service, "utc_now", lambda: now)


@pytest.fixture
def season_2027(db_session: Session) -> Session:
    """A 2027 preseason snapshot, with 2026 results behind the veteran only."""
    add_player(db_session, "vet", "QB", team="BUF")
    add_player(db_session, "rookie", "QB", team="NYJ")
    add_snapshot(
        db_session, date(2027, 9, 1), {"vet": 20, "rookie": 10}, weeks=ALL_WEEKS, season=2027
    )
    add_schedule(db_session, {"vet": "NYJ", "rookie": "BUF"}, season=2027)
    add_results(db_session, "vet", dict.fromkeys(range(1, 18), 26.0))  # 2026
    return db_session


def shown(result: ValuesResult, player_id: str):  # type: ignore[no-untyped-def]
    return player_value_out(result, player_id, result.players.get(player_id))


@pytest.mark.parametrize("day", [date(2027, 9, 1), date(2027, 9, 10)])
def test_week_one_leans_on_projections_and_last_season(
    season_2027: Session, monkeypatch: pytest.MonkeyPatch, day: date
) -> None:
    it_is(monkeypatch, day)

    result = compute_values(season_2027, ONE_QB_TEAM)

    assert (result.season, result.from_week, result.through_week) == (2027, 1, 17)
    assert result.values["vet"].ros_points == pytest.approx(17 * (20 * 20 + 4 * 26) / 24)
    assert result.values["rookie"].ros_points == pytest.approx(17 * 10)  # projection untouched
    vet, rookie = shown(result, "vet"), shown(result, "rookie")
    assert (vet.form.season, vet.form.games, vet.form.points_per_game) == (2026, 17, 26.0)
    assert rookie.form is None
    assert (vet.this_week.week, vet.this_week.points, vet.this_week.opponent) == (1, 20, "NYJ")


def test_an_unfinished_week_never_counts_as_a_result(
    season_2027: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    add_results(season_2027, "vet", {1: 50.0, 2: 99.0}, season=2027)
    it_is(monkeypatch, monday_night(2, 2027))  # week 2 ends tonight

    result = compute_values(season_2027, ONE_QB_TEAM)

    assert result.from_week == 2
    assert shown(result, "vet").form.games == 1
    assert shown(result, "vet").form.points_per_game == 50.0


def test_the_week_turns_over_on_tuesday_morning_in_the_us(
    season_2027: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    tuesday = monday_night(1, 2027) + timedelta(days=1)
    it_is(monkeypatch, tuesday, hour=5)  # Monday night's game has just ended
    assert compute_values(season_2027, ONE_QB_TEAM).from_week == 1

    it_is(monkeypatch, tuesday, hour=13)
    assert compute_values(season_2027, ONE_QB_TEAM).from_week == 2


@pytest.mark.parametrize("day", [monday_night(17, 2027), date(2028, 3, 1)])
def test_the_last_week_stays_current_after_the_season(
    season_2027: Session, monkeypatch: pytest.MonkeyPatch, day: date
) -> None:
    it_is(monkeypatch, day)

    assert compute_values(season_2027, ONE_QB_TEAM).from_week == 17


def test_an_old_snapshot_without_dates_moves_on_using_result_dates(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    add_player(db_session, "q1", "QB")
    add_snapshot(db_session, date(2026, 12, 31), {"q1": 20}, weeks=tuple(range(10, 18)))
    add_results(db_session, "q1", dict.fromkeys(range(1, 17), 20.0))
    it_is(monkeypatch, date(2026, 12, 31))

    assert compute_values(db_session, ONE_QB_TEAM).from_week == 17


def test_a_dated_snapshot_only_sees_results_from_before_its_day(db_session: Session) -> None:
    add_player(db_session, "q1", "QB")
    day = monday_night(5) + timedelta(days=3)
    add_snapshot(db_session, day, {"q1": 20}, weeks=ALL_WEEKS)
    add_results(db_session, "q1", dict.fromkeys(range(1, 17), 20.0))

    snapshot = load_snapshot(db_session, day)

    assert (snapshot.current_week, snapshot.form["q1"].games) == (6, 5)


def test_trending_credits_a_player_for_what_he_did_since(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    add_player(db_session, "q1", "QB")
    now = monday_night(6) + timedelta(days=2)
    for day in (now, now - timedelta(days=7)):
        add_snapshot(db_session, day, {"q1": 20}, weeks=ALL_WEEKS)
    add_results(db_session, "q1", {**dict.fromkeys(range(1, 6), 20.0), 6: 46.0})
    it_is(monkeypatch, now)

    moves = value_moves(db_session, ONE_QB_TEAM, days=7)

    assert moves is not None
    (move,) = moves.moves
    assert move.ros_then == pytest.approx(11 * 20)  # weeks 7-17, on five games of form
    assert move.points_change == pytest.approx(11 * (46 - 20) / 26)


def test_a_bye_and_a_missing_projection_read_differently(
    season_2027: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    add_player(season_2027, "resting", "QB", team="DEN")  # Denver isn't on the schedule
    add_player(season_2027, "backup", "QB", team="BUF")
    it_is(monkeypatch, date(2027, 9, 10))
    result = compute_values(season_2027, ONE_QB_TEAM)

    def status(player_id: str, team: str) -> str:
        player = values_service.Player(player_id=player_id, full_name="x", team=team)
        return player_value_out(result, player_id, player).this_week.status

    assert status("resting", "DEN") == "bye"
    assert status("backup", "BUF") == "not_projected"
