import logging

from fastapi import APIRouter
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.deps import DbSession
from app.errors import ApiError, error_responses
from app.schemas.health import HealthResponse

logger = logging.getLogger(__name__)

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Liveness check: the API process is up and answering requests."""
    return HealthResponse(status="ok")


@router.get("/health/ready", response_model=HealthResponse, responses=error_responses(503))
def ready(db: DbSession) -> HealthResponse:
    """Readiness check: the API can also reach its database."""
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        # The type only: the message can include the database's host and user.
        logger.warning("Readiness check failed: %s", type(exc).__name__)
        raise ApiError(503, "DATABASE_UNAVAILABLE", "The database isn't responding.") from exc
    return HealthResponse(status="ok")
