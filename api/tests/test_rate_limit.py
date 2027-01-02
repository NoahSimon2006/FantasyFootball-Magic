"""The limits on trade evaluation: who gets refused, for how long, and who doesn't."""

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.config import Settings
from app.main import app
from app.rate_limit import WindowLimiter, client_key

EVALUATE_PATHS = ("/api/v1/trades/evaluate", "/api/v1/sleeper/leagues/123/trades/evaluate")


class Clock:
    now = 0.0

    def __call__(self) -> float:
        return self.now


def test_one_busy_client_is_refused_and_others_are_not() -> None:
    limiter = WindowLimiter(Clock())

    bot = [limiter.wait_for("bot", per_client=2, total=100) for _ in range(4)]

    assert bot == [None, None, 60, 60]
    assert limiter.wait_for("person", per_client=2, total=100) is None


def test_made_up_addresses_still_hit_the_total() -> None:
    limiter = WindowLimiter(Clock())

    waits = [limiter.wait_for(f"fake-{n}", per_client=2, total=5) for n in range(8)]

    assert waits == [None] * 5 + [60] * 3


def test_refused_requests_dont_use_up_the_total() -> None:
    limiter = WindowLimiter(Clock())
    for _ in range(50):
        limiter.wait_for("bot", per_client=1, total=2)

    assert limiter.wait_for("person", per_client=1, total=2) is None


def test_the_wait_counts_down_and_then_clears() -> None:
    clock = Clock()
    limiter = WindowLimiter(clock)
    limiter.wait_for("a", per_client=1, total=10)

    clock.now = 45.5
    assert limiter.wait_for("a", per_client=1, total=10) == 15
    clock.now = 60.0
    assert limiter.wait_for("a", per_client=1, total=10) is None


@pytest.mark.parametrize(
    ("first", "second", "same"),
    [
        ("2001:db8:1:2::1", "2001:db8:1:2:ffff::9", True),
        ("2001:db8:1:2::1", "2001:db8:1:3::1", False),
        ("203.0.113.1", "203.0.113.2", False),
        (None, "", True),
    ],
)
def test_client_key_groups_an_ipv6_block(first: str | None, second: str, same: bool) -> None:
    assert (client_key(first) == client_key(second)) is same


def test_both_evaluate_routes_share_the_limit_and_say_when_to_retry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = TestClient(app)
    settings = Settings(_env_file=None, evaluations_per_minute_per_client=2)
    monkeypatch.setattr("app.rate_limit.get_settings", lambda: settings)
    # A body that fails validation still counts. (Broken JSON is refused before the limiter
    # runs, but that costs no valuation or database work.)
    assert [client.post(path, json={}).status_code for path in EVALUATE_PATHS] == [422, 422]

    for path in EVALUATE_PATHS:
        response = client.post(path, json={})
        assert response.status_code == 429
        assert response.json()["error"]["code"] == "RATE_LIMITED"
        assert 1 <= int(response.headers["Retry-After"]) <= 60

    assert client.get("/api/v1/health").status_code == 200  # reading pages is never limited


def test_secrets_are_hidden_when_settings_are_printed() -> None:
    settings = Settings(
        _env_file=None,
        anthropic_api_key=SecretStr("made-up-key"),
        database_url="postgresql+psycopg://u:made-up-password@db/x",
    )

    assert "made-up" not in repr(settings) + str(settings)
