"""A small in-memory TTL cache in front of `SleeperClient`, for the API process only.

The league analyzer calls Sleeper while a person waits, and the same league gets opened,
refreshed and switched between several times a minute. Caching the handful of calls it makes
keeps a warm page at zero Sleeper requests and keeps us far below Sleeper's rate limit. The
ingest jobs talk to `SleeperClient` directly and never cache: a crawl wants fresh data.

Cached values are shared between requests, so callers must treat them as read-only.
"""

import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import cast

from app.sleeper.client import SleeperClient
from app.sleeper.models import (
    NflState,
    SleeperLeague,
    SleeperLeagueUser,
    SleeperRoster,
    SleeperUser,
)

HOUR = 60 * 60.0
NFL_STATE_TTL = HOUR  # the week flips once a week
USER_TTL = 10 * 60.0  # leagues rarely appear mid-session
LEAGUE_TTL = HOUR  # settings are fixed in-season
ROSTER_TTL = 2 * 60.0  # waivers and trades move players; two minutes keeps "refresh" honest
NOT_FOUND_TTL = 60.0  # a typo'd username or league id must not hammer Sleeper
MAX_ENTRIES = 512


@dataclass(frozen=True)
class _Entry:
    value: object
    expires_at: float


class CachedSleeperReader:
    """The read calls the league analyzer needs, cached with per-call TTLs.

    `None` results (Sleeper's way of saying "no such user/league") are cached for a minute
    instead of the call's normal TTL. Failures are never cached, so a Sleeper outage
    clears itself as soon as Sleeper recovers. Two threads that miss the same key at once
    both fetch; the cost is one duplicate request, which is cheaper than holding a lock
    across a network call.
    """

    def __init__(
        self,
        client: SleeperClient,
        *,
        clock: Callable[[], float] = time.monotonic,
        max_entries: int = MAX_ENTRIES,
    ) -> None:
        if max_entries < 1:
            raise ValueError(f"max_entries must be at least 1, got {max_entries}")
        self._client = client
        self._clock = clock
        self._max_entries = max_entries
        self._lock = threading.Lock()
        # A dict keeps insertion order, so the first key is always the oldest entry.
        self._entries: dict[tuple[str, ...], _Entry] = {}

    def __len__(self) -> int:
        with self._lock:
            return len(self._entries)

    def get_nfl_state(self) -> NflState:
        return self._cached(("state",), NFL_STATE_TTL, self._client.get_nfl_state)

    def get_user(self, username_or_id: str) -> SleeperUser | None:
        # Sleeper usernames are case-insensitive, so "Foo" and "foo" share an entry.
        key = ("user", username_or_id.lower())
        return self._cached(key, USER_TTL, lambda: self._client.get_user(username_or_id))

    def get_user_leagues(self, user_id: str, season: int) -> list[SleeperLeague]:
        key = ("user_leagues", user_id, str(season))
        return self._cached(key, USER_TTL, lambda: self._client.get_user_leagues(user_id, season))

    def get_league(self, league_id: str) -> SleeperLeague | None:
        return self._cached(
            ("league", league_id), LEAGUE_TTL, lambda: self._client.get_league(league_id)
        )

    def get_league_users(self, league_id: str) -> list[SleeperLeagueUser]:
        return self._cached(
            ("league_users", league_id),
            ROSTER_TTL,
            lambda: self._client.get_league_users(league_id),
        )

    def get_league_rosters(self, league_id: str) -> list[SleeperRoster]:
        return self._cached(
            ("league_rosters", league_id),
            ROSTER_TTL,
            lambda: self._client.get_league_rosters(league_id),
        )

    def _cached[T](self, key: tuple[str, ...], ttl: float, load: Callable[[], T]) -> T:
        now = self._clock()
        with self._lock:
            entry = self._entries.get(key)
            if entry is not None:
                if entry.expires_at > now:
                    return cast(T, entry.value)
                del self._entries[key]
        value = load()  # outside the lock: a slow Sleeper call must not block other keys
        expires_at = self._clock() + (NOT_FOUND_TTL if value is None else ttl)
        with self._lock:
            self._entries.pop(key, None)  # re-insert at the end, so eviction stays oldest-first
            self._entries[key] = _Entry(value, expires_at)
            while len(self._entries) > self._max_entries:
                del self._entries[next(iter(self._entries))]
        return value
