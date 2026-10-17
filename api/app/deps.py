"""FastAPI dependencies shared by routers."""

from collections.abc import Iterator
from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.session import get_sessionmaker
from app.sleeper.cached import CachedSleeperReader
from app.sleeper.client import SleeperClient


def get_db() -> Iterator[Session]:
    """One database session per request, closed when the response is done.

    Routes here only read, so there's nothing to commit. Tests replace this dependency
    with their rolled-back test session via `app.dependency_overrides`.
    """
    with get_sessionmaker()() as session:
        yield session


DbSession = Annotated[Session, Depends(get_db)]


@lru_cache
def get_sleeper() -> CachedSleeperReader:
    """The process-wide cached Sleeper reader used by the league endpoints.

    A person is waiting on these calls, so it fails fast (2 attempts, 5 s timeout: about
    6 s worst case instead of a minute) and has its own, smaller rate budget than the
    ingest jobs. Tests replace this dependency with a reader over a mock transport.
    """
    client = SleeperClient(
        max_requests_per_minute=get_settings().sleeper_api_max_requests_per_minute,
        max_attempts=2,
        timeout=5.0,
    )
    return CachedSleeperReader(client)


Sleeper = Annotated[CachedSleeperReader, Depends(get_sleeper)]
