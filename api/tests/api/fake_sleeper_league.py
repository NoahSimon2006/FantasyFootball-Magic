"""A fake Sleeper for the league endpoints: routes by URL path, behind a real
`CachedSleeperReader` and `SleeperClient`, so tests also run the real parsing and caching.

Own builders (not `tests/seed.py`): these produce Sleeper's JSON, not database rows.
"""

from collections.abc import Callable, Mapping
from typing import Any

import httpx2

from app.sleeper.cached import CachedSleeperReader
from app.sleeper.client import SleeperClient
from tests.sleeper.helpers import FakeTime, json_response, load_fixture

TEST_USER_ID = "100000000000000001"
TEST_USERNAME = "test_user"
SEASON = 2026


def user_path(name: str) -> str:
    return f"/v1/user/{name}"


def user_leagues_path(user_id: str, season: int) -> str:
    return f"/v1/user/{user_id}/leagues/nfl/{season}"


class FakeSleeperLeague:
    """MockTransport handler answering each URL path in `routes`.

    A route is a JSON payload, an `httpx2.Response`, or an exception to raise. A path that
    isn't routed fails the test, so an unexpected request can't pass silently. `requested`
    records every path asked for, in order.
    """

    def __init__(self, routes: Mapping[str, Any] | None = None) -> None:
        self.routes: dict[str, Any] = dict(routes or {})
        self.requested: list[str] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        path = request.url.path
        self.requested.append(path)
        if path not in self.routes:
            raise AssertionError(f"unexpected Sleeper request: {request.url}")
        answer = self.routes[path]
        if isinstance(answer, Exception):
            raise answer
        return answer if isinstance(answer, httpx2.Response) else json_response(answer)


def user_with_leagues(
    leagues: list[dict[str, Any]] | None = None, *, season: int = SEASON
) -> FakeSleeperLeague:
    """A Sleeper that knows `test_user`, today's NFL state and `leagues` (default: the mixed
    fixture with a redraft, superflex, keeper, dynasty, type 3, IDP and best-ball league)."""
    payload = load_fixture("user_leagues_mixed.json") if leagues is None else leagues
    return FakeSleeperLeague(
        {
            "/v1/state/nfl": load_fixture("nfl_state.json"),
            user_path(TEST_USERNAME): load_fixture("user.json"),
            user_leagues_path(TEST_USER_ID, season): payload,
        }
    )


def make_reader(
    fake: FakeSleeperLeague,
    *,
    clock: Callable[[], float] | None = None,
    max_entries: int = 512,
) -> tuple[CachedSleeperReader, SleeperClient]:
    """A cached reader over a real client wired to `fake`. Rate limiting and retry backoff run
    on fake time, so no test waits. Pass `clock` to control cache expiry."""
    fake_time = FakeTime()
    client = SleeperClient(
        max_attempts=2,
        transport=httpx2.MockTransport(fake),
        sleep=fake_time.sleep,
        clock=fake_time.clock,
    )
    reader = CachedSleeperReader(client, clock=clock or fake_time.clock, max_entries=max_entries)
    return reader, client
