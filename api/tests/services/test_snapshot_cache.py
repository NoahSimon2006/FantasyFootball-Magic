"""The snapshot cache: what it keeps, for how long, and that values stay right with it on."""

from datetime import date

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.services import values as values_service
from app.services.leagues import analyze_league
from app.services.snapshot_cache import SnapshotCache
from app.services.values import compute_values, league_format
from tests.api.fake_sleeper_league import (
    ANALYSIS_LEAGUE_ID,
    make_reader,
    seed_analysis_projections,
    three_team_sleeper,
)
from tests.seed import add_players, add_snapshot

DAY = date(2026, 10, 15)
NEXT_DAY = date(2026, 10, 16)


class Clock:
    now = 100.0

    def __call__(self) -> float:
        return self.now


class Loader:
    """Counts how often it is asked to load."""

    def __init__(self) -> None:
        self.calls = 0

    def __call__(self) -> str:
        self.calls += 1
        return f"load {self.calls}"


def test_a_snapshot_is_loaded_once_until_it_expires() -> None:
    clock, load = Clock(), Loader()
    cache: SnapshotCache[str] = SnapshotCache(ttl=60, clock=clock)
    assert [cache.get(DAY, load), cache.get(DAY, load)] == ["load 1", "load 1"]
    clock.now += 60
    assert cache.get(DAY, load) == "load 2"


def test_each_day_has_its_own_entry_and_the_oldest_is_dropped_first() -> None:
    load = Loader()
    cache: SnapshotCache[str] = SnapshotCache(max_entries=1, clock=Clock())
    cache.get(DAY, load)
    cache.get(NEXT_DAY, load)
    assert cache.get(NEXT_DAY, load) == "load 2"
    assert cache.get(DAY, load) == "load 3"


def test_a_failed_load_is_not_remembered() -> None:
    cache: SnapshotCache[str] = SnapshotCache(clock=Clock())

    def fail() -> str:
        raise RuntimeError("database down")

    with pytest.raises(RuntimeError):
        cache.get(DAY, fail)
    assert cache.get(DAY, Loader()) == "load 1"


def test_a_ttl_of_zero_turns_the_cache_off() -> None:
    cache: SnapshotCache[str] = SnapshotCache(ttl=0, clock=Clock())
    load = Loader()
    cache.get(DAY, load)
    assert cache.get(DAY, load) == "load 2"


def test_values_reuse_the_snapshot_but_see_a_new_day_at_once(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(values_service, "_snapshots", SnapshotCache(ttl=60, clock=Clock()))
    add_players(db_session, {"q1": "QB"})
    add_snapshot(db_session, DAY, {"q1": 20.0}, (6,))
    db_session.commit()
    fmt = league_format(teams=2, ppr=1.0, superflex=False)
    first = compute_values(db_session, fmt)

    selects: list[str] = []

    def record(*args: object) -> None:
        if str(args[2]).startswith("SELECT"):
            selects.append(str(args[2]))

    connection = db_session.connection()
    event.listen(connection, "before_cursor_execute", record)
    try:
        second = compute_values(db_session, fmt)
    finally:
        event.remove(connection, "before_cursor_execute", record)

    assert second.values == first.values
    assert len(selects) == 1  # only "which day is newest?"
    # The shared player row belongs to no request's session, so none can expire it.
    assert second.players["q1"] not in db_session
    assert second.players["q1"].full_name == "Player q1"

    add_snapshot(db_session, NEXT_DAY, {"q1": 30.0}, (6,))
    assert compute_values(db_session, fmt).values["q1"].ros_points == 30.0


def test_no_database_connection_is_held_while_waiting_on_sleeper(db_session: Session) -> None:
    seed_analysis_projections(db_session)
    fake = three_team_sleeper()
    reader, _ = make_reader(fake)
    held: list[bool] = []
    # Every Sleeper request goes through the fake; note the session's state at each one.
    answer = reader._client._get_json

    def watched(*args: object, **kwargs: object) -> object:
        held.append(db_session.in_transaction())
        return answer(*args, **kwargs)  # type: ignore[arg-type]

    db_session.commit()
    reader._client._get_json = watched  # type: ignore[method-assign]
    analyze_league(db_session, reader, ANALYSIS_LEAGUE_ID)

    assert held == [False, False, False]  # league, rosters, users
