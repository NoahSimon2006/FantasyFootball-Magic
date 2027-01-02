"""The `answer` on a trade: which method gave it, and the midseason replay."""

from collections.abc import Iterator
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.models import Player
from app.deps import get_db
from app.main import app
from tests.seed import add_injury, add_outlook, add_snapshot

MIDSEASON, TODAY = date(2026, 10, 15), date(2026, 12, 31)
URL = "/api/v1/trades/evaluate"


@pytest.fixture
def client(db_session: Session) -> Iterator[TestClient]:
    app.dependency_overrides[get_db] = lambda: db_session
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def seeded(db_session: Session) -> Session:
    """q1 is ahead of q2 today (week 17) and behind him in week 6; q3 is the free agent."""
    for pid, position in {"q1": "QB", "q2": "QB", "q3": "QB", "k1": "K"}.items():
        db_session.add(
            Player(
                player_id=pid,
                full_name=f"Player {pid}",
                position=position,
                updated_at=datetime(2026, 12, 31, tzinfo=UTC),
            )
        )
    db_session.flush()
    add_snapshot(db_session, MIDSEASON, {"q1": 20.0, "q2": 25.0, "q3": 10.0}, (6, 7))
    add_snapshot(db_session, TODAY, {"q1": 25.0, "q2": 20.0, "q3": 10.0}, (17,))
    return db_session


def outlooks(session: Session, week: int, **points: float) -> None:
    for player_id, per_game in points.items():
        add_outlook(session, player_id, week=week, points=per_game)


def answer(client: TestClient, a: list[str], b: list[str], **more: object) -> dict[str, object]:
    body = {"teams": 2, "receives_a": a, "receives_b": b, **more}
    response = client.post(URL, json=body)
    assert response.status_code == 200, response.text
    result: dict[str, object] = response.json()["answer"]
    return result


def test_without_predictions_for_the_week_the_backup_answers_without_a_confidence(
    client: TestClient, seeded: Session
) -> None:
    got = answer(client, ["q1"], ["q2"])

    assert (got["winner"], got["confidence"]) == ("a", None)
    assert (got["method"], got["backup_reason"]) == ("backup", "week_not_covered")
    assert (got["from_week"], got["through_week"]) == (17, 17)


def test_the_model_answers_when_it_covers_the_week(client: TestClient, seeded: Session) -> None:
    outlooks(seeded, 17, q1=20.0, q2=25.0, q3=10.0)

    got = answer(client, ["q1"], ["q2"])

    # The projections prefer q1; the model, which decides, prefers q2.
    assert (got["method"], got["winner"]) == ("model", "b")
    assert isinstance(got["confidence"], float) and got["confidence"] > 0.5
    assert (got["value_a"], got["value_b"]) == (100.0, 150.0)


def test_a_skill_player_the_model_lacks_switches_the_whole_trade_to_the_backup(
    client: TestClient, seeded: Session
) -> None:
    outlooks(seeded, 17, q1=20.0, q3=10.0)

    got = answer(client, ["q1"], ["q2"])

    assert (got["method"], got["backup_reason"]) == ("backup", "player_not_covered")
    assert got["backup_player_ids"] == ["q2"]


def test_a_kicker_is_named_as_not_counted_and_the_model_still_answers(
    client: TestClient, seeded: Session
) -> None:
    outlooks(seeded, 17, q1=20.0, q2=25.0, q3=10.0)

    got = answer(client, ["q1", "k1"], ["q2"])

    assert (got["method"], got["not_counted"]) == ("model", ["k1"])
    assert got["value_a"] == 100.0


def test_a_player_put_on_injured_reserve_after_the_predictions_uses_the_backup(
    client: TestClient, seeded: Session
) -> None:
    outlooks(seeded, 17, q1=20.0, q2=25.0, q3=10.0)
    player = seeded.get(Player, "q2")
    assert player is not None
    player.injury_status = "IR"
    seeded.flush()

    got = answer(client, ["q1"], ["q2"])

    assert (got["method"], got["backup_reason"]) == ("backup", "injured_since")
    assert got["backup_player_ids"] == ["q2"]


def test_the_replay_answers_from_the_midseason_week(client: TestClient, seeded: Session) -> None:
    outlooks(seeded, 6, q1=20.0, q2=25.0, q3=10.0)

    got = answer(client, ["q1"], ["q2"], replay=True)

    assert (got["from_week"], got["method"], got["winner"]) == (6, "model", "b")


def test_the_replay_ignores_todays_injury_tags_and_later_reports(
    client: TestClient, seeded: Session
) -> None:
    outlooks(seeded, 6, q1=20.0, q2=25.0, q3=10.0)
    add_injury(seeded, "q2", injury="Knee", game_status="Out")  # a week 6 report
    player = seeded.get(Player, "q2")
    assert player is not None
    player.injury_status = "IR"
    seeded.flush()

    body = {"teams": 2, "receives_a": ["q1"], "receives_b": ["q2"], "replay": True}
    result = client.post(URL, json=body).json()

    assert result["answer"]["method"] == "model"
    availability = result["player_context"][1]["availability"]
    assert availability["sleeper_status"] is None
    assert availability["report"]["state"] == "no_data"


def test_the_replay_week_is_offered_only_when_the_model_covers_it(
    client: TestClient, seeded: Session
) -> None:
    assert client.get("/api/v1/trades/replay").json()["available"] is False

    outlooks(seeded, 6, q1=20.0)

    assert client.get("/api/v1/trades/replay").json() == {
        "available": True,
        "season": 2026,
        "week": 6,
    }


def test_a_switched_off_replay_is_refused(
    client: TestClient, seeded: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "replay_snapshot_date", None)

    body = {"receives_a": ["q1"], "receives_b": ["q2"], "replay": True}
    response = client.post(URL, json=body)

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "REPLAY_UNAVAILABLE"
