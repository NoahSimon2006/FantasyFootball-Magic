"""Usernames never reach uvicorn's access log."""

import io
import logging
import logging.config
from collections.abc import Iterator
from urllib.parse import quote

import pytest
from uvicorn.config import LOGGING_CONFIG
from uvicorn.protocols.utils import get_path_with_query_string

from app.logging_config import install_access_log_redaction

USERS = "/api/v1/sleeper/users"


@pytest.fixture
def access_logger() -> Iterator[logging.Logger]:
    """uvicorn.access with no filters, as before our app is imported. dictConfig touches the
    three uvicorn loggers, so all of them are put back afterwards."""
    loggers = [logging.getLogger(n) for n in ("uvicorn", "uvicorn.error", "uvicorn.access")]
    saved = [(lg, lg.filters[:], lg.handlers[:], lg.level, lg.propagate) for lg in loggers]
    logger = loggers[-1]
    logger.filters[:] = []
    yield logger
    for lg, filters, handlers, level, propagate in saved:
        lg.filters[:], lg.handlers[:] = filters, handlers
        lg.setLevel(level)
        lg.propagate = propagate


def configure_uvicorn(logger: logging.Logger) -> io.StringIO:
    """Configure logging as uvicorn does, but write the access log to a buffer."""
    logging.config.dictConfig(LOGGING_CONFIG)
    buffer = io.StringIO()
    handler = logger.handlers[0]
    assert isinstance(handler, logging.StreamHandler)
    handler.setStream(buffer)
    return buffer


def log_request(logger: logging.Logger, path: str, query: bytes = b"") -> None:
    """Log one request with the format, args and path uvicorn uses. `path` is the decoded path;
    an already encoded one goes through unchanged."""
    raw_path = quote(path, safe="/%").encode()
    full_path = get_path_with_query_string(
        {"type": "http", "raw_path": raw_path, "query_string": query}  # type: ignore[typeddict-item]
    )
    logger.info('%s - "%s %s HTTP/%s" %d', "127.0.0.1:5000", "GET", full_path, "1.1", 200)


@pytest.mark.parametrize(
    ("path", "query", "logged"),
    [
        (f"{USERS}/secretname/leagues", b"", f"{USERS}/<redacted>/leagues"),
        (f"{USERS}/secretname/leagues", b"season=2026", f"{USERS}/<redacted>/leagues?season=2026"),
        (f"{USERS}/secretname/leagues/", b"", f"{USERS}/<redacted>/leagues/"),
        (f"{USERS}/secretname", b"", f"{USERS}/<redacted>"),
        (f"{USERS}/secret name!/leagues", b"", f"{USERS}/<redacted>/leagues"),
        (f"{USERS}/sécretname/leagues", b"", f"{USERS}/<redacted>/leagues"),
        (f"{USERS}/a?secretname/leagues", b"", f"{USERS}/<redacted>/leagues"),
        # %2F arrives decoded, so the username spans two path segments
        (f"{USERS}/a/secretname/leagues", b"", f"{USERS}/<redacted>/leagues"),
        (f"{USERS}/a/leagues/secretname", b"", f"{USERS}/<redacted>"),
        (f"{USERS}//secretname/leagues", b"", f"{USERS}/<redacted>/leagues"),
        # routes match the decoded path, so these reach the endpoint as well
        ("/api/v1/sleep%65r/users/secretname/leagues", b"", f"{USERS}/<redacted>/leagues"),
        ("/api/v1/sleeper%2Fusers/secretname", b"", f"{USERS}/<redacted>"),
        ("/%0Afake/sleeper/users/secretname", b"", "/%0Afake/sleeper/users/<redacted>"),
        (
            "/API/v1/Sleeper//Users/secretname/leagues",
            b"",
            "/API/v1/Sleeper//Users/<redacted>/leagues",
        ),
    ],
)
def test_the_username_is_redacted_in_the_access_log(
    access_logger: logging.Logger, path: str, query: bytes, logged: str
) -> None:
    buffer = configure_uvicorn(access_logger)
    install_access_log_redaction()

    log_request(access_logger, path, query)

    assert f'"GET {logged} HTTP/1.1" 200 OK' in buffer.getvalue()
    assert "secretname" not in buffer.getvalue()


@pytest.mark.parametrize(
    "path",
    ["/api/v1/health", "/api/v1/sleeper/leagues/123/analysis", "/api/v1/players"],
)
def test_other_paths_are_logged_unchanged(access_logger: logging.Logger, path: str) -> None:
    buffer = configure_uvicorn(access_logger)
    install_access_log_redaction()

    log_request(access_logger, path, b"q=chase")

    assert f'"GET {path}?q=chase HTTP/1.1" 200 OK' in buffer.getvalue()


def test_redaction_survives_uvicorn_configuring_logging_after_the_app_is_imported(
    access_logger: logging.Logger,
) -> None:
    install_access_log_redaction()
    buffer = configure_uvicorn(access_logger)

    log_request(access_logger, f"{USERS}/secretname/leagues")

    assert f"{USERS}/<redacted>/leagues" in buffer.getvalue()


def test_installing_twice_adds_one_filter(access_logger: logging.Logger) -> None:
    install_access_log_redaction()
    install_access_log_redaction()

    assert len(access_logger.filters) == 1


def test_importing_the_app_installs_the_redaction() -> None:
    import app.main  # noqa: F401
    from app.logging_config import RedactUsernames

    filters = logging.getLogger("uvicorn.access").filters
    assert any(isinstance(f, RedactUsernames) for f in filters)
