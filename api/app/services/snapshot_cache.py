"""A small in-memory cache of projection snapshots, for the API process.

Every values, trade, trending and league request starts from the same few thousand
projection rows, which change at most a few times a day. Rebuilding them per request took
about 50 ms of CPU, and because Python runs one thread at a time those costs added up: 50
simultaneous requests waited seconds. Keeping the loaded snapshot makes them share one load.

What is cached is the *input* (one snapshot's rows), never the computed values: `ppr` can be
any number, so caching results per format would have no upper bound.

Which snapshot is newest is always asked of the database, so a new day's snapshot shows up on
the next request. The time limit only matters when an ingest re-runs on the same day and
overwrites that day's rows from another process: they are picked up within `ttl` seconds.

Cached snapshots are shared between requests, so callers must treat them as read-only.
"""

import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date

SNAPSHOT_TTL_SECONDS = 60.0
# Requests use the newest snapshot plus, for trending, the one it is compared with.
MAX_SNAPSHOTS = 8


@dataclass(frozen=True)
class _Entry[T]:
    value: T
    expires_at: float


class SnapshotCache[T]:
    """Snapshot date -> loaded snapshot, kept for `ttl` seconds. A `ttl` of 0 turns it off."""

    def __init__(
        self,
        *,
        ttl: float = SNAPSHOT_TTL_SECONDS,
        max_entries: int = MAX_SNAPSHOTS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.ttl = ttl
        self._max_entries = max_entries
        self._clock = clock
        self._lock = threading.Lock()
        self._entries: dict[date, _Entry[T]] = {}  # insertion order = oldest first

    def get(self, day: date, load: Callable[[], T]) -> T:
        """The snapshot for `day`, calling `load` when it is missing or too old.

        The lock is held while loading, on purpose: when an entry expires under traffic, one
        request reloads it and the rest wait for that result instead of all repeating it. A
        `load` that raises caches nothing.
        """
        if self.ttl <= 0:
            return load()
        with self._lock:
            entry = self._entries.get(day)
            if entry is not None and entry.expires_at > self._clock():
                return entry.value
            value = load()
            self._entries.pop(day, None)
            self._entries[day] = _Entry(value, self._clock() + self.ttl)
            while len(self._entries) > self._max_entries:
                del self._entries[next(iter(self._entries))]
            return value
