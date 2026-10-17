"""A fake Sleeper for the league endpoints: routes by URL path, behind a real
`CachedSleeperReader` and `SleeperClient`, so tests also run the real parsing and caching.

Own builders (not `tests/seed.py`): these produce Sleeper's JSON, not database rows. The
`seed_analysis_projections` helper at the bottom is the one exception: it puts the matching
players and projections into the test database.
"""

from collections.abc import Callable, Mapping
from datetime import date
from typing import Any

import httpx2
from sqlalchemy.orm import Session

from app.sleeper.cached import CachedSleeperReader
from app.sleeper.client import SleeperClient
from tests.seed import add_players, add_snapshot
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


# --- a small league whose analysis can be worked out on paper -------------------------------
#
# Three teams, a QB/RB/WR/TE lineup (one of each, no flex), projections of a flat number of
# points in each of weeks 6 and 7. Starting lineups, then, are simply each team's best player at
# every position:
#
#   team 1: q1 20, r1 18, w1  8, t1 6 = 52   (r2 15 sits on its bench)
#   team 2: q2 20, r3 10, w2 14, t2 6 = 50   (w3 12 sits on its bench)
#   team 3: q3 14, r4  9, w4  9, t3 6 = 38

ANALYSIS_LEAGUE_ID = "900000000000000101"
ANALYSIS_POSITIONS = ["QB", "RB", "WR", "TE", "BN", "BN"]
ANALYSIS_PLAYERS: dict[str, tuple[str, float]] = {  # player id -> (position, weekly points)
    "q1": ("QB", 20.0), "q2": ("QB", 20.0), "q3": ("QB", 14.0),
    "r1": ("RB", 18.0), "r2": ("RB", 15.0), "r3": ("RB", 10.0), "r4": ("RB", 9.0),
    "w1": ("WR", 8.0), "w2": ("WR", 14.0), "w3": ("WR", 12.0), "w4": ("WR", 9.0),
    "t1": ("TE", 6.0), "t2": ("TE", 6.0), "t3": ("TE", 6.0),
}  # fmt: skip
ANALYSIS_ROSTERS: dict[int, list[str]] = {
    1: ["q1", "r1", "r2", "w1", "t1"],
    2: ["q2", "r3", "w2", "w3", "t2"],
    3: ["q3", "r4", "w4", "t3"],
}
ANALYSIS_DAY = date(2026, 10, 15)


def seed_analysis_projections(
    session: Session,
    players: Mapping[str, tuple[str, float]] = ANALYSIS_PLAYERS,
    weeks: tuple[int, ...] = (6, 7),
) -> None:
    """Players and one projection snapshot (`ANALYSIS_DAY`) where each scores a flat number of
    points in every one of `weeks`."""
    add_players(session, {pid: position for pid, (position, _) in players.items()})
    add_snapshot(session, ANALYSIS_DAY, {pid: pts for pid, (_, pts) in players.items()}, weeks)


def owner_id(roster_id: int) -> str:
    return f"1000000000000000{roster_id:02d}"


def league_json(
    league_id: str = ANALYSIS_LEAGUE_ID,
    *,
    league_type: int = 0,
    status: str = "in_season",
    season: int = SEASON,
    total_rosters: int = 3,
    roster_positions: list[str] | None = None,
    scoring_settings: Mapping[str, Any] | None = None,
    best_ball: int = 0,
) -> dict[str, Any]:
    return {
        "league_id": league_id,
        "name": "Test League Analysis",
        "season": str(season),
        "status": status,
        "total_rosters": total_rosters,
        "settings": {"type": league_type, "best_ball": best_ball},
        "scoring_settings": dict(scoring_settings or {"rec": 1.0, "pass_td": 4.0}),
        "roster_positions": roster_positions or ANALYSIS_POSITIONS,
    }


def roster_json(
    roster_id: int,
    players: list[str],
    *,
    owner: str | None = "",
    reserve: list[str] | None = None,
    settings: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """A Sleeper roster. `owner=""` (the default) gives it the test owner for its id, `None`
    makes it an orphan."""
    return {
        "roster_id": roster_id,
        "owner_id": owner_id(roster_id) if owner == "" else owner,
        "players": players,
        "reserve": reserve,
        "settings": dict(settings or {}),
    }


def users_json(*roster_ids: int) -> list[dict[str, Any]]:
    return [
        {
            "user_id": owner_id(rid),
            "display_name": f"Test User {rid}",
            "metadata": {"team_name": f"Test Team {rid}"},
        }
        for rid in roster_ids
    ]


def league_sleeper(
    league: Any = None,
    rosters: list[dict[str, Any]] | None = None,
    users: list[dict[str, Any]] | None = None,
    *,
    league_id: str = ANALYSIS_LEAGUE_ID,
) -> FakeSleeperLeague:
    """A Sleeper that answers the three requests an analysis makes. `league=None` is Sleeper's
    "no such league" (pass `league_json(...)` for a real one)."""
    base = f"/v1/league/{league_id}"
    if rosters is None:
        rosters = [
            roster_json(rid, ids, owner=owner_id(rid) if rid < 3 else None)
            for rid, ids in ANALYSIS_ROSTERS.items()
        ]
    return FakeSleeperLeague(
        {
            base: league,
            f"{base}/rosters": rosters,
            f"{base}/users": users_json(1, 2) if users is None else users,
        }
    )


def three_team_sleeper(**league_options: Any) -> FakeSleeperLeague:
    """The three-team league above: teams 1 and 2 have owners, team 3 is an orphan."""
    return league_sleeper(league_json(**league_options))
