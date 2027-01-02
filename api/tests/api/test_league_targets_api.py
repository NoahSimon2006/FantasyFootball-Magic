"""The trade-targets, waiver and in-league trade endpoints against a fake Sleeper (no live
calls) and the three-team projections in the test database. The numbers behind each answer
are worked out in tests/services/test_leagues_targets.py; these tests cover the HTTP layer."""

import logging
from collections.abc import Callable, Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy.orm import Session

from app.deps import get_db, get_sleeper
from app.main import app
from app.schemas.leagues import LeagueTradeResponse, TradeTargetsResponse, WaiverResponse
from tests.api.fake_sleeper_league import (
    ANALYSIS_DAY,
    ANALYSIS_LEAGUE_ID,
    ANALYSIS_ROSTERS,
    FakeSleeperLeague,
    league_json,
    league_sleeper,
    make_reader,
    owner_id,
    roster_json,
    seed_analysis_projections,
    three_team_sleeper,
)
from tests.seed import add_outlook, add_players, add_snapshot
from tests.sleeper.helpers import json_response

LEAGUE_URL = f"/api/v1/sleeper/leagues/{ANALYSIS_LEAGUE_ID}"
TARGETS_URL = f"{LEAGUE_URL}/teams/1/targets"
WAIVERS_URL = f"{LEAGUE_URL}/teams/1/waivers"
TRADE_URL = f"{LEAGUE_URL}/trades/evaluate"
PLANTED_SWAP = {"roster_a": 1, "roster_b": 2, "receives_a": ["w3"], "receives_b": ["r2"]}

Serve = Callable[[FakeSleeperLeague], TestClient]


def mount(session: Session, fake: FakeSleeperLeague) -> TestClient:
    reader, _ = make_reader(fake)
    app.dependency_overrides[get_sleeper] = lambda: reader
    app.dependency_overrides[get_db] = lambda: session
    return TestClient(app)


@pytest.fixture
def serve(db_session: Session) -> Iterator[Serve]:
    """A fake Sleeper and the rolled-back test database holding the three-team projections."""
    seed_analysis_projections(db_session)
    yield lambda fake: mount(db_session, fake)
    app.dependency_overrides.clear()


def call(client: TestClient, route: str, body: dict[str, Any] | None = None) -> Response:
    """GET a team route, or POST `body` to the trade route."""
    if route == "trade":
        return client.post(TRADE_URL, json=body or PLANTED_SWAP)
    return client.get(TARGETS_URL if route == "targets" else WAIVERS_URL)


def error_code(response: Response) -> str:
    code: str = response.json()["error"]["code"]
    return code


# --- happy paths -----------------------------------------------------------------------------


def test_targets_return_the_planted_swap(serve: Serve) -> None:
    response = serve(three_team_sleeper()).get(TARGETS_URL)

    top = TradeTargetsResponse.model_validate(response.json()).suggestions[0]
    assert [p.player_id for p in top.give + top.get] == ["r2", "w2"]


def test_waivers_return_the_free_agent_that_starts(serve: Serve, db_session: Session) -> None:
    add_players(db_session, {"w5": "WR"})  # nobody rosters w5 (11) and he beats w1 (8)
    add_snapshot(db_session, ANALYSIS_DAY, {"w5": 11.0}, (6, 7))

    response = serve(three_team_sleeper()).get(WAIVERS_URL)

    pickups = WaiverResponse.model_validate(response.json()).pickups
    assert [(p.player.player_id, p.lineup_gain) for p in pickups] == [("w5", 3.0)]


def test_a_league_trade_returns_both_lineup_changes(serve: Serve) -> None:
    response = serve(three_team_sleeper()).post(TRADE_URL, json=PLANTED_SWAP)

    body = LeagueTradeResponse.model_validate(response.json())
    assert (body.lineup_a.change, body.lineup_b.change) == (4.0, 5.0)


def page_ranks(client: TestClient, roster_id: int) -> list[tuple[str, int]]:
    """A team's ranks as the league page shows them, overall first."""
    teams = client.get(f"{LEAGUE_URL}/analysis").json()["teams"]
    team = next(team for team in teams if team["roster_id"] == roster_id)
    return [("OVERALL", team["power_rank"])] + [(g["position"], g["rank"]) for g in team["grades"]]


def test_trade_ranks_match_the_league_page_before_and_after_the_trade_is_made(
    serve: Serve,
) -> None:
    client = serve(three_team_sleeper())
    trade = client.post(TRADE_URL, json=PLANTED_SWAP).json()
    before = {1: page_ranks(client, 1), 2: page_ranks(client, 2)}

    # The same league once Sleeper has processed the trade: w3 to team 1, r2 to team 2.
    swap = {"w3": "r2", "r2": "w3"}
    rosters = [
        roster_json(rid, [swap.get(pid, pid) for pid in ids], owner=owner_id(rid))
        for rid, ids in ANALYSIS_ROSTERS.items()
    ]
    client = serve(league_sleeper(league_json(), rosters))
    after = {1: page_ranks(client, 1), 2: page_ranks(client, 2)}

    assert before != after  # otherwise this would pass without ranking anything again
    for side in ("lineup_a", "lineup_b"):
        ranks, roster_id = trade[side]["ranks"], trade[side]["roster_id"]
        assert [(r["position"], r["before"]) for r in ranks] == before[roster_id]
        assert [(r["position"], r["after"]) for r in ranks] == after[roster_id]


def test_a_league_trade_carries_the_outcome_estimate(serve: Serve, db_session: Session) -> None:
    client = serve(three_team_sleeper())
    week = client.post(TRADE_URL, json=PLANTED_SWAP).json()["market"]["outcome_estimate"][
        "from_week"
    ]
    for player_id in ("w3", "r2"):
        add_outlook(db_session, player_id, week=week, points=20.0)

    outcome = client.post(TRADE_URL, json=PLANTED_SWAP).json()["market"]["outcome_estimate"]

    assert (outcome["state"], outcome["win_probability_a"]) == ("estimated", 0.5)


def test_a_league_trade_carries_the_same_answer_the_model_would_give(
    serve: Serve, db_session: Session
) -> None:
    for player_id, points in {"w3": 20.0, "r2": 5.0}.items():
        add_outlook(db_session, player_id, week=6, points=points)

    answer = call(serve(three_team_sleeper()), "trade").json()["market"]["answer"]

    assert (answer["method"], answer["winner"]) == ("model", "a")
    assert [player["player_id"] for player in answer["players"]] == ["w3", "r2"]


def test_a_league_trade_with_an_empty_side_has_no_answer_yet(serve: Serve) -> None:
    half_built = {**PLANTED_SWAP, "receives_a": []}

    body = call(serve(three_team_sleeper()), "trade", half_built).json()

    assert body["market"]["answer"] is None


def test_a_league_trade_prices_players_as_the_leagues_analysis_does(serve: Serve) -> None:
    # Values come from the league's own lineup slots (one RB, one WR here), not the
    # calculator's default format, so the analysis is the right yardstick.
    client = serve(three_team_sleeper())

    market = client.post(TRADE_URL, json=PLANTED_SWAP).json()["market"]
    teams = client.get(f"{LEAGUE_URL}/analysis").json()["teams"]

    analysis = {p["player"]["player_id"]: p["player"] for t in teams for p in t["players"]}
    traded = market["side_a"]["players"] + market["side_b"]["players"]
    assert traded == [analysis["w3"], analysis["r2"]]


def test_limit_caps_the_number_of_targets(serve: Serve) -> None:
    response = serve(three_team_sleeper()).get(TARGETS_URL, params={"limit": 1})

    assert len(response.json()["suggestions"]) == 1


# --- refusals --------------------------------------------------------------------------------

ROUTES = ["targets", "waivers", "trade"]


@pytest.mark.parametrize(
    ("url", "body"),
    [
        (f"{LEAGUE_URL}/teams/9/targets", None),
        (f"{LEAGUE_URL}/teams/9/waivers", None),
        (TRADE_URL, {**PLANTED_SWAP, "roster_b": 9}),
    ],
)
def test_a_roster_the_league_does_not_have_is_a_404(
    serve: Serve, url: str, body: dict[str, Any] | None
) -> None:
    client = serve(three_team_sleeper())
    response = client.get(url) if body is None else client.post(url, json=body)

    assert (response.status_code, error_code(response)) == (404, "ROSTER_NOT_FOUND")


def test_trading_a_player_the_sender_does_not_have_is_a_422(serve: Serve) -> None:
    body = {**PLANTED_SWAP, "receives_a": ["w1"]}  # w1 is on team 1, not team 2

    response = serve(three_team_sleeper()).post(TRADE_URL, json=body)

    assert (response.status_code, error_code(response)) == (422, "PLAYER_NOT_ON_ROSTER")


@pytest.mark.parametrize(
    "url",
    [
        f"{TARGETS_URL}?limit=0",
        f"{WAIVERS_URL}?limit=21",
        f"{LEAGUE_URL}/teams/0/targets",
        "/api/v1/sleeper/leagues/not-digits/teams/1/waivers",
    ],
)
def test_bad_team_route_params_are_validation_errors(serve: Serve, url: str) -> None:
    fake = three_team_sleeper()

    response = serve(fake).get(url)

    assert (response.status_code, error_code(response), fake.requested) == (
        422,
        "VALIDATION_ERROR",
        [],
    )


@pytest.mark.parametrize(
    "change",
    [
        {"roster_b": 1},  # a team trading with itself
        {"receives_a": [], "receives_b": []},
        {"receives_a": ["w3", "w3"]},
        {"receives_b": ["w3"]},  # w3 on both sides
        {"receives_a": [f"p{i}" for i in range(20)]},
        {"roster_a": 0},
        {"receives_a": ["\u0000"]},
        {"receives_a": ["\u0669"]},  # an Arabic digit
        {"receives_a": ["w3\n"]},
        {"receives_a": ["9" * 21]},
        {"side_a": ["w3"]},  # not a field
    ],
)
def test_a_malformed_trade_is_a_validation_error(serve: Serve, change: dict[str, Any]) -> None:
    fake = three_team_sleeper()

    response = serve(fake).post(TRADE_URL, json={**PLANTED_SWAP, **change})

    assert (response.status_code, error_code(response), fake.requested) == (
        422,
        "VALIDATION_ERROR",
        [],
    )


@pytest.mark.parametrize("empty_side", ["receives_a", "receives_b"])
def test_a_one_sided_league_trade_is_allowed(serve: Serve, empty_side: str) -> None:
    # On purpose, unlike the calculator: the lineup change answers a real question here ("what
    # if I give him away?"), and the web builder asks for a player "on either side".
    response = serve(three_team_sleeper()).post(TRADE_URL, json={**PLANTED_SWAP, empty_side: []})

    assert response.status_code == 200


@pytest.mark.parametrize("route", ROUTES)
def test_an_unknown_league_is_a_404_on_every_route(serve: Serve, route: str) -> None:
    response = call(serve(league_sleeper(None)), route)

    assert (response.status_code, error_code(response)) == (404, "LEAGUE_NOT_FOUND")


@pytest.mark.parametrize("route", ROUTES)
def test_no_ingested_projections_is_a_503_on_every_route(db_session: Session, route: str) -> None:
    try:
        response = call(mount(db_session, three_team_sleeper()), route)
    finally:
        app.dependency_overrides.clear()

    assert (response.status_code, error_code(response)) == (503, "VALUES_UNAVAILABLE")


@pytest.mark.parametrize("route", ROUTES)
def test_sleeper_being_down_is_a_502_that_logs_no_names_or_ids(
    serve: Serve, route: str, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    down = three_team_sleeper()
    down.routes[f"/v1/league/{ANALYSIS_LEAGUE_ID}/rosters"] = json_response(None, status=503)

    failed = call(serve(down), route)
    worked = call(serve(three_team_sleeper()), route)

    logged = " ".join(record.getMessage() for record in caplog.records)
    assert (failed.status_code, worked.status_code) == (502, 200)
    assert [s for s in ("Test User", "Test Team", owner_id(1)) if s in logged] == []
