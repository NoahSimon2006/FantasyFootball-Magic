"""One error shape for every API error: {"error": {"code": ..., "message": ...}}.

The web client branches on `code` (machine-readable, stable) and shows `message` (human
text). FastAPI's own errors (validation failures, unknown routes) are reshaped to match, so
there is never a second shape to handle.
"""

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    """The body of every non-2xx response. Declared on routes (see `error_responses`) so the
    OpenAPI schema, and the TypeScript types generated from it, describe errors exactly."""

    error: ErrorDetail


def error_responses(*statuses: int) -> dict[int | str, dict[str, Any]]:
    """OpenAPI `responses=` entries that document these statuses as `ErrorResponse`.

    Declaring 422 also replaces FastAPI's built-in validation-error schema, which would
    otherwise contradict the single error shape that `_validation_error` really returns.
    """
    return {status: {"model": ErrorResponse} for status in statuses}


class ApiError(Exception):
    """Raise from any route to return the standard error shape with this status and code."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        *,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.headers = headers


def error_body(code: str, message: str) -> dict[str, dict[str, str]]:
    return {"error": {"code": code, "message": message}}


async def _api_error(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ApiError)
    return JSONResponse(
        error_body(exc.code, exc.message), status_code=exc.status_code, headers=exc.headers
    )


async def _validation_error(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)
    problems = "; ".join(
        f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}" for error in exc.errors()
    )
    return JSONResponse(error_body("VALIDATION_ERROR", problems), status_code=422)


async def _http_error(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)
    code = "NOT_FOUND" if exc.status_code == 404 else f"HTTP_{exc.status_code}"
    return JSONResponse(error_body(code, str(exc.detail)), status_code=exc.status_code)


async def _unhandled_error(_: Request, exc: Exception) -> JSONResponse:
    # Says nothing about `exc`, whose message could hold internals. It isn't logged here
    # because Starlette re-raises it after responding, and uvicorn then logs the traceback.
    return JSONResponse(
        error_body("INTERNAL_ERROR", "Something went wrong on our side. Try again shortly."),
        status_code=500,
    )


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ApiError, _api_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(StarletteHTTPException, _http_error)
    app.add_exception_handler(Exception, _unhandled_error)
