"""CachedSleeperReader: hits cost no Sleeper requests, entries expire, misses are remembered."""

import threading
from collections.abc import Callable

import httpx2
import pytest

from app.sleeper.client import SleeperUnavailableError
from tests.api.fake_sleeper_league import (
    TEST_USER_ID,
    TEST_USERNAME,
    FakeSleeperLeague,
    make_reader,
    user_path,
    user_with_leagues,
)
from tests.sleeper.helpers import json_response, load_fixture

LEAGUE_ID = "900000000000000001"
LEAGUE_PATH = f"/v1/league/{LEAGUE_ID}"


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def league_fake() -> FakeSleeperLeague:
    return FakeSleeperLeague(
        {
            "/v1/state/nfl": load_fixture("nfl_state.json"),
            LEAGUE_PATH: load_fixture("league.json"),
            f"{LEAGUE_PATH}/users": load_fixture("league_users.json"),
            f"{LEAGUE_PATH}/rosters": load_fixture("league_rosters.json"),
        }
    )


def many_leagues(count: int) -> FakeSleeperLeague:
    return FakeSleeperLeague(
        {f"/v1/league/{9_000_000_000 + n}": load_fixture("league.json") for n in range(count)}
    )


def test_a_repeated_call_is_served_from_cache_with_no_new_request() -> None:
    reader, client = make_reader(league_fake())

    first = reader.get_league(LEAGUE_ID)
    after_first = client.requests_made
    second = reader.get_league(LEAGUE_ID)

    assert second == first
    assert (after_first, client.requests_made) == (1, 1)


def test_every_wrapped_call_is_cached() -> None:
    reader, client = make_reader(user_with_leagues())
    calls: list[Callable[[], object]] = [
        reader.get_nfl_state,
        lambda: reader.get_user(TEST_USERNAME),
        lambda: reader.get_user_leagues(TEST_USER_ID, 2026),
    ]
    for call in calls:
        call()
    cold = client.requests_made

    for call in calls:
        call()

    assert (cold, client.requests_made) == (3, 3)


def test_usernames_are_matched_case_insensitively() -> None:
    reader, client = make_reader(user_with_leagues())

    reader.get_user("test_user")
    reader.get_user("TEST_USER")  # same cache key; a second request would hit an unrouted path

    assert client.requests_made == 1


@pytest.mark.parametrize(("what", "ttl"), [("rosters", 120), ("users", 120), ("league", 3600)])
def test_entries_expire_after_their_ttl(what: str, ttl: int) -> None:
    clock = Clock()
    reader, client = make_reader(league_fake(), clock=clock)
    fetch: Callable[[], object] = {
        "rosters": lambda: reader.get_league_rosters(LEAGUE_ID),
        "users": lambda: reader.get_league_users(LEAGUE_ID),
        "league": lambda: reader.get_league(LEAGUE_ID),
    }[what]
    fetch()

    clock.now += ttl - 1
    fetch()
    still_cached = client.requests_made
    clock.now += 1
    fetch()

    assert (still_cached, client.requests_made) == (1, 2)


def test_the_nfl_state_is_cached_for_an_hour() -> None:
    clock = Clock()
    reader, client = make_reader(league_fake(), clock=clock)
    reader.get_nfl_state()

    clock.now += 3599
    reader.get_nfl_state()
    clock.now += 1
    reader.get_nfl_state()

    assert client.requests_made == 2


def test_a_user_lookup_is_cached_for_ten_minutes() -> None:
    clock = Clock()
    reader, client = make_reader(user_with_leagues(), clock=clock)
    reader.get_user(TEST_USERNAME)

    clock.now += 599
    reader.get_user(TEST_USERNAME)
    clock.now += 1
    reader.get_user(TEST_USERNAME)

    assert client.requests_made == 2


def test_an_unknown_league_is_remembered_for_only_one_minute() -> None:
    clock = Clock()
    fake = league_fake()
    fake.routes[LEAGUE_PATH] = load_fixture("league_null.json")
    reader, client = make_reader(fake, clock=clock)
    assert reader.get_league(LEAGUE_ID) is None

    clock.now += 59
    assert reader.get_league(LEAGUE_ID) is None
    remembered = client.requests_made
    clock.now += 1
    reader.get_league(LEAGUE_ID)

    assert (remembered, client.requests_made) == (1, 2)


def test_an_unknown_user_is_remembered_for_only_one_minute() -> None:
    clock = Clock()
    fake = FakeSleeperLeague({user_path("nobody"): None})
    reader, client = make_reader(fake, clock=clock)
    assert reader.get_user("nobody") is None

    clock.now += 59
    reader.get_user("nobody")
    remembered = client.requests_made
    clock.now += 1
    reader.get_user("nobody")

    assert (remembered, client.requests_made) == (1, 2)


def test_a_failure_is_not_cached() -> None:
    fake = league_fake()
    fake.routes[LEAGUE_PATH] = json_response(None, status=503)
    reader, client = make_reader(fake)
    with pytest.raises(SleeperUnavailableError):
        reader.get_league(LEAGUE_ID)
    failed_attempts = client.requests_made

    fake.routes[LEAGUE_PATH] = load_fixture("league.json")
    league = reader.get_league(LEAGUE_ID)

    assert league is not None
    assert client.requests_made == failed_attempts + 1


def test_a_timeout_is_not_cached_either() -> None:
    fake = league_fake()
    fake.routes[LEAGUE_PATH] = httpx2.ReadTimeout("slow")
    reader, _ = make_reader(fake)

    with pytest.raises(SleeperUnavailableError):
        reader.get_league(LEAGUE_ID)

    assert len(reader) == 0


def test_the_oldest_entry_is_evicted_at_the_cap() -> None:
    fake = many_leagues(4)
    reader, client = make_reader(fake, max_entries=3)
    for n in range(4):
        reader.get_league(str(9_000_000_000 + n))
    assert len(reader) == 3

    before = client.requests_made
    reader.get_league(str(9_000_000_003))  # newest: still cached
    assert client.requests_made == before
    reader.get_league(str(9_000_000_000))  # oldest: evicted, fetched again
    assert client.requests_made == before + 1


def test_reading_a_cached_entry_does_not_protect_it_from_eviction() -> None:
    # Eviction is oldest-first by insertion, not least-recently-used: simple and predictable.
    reader, client = make_reader(many_leagues(3), max_entries=2)
    reader.get_league(str(9_000_000_000))
    reader.get_league(str(9_000_000_001))
    reader.get_league(str(9_000_000_000))  # a hit

    reader.get_league(str(9_000_000_002))  # evicts entry 0 despite the hit

    before = client.requests_made
    reader.get_league(str(9_000_000_000))
    assert client.requests_made == before + 1


def test_concurrent_readers_never_exceed_the_cap_or_crash() -> None:
    reader, _ = make_reader(many_leagues(40), max_entries=8)
    errors: list[BaseException] = []

    def work(offset: int) -> None:
        try:
            for step in range(120):
                reader.get_league(str(9_000_000_000 + (offset + step) % 40))
        except Exception as exc:  # surfaced by the assertion below
            errors.append(exc)

    threads = [threading.Thread(target=work, args=(i * 5,)) for i in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert errors == []
    assert len(reader) <= 8
