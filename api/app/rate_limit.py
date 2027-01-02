"""Stops one client, or a crowd of them, from flooding the trade-evaluation endpoints.

Two limits per minute. The per-client one stops a single bot. The total one is the backstop:
Next.js passes on whatever `X-Forwarded-For` a visitor sends, so unless the host in front of it
replaces that header, a bot can claim a new address on every request.

Counts live in this process's memory and restart each minute. That is enough for one API
process; several would each allow the full limit, and would need a shared store instead.
"""

import math
import time
from collections import Counter
from collections.abc import Callable
from ipaddress import IPv6Address, ip_address

from fastapi import Request

from app.config import get_settings
from app.errors import ApiError

WINDOW_SECONDS = 60.0


class WindowLimiter:
    """Counts requests in fixed one-minute windows, per client and in total."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self.reset()

    def reset(self) -> None:
        self._started = self._clock()
        self._total = 0
        self._by_client: Counter[str] = Counter()

    def wait_for(self, client: str, *, per_client: int, total: int) -> int | None:
        """Count one request and return None, or return the seconds until it would be allowed.

        A refused request isn't counted, so a blocked bot can't use up everyone else's total,
        and the client table never holds more than `total` entries.
        """
        elapsed = self._clock() - self._started
        if elapsed >= WINDOW_SECONDS:
            self.reset()
            elapsed = 0.0
        # Reading a missing key from a Counter gives 0 and doesn't store it.
        if self._by_client[client] >= per_client or self._total >= total:
            return math.ceil(WINDOW_SECONDS - elapsed)
        self._by_client[client] += 1
        self._total += 1
        return None


evaluations = WindowLimiter()


def client_key(host: str | None) -> str:
    """Who to count a request against. An IPv6 home gets a whole /64 block of addresses, so
    the block is one client; otherwise one machine could use billions of them."""
    try:
        address = ip_address(host or "")
    except ValueError:
        return host or "unknown"
    if isinstance(address, IPv6Address):
        return f"{int(address) >> 64:x}::/64"
    return str(address)


async def limit_evaluations(request: Request) -> None:
    """Dependency for routes that evaluate a trade: 429 RATE_LIMITED when over a limit.

    `async` so it runs on the event loop, where calls can't overlap and the counts need no lock.
    """
    settings = get_settings()
    wait = evaluations.wait_for(
        client_key(request.client.host if request.client else None),
        per_client=settings.evaluations_per_minute_per_client,
        total=settings.evaluations_per_minute_total,
    )
    if wait is not None:
        raise ApiError(
            429,
            "RATE_LIMITED",
            f"Too many trade evaluations. Try again in {wait} seconds.",
            headers={"Retry-After": str(wait)},
        )
