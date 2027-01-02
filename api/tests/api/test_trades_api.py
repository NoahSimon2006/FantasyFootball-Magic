"""POST /api/v1/trades/evaluate against a small, known projection snapshot."""

from collections.abc import Iterator
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db.models import Player, ProjectionSnapshot
from app.deps import get_db
from app.main import app
from tests.seed import add_injury, add_outlook

TODAY = date(2026, 10, 15)

# player_id: (position, weekly points) for weeks 6 and 7, full PPR = std here (no catches).
POOL = {"q1": ("QB", 25.0), "q2": ("QB", 20.0), "q3": ("QB", 10.0), "r1": ("RB", 18.0)}


@pytest.fixture
def client(db_session: Session) -> Iterator[TestClient]:
    app.dependency_overrides[get_db] = lambda: db_session
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def seeded(db_session: Session) -> Session:
    now = datetime(2026, 10, 15, tzinfo=UTC)
    for pid, position in [*((p, pos) for p, (pos, _) in POOL.items()), ("injured", "WR")]:
        db_session.add(
            Player(
                player_id=pid,
                full_name=f"Player {pid}",
                position=position,
                team=None,
                age=None,
                years_exp=None,
                status=None,
                injury_status=None,
                updated_at=now,
            )
        )
    db_session.flush()
    for pid, (_, points) in POOL.items():
        for week in (6, 7):
            db_session.add(
                ProjectionSnapshot(
                    snapshot_date=TODAY,
                    season=2026,
                    week=week,
                    player_id=pid,
                    pts_ppr=points,
                    pts_half_ppr=points,
                    pts_std=points,
                )
            )
    db_session.flush()
    return db_session


def evaluate(client: TestClient, **body: object) -> dict[str, object]:
    response = client.post("/api/v1/trades/evaluate", json={"teams": 2, **body})
    assert response.status_code == 200, response.text
    result: dict[str, object] = response.json()
    return result


def test_injury_facts_come_with_the_verdict_and_do_not_change_it(
    client: TestClient, seeded: Session
) -> None:
    before = evaluate(client, receives_a=["q1"], receives_b=["q2"])
    add_injury(seeded, "q1", injury="Knee", game_status="Out")

    after = evaluate(client, receives_a=["q1"], receives_b=["q2"])

    context = after.pop("player_context")
    assert isinstance(context, list)
    assert [fact["player_id"] for fact in context] == ["q1", "q2"]
    assert context[0]["availability"]["report"]["game_status"] == "Out"
    before.pop("player_context")
    assert after == before


def test_trade_still_works_with_no_injury_or_usage_data(
    client: TestClient, seeded: Session
) -> None:
    result = evaluate(client, receives_a=["q1"], receives_b=["q2"])

    context = result["player_context"]
    assert isinstance(context, list)
    assert {fact["availability"]["report"]["state"] for fact in context} == {"no_data"}


def test_the_outcome_estimate_comes_with_the_verdict_and_does_not_change_it(
    client: TestClient, seeded: Session
) -> None:
    before = evaluate(client, receives_a=["q1"], receives_b=["q2"])
    # The verdict favors q1; these predictions favor q2. q3 is the free agent at 10 a game.
    for player_id, points in {"q1": 20.0, "q2": 25.0, "q3": 10.0}.items():
        add_outlook(seeded, player_id, week=6, points=points)

    after = evaluate(client, receives_a=["q1"], receives_b=["q2"])

    outcome = after.pop("outcome_estimate")
    assert isinstance(outcome, dict)
    assert outcome["state"] == "estimated"
    assert outcome["win_probability_a"] < 0.5
    assert (outcome["expected_a"], outcome["expected_b"]) == (100.0, 150.0)
    assert (outcome["from_week"], outcome["through_week"]) == (6, 16)
    assert outcome["trained_through"] == 2025
    for result in (before, after):
        result.pop("answer")  # the model decides the answer; see test_trade_answer_api.py
    before.pop("outcome_estimate")
    assert after == before


def test_a_player_the_outcome_model_does_not_know_gets_no_estimate(
    client: TestClient, seeded: Session
) -> None:
    add_outlook(seeded, "q1", week=6, points=20.0)

    outcome = evaluate(client, receives_a=["q1"], receives_b=["q2"])["outcome_estimate"]

    assert isinstance(outcome, dict)
    assert (outcome["state"], outcome["missing_player_ids"]) == ("players_not_covered", ["q2"])
    assert outcome["win_probability_a"] is None


def test_predictions_for_another_week_are_not_used(client: TestClient, seeded: Session) -> None:
    for player_id in ("q1", "q2"):
        add_outlook(seeded, player_id, week=5, points=20.0)

    outcome = evaluate(client, receives_a=["q1"], receives_b=["q2"])["outcome_estimate"]

    assert isinstance(outcome, dict)
    assert (outcome["state"], outcome["missing_player_ids"]) == ("no_data", [])


def test_trade_verdict_goes_to_the_side_receiving_more_value(
    client: TestClient, seeded: Session
) -> None:
    # 2 teams x 1 QB slot: q1 and q2 start, q3 (20 ROS points) is replacement level.
    # q1 = 50 - 20 = 30 value, q2 = 40 - 20 = 20 value.
    result = evaluate(client, receives_a=["q1"], receives_b=["q2"])

    assert result["verdict"] == "a"
    assert result["margin"] == 10.0
    side_a = result["side_a"]
    assert isinstance(side_a, dict)
    assert side_a["players"][0]["name"] == "Player q1"


def test_every_verdict_comes_with_its_drivers_and_method(
    client: TestClient, seeded: Session
) -> None:
    result = evaluate(client, receives_a=["q1"], receives_b=["q2", "q3"])

    assert result["method"] == "projections_and_results_v1"
    drivers = result["drivers"]
    assert isinstance(drivers, list)
    assert [d["kind"] for d in drivers][0] == "value_gap"
    assert all(set(d) == {"kind", "side", "amount", "label"} for d in drivers)


def test_known_player_without_projection_counts_as_zero(
    client: TestClient, seeded: Session
) -> None:
    result = evaluate(client, receives_a=["q2"], receives_b=["injured"])

    side_b = result["side_b"]
    assert isinstance(side_b, dict)
    assert side_b["adjusted_total"] == 0.0
    assert side_b["players"][0]["overall_rank"] is None
    assert result["verdict"] == "a"


def test_unknown_player_id_is_a_404_not_a_zero(client: TestClient, seeded: Session) -> None:
    response = client.post(
        "/api/v1/trades/evaluate", json={"receives_a": ["q1"], "receives_b": ["typo"]}
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "PLAYER_NOT_FOUND"
    assert "typo" in response.json()["error"]["message"]


def test_a_player_on_both_sides_is_rejected(client: TestClient, seeded: Session) -> None:
    response = client.post(
        "/api/v1/trades/evaluate", json={"receives_a": ["q1"], "receives_b": ["q1"]}
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_trade_without_projections_is_a_503(client: TestClient) -> None:
    response = client.post(
        "/api/v1/trades/evaluate", json={"receives_a": ["q1"], "receives_b": ["q2"]}
    )

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "VALUES_UNAVAILABLE"


# --- request validation ----------------------------------------------------------------------

BAD_PLAYER_IDS = ["\u0000", "94\u000093", "\u0669\u0664", "9493\n", "a b", "é", "", "9" * 21]


@pytest.mark.parametrize("player_id", BAD_PLAYER_IDS)
def test_a_malformed_player_id_is_a_validation_error(
    client: TestClient, seeded: Session, player_id: str
) -> None:
    response = client.post(
        "/api/v1/trades/evaluate", json={"receives_a": [player_id], "receives_b": ["q1"]}
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_a_team_code_is_a_valid_player_id(client: TestClient, seeded: Session) -> None:
    response = client.post(
        "/api/v1/trades/evaluate", json={"receives_a": ["DEN"], "receives_b": ["q1"]}
    )

    assert response.json()["error"]["code"] == "PLAYER_NOT_FOUND"  # well formed, just not seeded


def test_an_unknown_field_is_rejected_by_name(client: TestClient, seeded: Session) -> None:
    response = client.post(
        "/api/v1/trades/evaluate",
        json={"receives_a": ["q1"], "receives_b": ["q2"], "super_flex": True},
    )

    assert response.status_code == 422
    assert "super_flex" in response.json()["error"]["message"]


def test_misnamed_sides_are_rejected_instead_of_reading_as_an_even_trade(
    client: TestClient, seeded: Session
) -> None:
    response = client.post("/api/v1/trades/evaluate", json={"side_a": ["q1"], "side_b": ["q2"]})

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_a_field_name_that_is_not_valid_unicode_is_still_a_validation_error(
    client: TestClient,
) -> None:
    # The message repeats the unknown field's name, and a lone surrogate can't be sent as UTF-8.
    response = client.post(
        "/api/v1/trades/evaluate",
        content=b'{"receives_a": ["q1"], "receives_b": ["q2"], "\\ud800": 1}',
        headers={"content-type": "application/json"},
    )

    assert response.status_code == 422


@pytest.mark.parametrize(
    "sides",
    [
        {"receives_a": ["q1"], "receives_b": []},
        {"receives_a": [], "receives_b": ["q1"]},
        {"receives_a": [], "receives_b": []},
    ],
)
def test_a_trade_with_an_empty_side_is_rejected_with_a_clear_message(
    client: TestClient, seeded: Session, sides: dict[str, list[str]]
) -> None:
    response = client.post("/api/v1/trades/evaluate", json=sides)

    assert response.status_code == 422
    assert "each team must receive at least one player" in response.json()["error"]["message"]
