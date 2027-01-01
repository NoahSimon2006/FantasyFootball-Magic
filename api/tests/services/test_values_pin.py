"""VALUES_SNAPSHOT_DATE: value from one fixed day even when newer snapshots exist."""

from datetime import date
from types import MappingProxyType

import pytest
from sqlalchemy.orm import Session

from app.config import Settings
from app.services.trending import value_moves
from app.services.values import ValuesUnavailableError, compute_values, latest_snapshot_date
from app.valuation.formats import LeagueFormat
from tests.seed import add_players, add_snapshot

ONE_QB_TEAM = LeagueFormat(teams=1, slots=MappingProxyType({"QB": 1}))
OLDER, PINNED, NEWER = date(2026, 12, 1), date(2026, 12, 20), date(2027, 1, 5)


def pin(monkeypatch: pytest.MonkeyPatch, day: str) -> None:
    settings = Settings(_env_file=None, values_snapshot_date=day)
    monkeypatch.setattr("app.services.values.get_settings", lambda: settings)


@pytest.fixture
def snapshots(db_session: Session) -> Session:
    add_players(db_session, {"q1": "QB", "q2": "QB"})
    for day, points in ((OLDER, 15.0), (PINNED, 20.0), (NEWER, 30.0)):
        add_snapshot(db_session, day, {"q1": points, "q2": 10.0}, weeks=(17,))
    return db_session


def test_blank_setting_means_the_newest_snapshot(
    snapshots: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    pin(monkeypatch, "")

    assert latest_snapshot_date(snapshots) == NEWER


def test_pinned_date_wins_over_a_newer_snapshot(
    snapshots: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    pin(monkeypatch, "2026-12-20")

    result = compute_values(snapshots, ONE_QB_TEAM)

    assert (result.snapshot_date, result.values["q1"].value) == (PINNED, 10.0)


def test_trending_compares_the_pinned_snapshot_with_an_older_one(
    snapshots: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    pin(monkeypatch, "2026-12-20")

    moves = value_moves(snapshots, ONE_QB_TEAM, days=7)

    assert moves is not None
    assert (moves.now.snapshot_date, moves.compared_to) == (PINNED, OLDER)


def test_pinned_date_without_projections_is_an_error_not_a_fallback(
    snapshots: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    pin(monkeypatch, "2026-12-21")

    with pytest.raises(ValuesUnavailableError, match="2026-12-21"):
        compute_values(snapshots, ONE_QB_TEAM)
