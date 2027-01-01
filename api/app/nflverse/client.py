"""The one nflverse client: download a season's CSV file, check its columns, parse its rows.

Files are published as GitHub release assets and refreshed about once a day. Raw rows never
leave this module. A missing column or an unreadable row fails the whole file: half-read
injury data would look like "not on the report", which is worse than yesterday's data.
"""

import csv
import io
import json
import logging
import os
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from email.utils import parsedate_to_datetime
from pathlib import Path
from types import TracebackType
from typing import Self

import httpx2
from pydantic import BaseModel, ValidationError

from app.config import Settings
from app.nflverse.models import InjuryReportRow, PlayerWeekRow, RosterRow

logger = logging.getLogger(__name__)

BASE_URL = "https://github.com/nflverse/nflverse-data/releases/download"
USER_AGENT = "fantasy-magic/0.1"
BACKOFF_BASE_SECONDS = 1.0
CACHE_MAX_AGE_SECONDS = 60 * 60  # so `injuries` then `usage` download the roster file once
RETRYABLE_ERRORS = (httpx2.TimeoutException, httpx2.NetworkError, httpx2.RemoteProtocolError)


class NflverseError(Exception):
    """Base class for every failure getting nflverse data."""


class NflverseUnavailableError(NflverseError):
    """The download kept failing until retries ran out."""


class NflverseFormatError(NflverseError):
    """A file didn't have the columns or values we expect. The message names them."""


@dataclass(frozen=True)
class NflverseFile[M: BaseModel]:
    rows: list[M]
    updated_at: datetime | None  # when nflverse last published the file, if it said


class NflverseClient:
    """Synchronous. Use it as a context manager, or call `close()`."""

    def __init__(
        self,
        *,
        max_attempts: int = 3,
        timeout: float = 60.0,
        cache_dir: Path | None = None,
        transport: httpx2.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._max_attempts = max_attempts
        self._cache_dir = cache_dir
        self._sleep = sleep
        # GitHub answers a release download with a redirect to its file storage.
        self._http = httpx2.Client(
            timeout=timeout,
            transport=transport,
            headers={"User-Agent": USER_AGENT},
            follow_redirects=True,
        )

    @classmethod
    def from_settings(cls, settings: Settings) -> Self:
        return cls(cache_dir=settings.cache_dir)

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        self.close()

    def get_injuries(self, season: int) -> NflverseFile[InjuryReportRow]:
        return self._get(InjuryReportRow, f"injuries/injuries_{season}.csv")

    def get_roster(self, season: int) -> NflverseFile[RosterRow]:
        return self._get(RosterRow, f"rosters/roster_{season}.csv")

    def get_player_weeks(self, season: int) -> NflverseFile[PlayerWeekRow]:
        return self._get(PlayerWeekRow, f"stats_player/stats_player_week_{season}.csv")

    def get_csv_text(self, path: str) -> str:
        """A whole file as text, for model training, which reads far more columns than we
        store. Cached like every other file."""
        cached = self._read_cache(path)
        text, last_modified = cached if cached is not None else self._download(path)
        if cached is None:
            self._write_cache(path, text, last_modified)
        return text

    def _get[M: BaseModel](self, model: type[M], path: str) -> NflverseFile[M]:
        cached = self._read_cache(path)
        text, last_modified = cached if cached is not None else self._download(path)
        rows = _parse(model, text, path)
        if cached is None:  # only a file that parsed is worth keeping
            self._write_cache(path, text, last_modified)
        return NflverseFile(rows=rows, updated_at=_http_date(last_modified))

    def _download(self, path: str) -> tuple[str, str | None]:
        # Messages name `path`, never the final URL: GitHub signs it with a temporary token.
        last_failure = ""
        for attempt in range(1, self._max_attempts + 1):
            try:
                response = self._http.get(f"{BASE_URL}/{path}")
            except RETRYABLE_ERRORS as exc:
                last_failure = type(exc).__name__
            except httpx2.RequestError as exc:
                raise NflverseError(
                    f"nflverse {path} request failed: {type(exc).__name__}"
                ) from exc
            else:
                status = response.status_code
                if response.is_success:
                    try:
                        text = response.content.decode("utf-8-sig")
                    except UnicodeDecodeError as exc:
                        raise NflverseFormatError(f"nflverse {path} isn't UTF-8 text") from exc
                    return text, response.headers.get("Last-Modified")
                if status != 429 and status < 500:
                    raise NflverseError(f"nflverse {path} returned HTTP {status}")
                last_failure = f"HTTP {status}"
            if attempt < self._max_attempts:
                delay = BACKOFF_BASE_SECONDS * 2.0 ** (attempt - 1)
                logger.warning(
                    "nflverse %s failed (%s) on attempt %d of %d; retrying in %.1fs",
                    path,
                    last_failure,
                    attempt,
                    self._max_attempts,
                    delay,
                )
                self._sleep(delay)
        raise NflverseUnavailableError(
            f"nflverse {path} still failing after {self._max_attempts} attempts "
            f"(last: {last_failure})"
        )

    def _cache_path(self, path: str) -> Path | None:
        if self._cache_dir is None:
            return None
        return self._cache_dir / f"nflverse_{Path(path).stem}.json"

    def _read_cache(self, path: str) -> tuple[str, str | None] | None:
        cache_path = self._cache_path(path)
        if cache_path is None:
            return None
        try:
            if time.time() - cache_path.stat().st_mtime >= CACHE_MAX_AGE_SECONDS:
                return None
            data = json.loads(cache_path.read_bytes())
            return data["text"], data["last_modified"]
        except FileNotFoundError:
            return None
        except (OSError, ValueError, KeyError, TypeError) as exc:
            logger.warning("Ignoring unreadable nflverse cache %s: %s", cache_path, exc)
            return None

    def _write_cache(self, path: str, text: str, last_modified: str | None) -> None:
        cache_path = self._cache_path(path)
        if cache_path is None:
            return
        temp_path = cache_path.with_name(f"{cache_path.name}.tmp")
        try:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            temp_path.write_text(
                json.dumps({"last_modified": last_modified, "text": text}), encoding="utf-8"
            )
            os.replace(temp_path, cache_path)  # atomic: a crash can't leave half a file
        except OSError as exc:
            logger.warning("Could not write nflverse cache %s: %s", cache_path, exc)


def _parse[M: BaseModel](model: type[M], text: str, path: str) -> list[M]:
    reader = csv.DictReader(io.StringIO(text, newline=""))
    missing = sorted(model.model_fields.keys() - set(reader.fieldnames or ()))
    if missing:
        raise NflverseFormatError(f"nflverse {path} is missing column(s): {', '.join(missing)}")
    rows: list[M] = []
    for raw in reader:
        try:
            rows.append(model.model_validate(raw))
        except ValidationError as exc:
            problems = "; ".join(
                f"{'.'.join(map(str, error['loc']))}: {error['msg']}" for error in exc.errors()
            )
            raise NflverseFormatError(
                f"nflverse {path} line {reader.line_num} is unreadable: {problems}"
            ) from exc
    if not rows:
        raise NflverseFormatError(f"nflverse {path} has no rows")
    return rows


def _http_date(value: str | None) -> datetime | None:
    if value is None:
        return None
    try:
        return parsedate_to_datetime(value)
    except ValueError:
        return None
