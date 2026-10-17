import logging
from typing import Annotated

from fastapi import APIRouter, Path, Query

from app.deps import DbSession, Sleeper
from app.errors import ApiError, error_responses
from app.schemas.leagues import LeagueAnalysisResponse, UserLeaguesResponse
from app.services.leagues import (
    LeagueAnalysisError,
    SleeperUserNotFoundError,
    analyze_league,
    user_leagues,
)
from app.services.values import ValuesUnavailableError
from app.sleeper.client import SleeperError

logger = logging.getLogger(__name__)

router = APIRouter(tags=["leagues"], responses=error_responses(422, 502))

# Sleeper usernames are letters, digits and underscores. Rejecting anything else here also
# keeps odd input from ever being put into a Sleeper URL.
Username = Annotated[str, Path(pattern=r"^[A-Za-z0-9_]{1,40}$")]
LeagueId = Annotated[str, Path(pattern=r"^\d{1,20}$")]

# HTTP status of each reason a league can't be analyzed; the codes live in the service layer.
_REFUSAL_STATUS = {
    "LEAGUE_NOT_FOUND": 404,
    "LEAGUE_NOT_SUPPORTED": 422,
    "LEAGUE_SEASON_NOT_CURRENT": 422,
    "LEAGUE_NOT_DRAFTED": 422,
}


@router.get(
    "/sleeper/users/{username}/leagues",
    response_model=UserLeaguesResponse,
    responses=error_responses(404),
)
def list_user_leagues(
    sleeper: Sleeper,
    username: Username,
    season: Annotated[int | None, Query(ge=2009, le=2100)] = None,
) -> UserLeaguesResponse:
    """A Sleeper user's NFL leagues for a season, with the format of each and whether we
    can analyze it. Defaults to the current NFL season."""
    try:
        return user_leagues(sleeper, username, season)
    except SleeperUserNotFoundError as exc:
        raise ApiError(
            404, "SLEEPER_USER_NOT_FOUND", "Sleeper has no user with that username."
        ) from exc
    except SleeperError as exc:
        # Log the failure type only: the message names the Sleeper URL, which for the user
        # lookup contains the username, and usernames are never logged.
        logger.warning("Sleeper unavailable for a user-leagues lookup: %s", type(exc).__name__)
        raise ApiError(
            502, "SLEEPER_UNAVAILABLE", "Sleeper isn't responding right now. Try again shortly."
        ) from exc


@router.get(
    "/sleeper/leagues/{league_id}/analysis",
    response_model=LeagueAnalysisResponse,
    responses=error_responses(404, 503),
)
def league_analysis(sleeper: Sleeper, db: DbSession, league_id: LeagueId) -> LeagueAnalysisResponse:
    """Every team in a Sleeper league ranked by its projected best weekly lineup, with a
    rank per position group. Redraft and keeper leagues of the current season only."""
    try:
        return analyze_league(db, sleeper, league_id)
    except LeagueAnalysisError as exc:
        raise ApiError(_REFUSAL_STATUS[exc.code], exc.code, str(exc)) from exc
    except ValuesUnavailableError as exc:
        raise ApiError(503, "VALUES_UNAVAILABLE", str(exc)) from exc
    except SleeperError as exc:
        # The league id is public and safe to log; Sleeper's message is not needed.
        logger.warning("Sleeper unavailable analyzing league %s: %s", league_id, type(exc).__name__)
        raise ApiError(
            502, "SLEEPER_UNAVAILABLE", "Sleeper isn't responding right now. Try again shortly."
        ) from exc
