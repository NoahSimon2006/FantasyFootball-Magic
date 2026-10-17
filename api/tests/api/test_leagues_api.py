"""GET /api/v1/sleeper/users/{username}/leagues against a fake Sleeper (no live calls)."""

from collections.abc import Callable, Iterator

import httpx2
import pytest
from fastapi.testclient import TestClient

from app.deps import get_sleeper
from app.main import app
from tests.api.fake_sleeper_league import (
    TEST_USERNAME,
    FakeSleeperLeague,
    make_reader,
    user_path,
    user_with_leagues,
)
from tests.sleeper.helpers import json_response

URL = f"/api/v1/sleeper/users/{TEST_USERNAME}/leagues"

Serve = Callable[[FakeSleeperLeague], TestClient]


@pytest.fixture
def serve() -> Iterator[Serve]:
    """Mount a fake Sleeper behind the endpoint; overrides are cleared after the test.

    The endpoint never touches the database, so unlike the other API tests there is no
    `get_db` override and no Postgres needed.
    """

    def mount(fake: FakeSleeperLeague) -> TestClient:
        reader, _ = make_reader(fake)
        app.dependency_overrides[get_sleeper] = lambda: reader
        return TestClient(app)

    yield mount
    app.dependency_overrides.clear()


def test_lists_the_users_leagues_supported_first(serve: Serve) -> None:
    response = serve(user_with_leagues()).get(URL)

    body = response.json()
    assert response.status_code == 200
    assert (body["user_id"], body["season"]) == ("100000000000000001", 2026)
    assert [(item["kind"], item["supported"]) for item in body["leagues"]] == [
        ("redraft", True),
        ("redraft", True),
        ("redraft", True),
        ("keeper", True),
        ("redraft", True),
        ("dynasty", False),
        ("unknown", False),
    ]


def test_a_league_summary_has_every_field_the_web_expects(serve: Serve) -> None:
    body = serve(user_with_leagues()).get(URL).json()

    assert body["leagues"][0] == {
        "league_id": "900000000000000003",
        "name": "Test League Alpha Superflex",
        "season": 2026,
        "status": "in_season",
        "league_format": {"teams": 10, "ppr": 0.5, "superflex": True},
        "kind": "redraft",
        "supported": True,
        "unsupported_reason": None,
    }


def test_a_username_with_other_characters_is_a_validation_error(serve: Serve) -> None:
    fake = user_with_leagues()

    response = serve(fake).get("/api/v1/sleeper/users/bad-name!/leagues")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert fake.requested == []  # never reached Sleeper


def test_a_username_over_40_characters_is_a_validation_error(serve: Serve) -> None:
    response = serve(user_with_leagues()).get(f"/api/v1/sleeper/users/{'a' * 41}/leagues")

    assert response.status_code == 422


def test_a_season_outside_the_allowed_range_is_a_validation_error(serve: Serve) -> None:
    response = serve(user_with_leagues()).get(URL, params={"season": 1999})

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_an_unknown_user_is_a_404_in_the_standard_shape(serve: Serve) -> None:
    fake = user_with_leagues()
    fake.routes[user_path("nobody")] = None

    response = serve(fake).get("/api/v1/sleeper/users/nobody/leagues")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "SLEEPER_USER_NOT_FOUND"


def test_a_user_with_no_leagues_gets_an_empty_list(serve: Serve) -> None:
    response = serve(user_with_leagues([])).get(URL)

    assert response.status_code == 200
    assert response.json()["leagues"] == []


def test_sleeper_being_down_is_a_502(serve: Serve) -> None:
    fake = user_with_leagues()
    fake.routes[user_path(TEST_USERNAME)] = json_response(None, status=503)

    response = serve(fake).get(URL)

    assert response.status_code == 502
    assert response.json()["error"]["code"] == "SLEEPER_UNAVAILABLE"


def test_a_sleeper_timeout_is_a_502(serve: Serve) -> None:
    fake = user_with_leagues()
    fake.routes[user_path(TEST_USERNAME)] = httpx2.ReadTimeout("slow")

    assert serve(fake).get(URL).status_code == 502


def test_a_response_in_an_unexpected_shape_is_a_502(serve: Serve) -> None:
    fake = user_with_leagues()
    fake.routes["/v1/state/nfl"] = {"unexpected": True}

    assert serve(fake).get(URL).status_code == 502


def test_the_502_message_does_not_contain_the_username(serve: Serve) -> None:
    fake = user_with_leagues()
    fake.routes[user_path(TEST_USERNAME)] = json_response(None, status=503)

    message = serve(fake).get(URL).json()["error"]["message"]

    assert TEST_USERNAME not in message


def test_season_defaults_to_the_nfl_states_season(serve: Serve) -> None:
    body = serve(user_with_leagues(season=2026)).get(URL).json()

    assert body["season"] == 2026


def test_an_explicit_season_is_used(serve: Serve) -> None:
    body = serve(user_with_leagues(season=2025)).get(URL, params={"season": 2025}).json()

    assert body["season"] == 2025


def test_a_second_identical_request_costs_no_sleeper_calls(serve: Serve) -> None:
    fake = user_with_leagues()
    client = serve(fake)
    client.get(URL)
    calls = len(fake.requested)

    client.get(URL)

    assert len(fake.requested) == calls
