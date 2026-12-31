"""The catch-all error handler: an unexpected crash still answers in the one error shape."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.errors import register_error_handlers


@pytest.fixture
def crashing_app() -> FastAPI:
    app = FastAPI()
    register_error_handlers(app)

    @app.get("/crash")
    def crash() -> None:
        raise RuntimeError("secret detail: password=hunter2")

    return app


def test_an_unhandled_exception_is_a_500_in_the_standard_shape(crashing_app: FastAPI) -> None:
    response = TestClient(crashing_app, raise_server_exceptions=False).get("/crash")

    assert response.status_code == 500
    assert set(response.json()) == {"error"}
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"


def test_the_500_message_reveals_nothing_about_the_exception(crashing_app: FastAPI) -> None:
    response = TestClient(crashing_app, raise_server_exceptions=False).get("/crash")

    assert response.json()["error"]["message"]
    assert not any(word in response.text for word in ("secret", "hunter2", "RuntimeError"))


def test_the_exception_still_reaches_the_server_so_it_logs_the_traceback(
    crashing_app: FastAPI,
) -> None:
    with pytest.raises(RuntimeError, match="secret detail"):
        TestClient(crashing_app).get("/crash")
