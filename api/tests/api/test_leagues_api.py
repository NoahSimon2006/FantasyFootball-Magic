"""The league endpoints against a fake Sleeper (no live calls): the user's league list, and the
analysis of one league (which also reads the projections in the test database)."""

import logging
from collections.abc import Callable, Iterator

import httpx2
import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy.orm import Session

from app.deps import get_db, get_sleeper
from app.main import app
from app.schemas.leagues import LeagueAnalysisResponse
from tests.api.fake_sleeper_league import (
    ANALYSIS_LEAGUE_ID,
    TEST_USERNAME,
    FakeSleeperLeague,
    league_json,
    league_sleeper,
    make_reader,
    owner_id,
    roster_json,
    seed_analysis_projections,
    three_team_sleeper,
    user_path,
    user_with_leagues,
    users_json,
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


# --- GET /sleeper/leagues/{league_id}/analysis ---------------------------------------------

ANALYSIS_URL = f"/api/v1/sleeper/leagues/{ANALYSIS_LEAGUE_ID}/analysis"


@pytest.fixture
def analysis(db_session: Session) -> Iterator[Serve]:
    """Like `serve`, plus the rolled-back test database holding the three-team projections."""
    seed_analysis_projections(db_session)

    def mount(fake: FakeSleeperLeague) -> TestClient:
        reader, _ = make_reader(fake)
        app.dependency_overrides[get_sleeper] = lambda: reader
        app.dependency_overrides[get_db] = lambda: db_session
        return TestClient(app)

    yield mount
    app.dependency_overrides.clear()


def error_code(response: Response) -> str:
    code: str = response.json()["error"]["code"]
    return code


def test_the_analysis_returns_every_team_in_power_order(analysis: Serve) -> None:
    response = analysis(three_team_sleeper()).get(ANALYSIS_URL)

    body = response.json()
    assert response.status_code == 200
    assert [(t["roster_id"], t["power_rank"]) for t in body["teams"]] == [(1, 1), (2, 2), (3, 3)]


def test_the_analysis_body_matches_the_declared_response_model(analysis: Serve) -> None:
    body = analysis(three_team_sleeper()).get(ANALYSIS_URL).json()

    parsed = LeagueAnalysisResponse.model_validate(body)

    assert parsed.teams[0].grades[1].position == "RB"
    assert parsed.league.league_id == ANALYSIS_LEAGUE_ID


def test_a_grade_is_a_rank_in_the_league(analysis: Serve) -> None:
    body = analysis(three_team_sleeper()).get(ANALYSIS_URL).json()

    rb = next(g for g in body["teams"][0]["grades"] if g["position"] == "RB")

    assert (rb["rank"], rb["of"], rb["tied"]) == (1, 3, False)


@pytest.mark.parametrize("league_id", ["abc", "1" * 21, "12 34", "-5", "\u0661\u0662"])
def test_a_league_id_that_is_not_digits_is_a_validation_error(
    analysis: Serve, league_id: str
) -> None:
    fake = three_team_sleeper()

    response = analysis(fake).get(f"/api/v1/sleeper/leagues/{league_id}/analysis")

    assert (response.status_code, error_code(response)) == (422, "VALIDATION_ERROR")
    assert fake.requested == []


def test_an_unknown_league_is_a_404(analysis: Serve) -> None:
    response = analysis(league_sleeper(None)).get(ANALYSIS_URL)

    assert (response.status_code, error_code(response)) == (404, "LEAGUE_NOT_FOUND")


@pytest.mark.parametrize("league_type", [2, 3])
def test_dynasty_and_unknown_league_types_are_a_422(analysis: Serve, league_type: int) -> None:
    response = analysis(three_team_sleeper(league_type=league_type)).get(ANALYSIS_URL)

    assert (response.status_code, error_code(response)) == (422, "LEAGUE_NOT_SUPPORTED")


def test_a_keeper_league_is_analyzed_with_a_notice(analysis: Serve) -> None:
    response = analysis(three_team_sleeper(league_type=1)).get(ANALYSIS_URL)

    assert response.status_code == 200
    assert [n["code"] for n in response.json()["notices"]] == ["KEEPER_LEAGUE"]


def test_a_league_from_another_season_is_a_422(analysis: Serve) -> None:
    response = analysis(three_team_sleeper(season=2025)).get(ANALYSIS_URL)

    assert (response.status_code, error_code(response)) == (422, "LEAGUE_SEASON_NOT_CURRENT")


def test_a_league_that_has_not_drafted_is_a_422(analysis: Serve) -> None:
    response = analysis(three_team_sleeper(status="pre_draft")).get(ANALYSIS_URL)

    assert (response.status_code, error_code(response)) == (422, "LEAGUE_NOT_DRAFTED")


def test_a_league_with_only_empty_rosters_is_a_422(analysis: Serve) -> None:
    fake = league_sleeper(league_json(), [roster_json(1, []), roster_json(2, [])], users_json(1, 2))

    response = analysis(fake).get(ANALYSIS_URL)

    assert (response.status_code, error_code(response)) == (422, "LEAGUE_NOT_DRAFTED")


def test_no_ingested_projections_is_a_503(db_session: Session) -> None:
    reader, _ = make_reader(three_team_sleeper())
    app.dependency_overrides[get_sleeper] = lambda: reader
    app.dependency_overrides[get_db] = lambda: db_session
    try:
        response = TestClient(app).get(ANALYSIS_URL)
    finally:
        app.dependency_overrides.clear()

    assert (response.status_code, error_code(response)) == (503, "VALUES_UNAVAILABLE")


def test_sleeper_being_down_during_an_analysis_is_a_502(analysis: Serve) -> None:
    fake = three_team_sleeper()
    fake.routes[f"/v1/league/{ANALYSIS_LEAGUE_ID}/rosters"] = json_response(None, status=503)

    response = analysis(fake).get(ANALYSIS_URL)

    assert (response.status_code, error_code(response)) == (502, "SLEEPER_UNAVAILABLE")


def test_a_sleeper_response_in_an_unexpected_shape_is_a_502(analysis: Serve) -> None:
    fake = three_team_sleeper()
    fake.routes[f"/v1/league/{ANALYSIS_LEAGUE_ID}"] = {"league_id": ANALYSIS_LEAGUE_ID}

    assert analysis(fake).get(ANALYSIS_URL).status_code == 502


def test_a_cold_analysis_costs_three_sleeper_requests_and_a_warm_one_none(
    analysis: Serve,
) -> None:
    fake = three_team_sleeper()
    client = analysis(fake)

    client.get(ANALYSIS_URL)
    cold = len(fake.requested)
    client.get(ANALYSIS_URL)

    assert (cold, len(fake.requested)) == (3, 3)


def test_the_analysis_logs_no_manager_names_or_user_ids(
    analysis: Serve, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    down = three_team_sleeper()
    down.routes[f"/v1/league/{ANALYSIS_LEAGUE_ID}/users"] = json_response(None, status=503)

    failed = analysis(down).get(ANALYSIS_URL)
    worked = analysis(three_team_sleeper()).get(ANALYSIS_URL)

    logged = " ".join(record.getMessage() for record in caplog.records)
    assert (failed.status_code, worked.status_code) == (502, 200)
    assert [s for s in ("Test User", "Test Team", owner_id(1)) if s in logged] == []
