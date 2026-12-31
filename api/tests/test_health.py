from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.deps import get_db
from app.main import app

client = TestClient(app)


@pytest.fixture
def unreachable_db() -> Iterator[None]:
    """A session on a port nothing listens on: it only fails once a query needs it."""
    engine = create_engine("postgresql+psycopg://x:x@127.0.0.1:1/x?connect_timeout=2")
    with Session(engine) as session:
        app.dependency_overrides[get_db] = lambda: session
        yield
    app.dependency_overrides.clear()
    engine.dispose()


@pytest.fixture
def working_db(db_session: Session) -> Iterator[None]:
    app.dependency_overrides[get_db] = lambda: db_session
    yield
    app.dependency_overrides.clear()


def test_health_returns_ok() -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.usefixtures("unreachable_db")
def test_health_stays_ok_when_the_database_is_down() -> None:
    assert client.get("/api/v1/health").status_code == 200


@pytest.mark.usefixtures("working_db")
def test_ready_returns_ok_when_the_database_answers() -> None:
    response = client.get("/api/v1/health/ready")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.usefixtures("unreachable_db")
def test_ready_is_a_503_in_the_standard_shape_when_the_database_is_down() -> None:
    response = client.get("/api/v1/health/ready")

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "DATABASE_UNAVAILABLE"
    assert "127.0.0.1" not in response.text  # no connection details
