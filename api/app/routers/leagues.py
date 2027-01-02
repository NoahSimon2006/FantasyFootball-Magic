import logging
from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query

from app.deps import DbSession, Sleeper
from app.errors import ApiError, error_responses
from app.rate_limit import limit_evaluations
from app.schemas.leagues import (
    LeagueAnalysisResponse,
    LeagueTradeRequest,
    LeagueTradeResponse,
    TradeTargetsResponse,
    UserLeaguesResponse,
    WaiverResponse,
)
from app.services.leagues import (
    LeagueAnalysisError,
    SleeperUserNotFoundError,
    analyze_league,
    evaluate_in_league,
    team_targets,
    team_waivers,
    user_leagues,
)
from app.services.values import ValuesUnavailableError
from app.sleeper.client import SleeperError

logger = logging.getLogger(__name__)

router = APIRouter(tags=["leagues"], responses=error_responses(422, 502))

# Sleeper usernames are letters, digits and underscores. Rejecting anything else here also
# keeps odd input from ever being put into a Sleeper URL.
Username = Annotated[str, Path(pattern=r"^[A-Za-z0-9_]{1,40}$")]
# [0-9], not \d, which also matches non-ASCII digits.
LeagueId = Annotated[str, Path(pattern=r"^[0-9]{1,20}$")]
RosterId = Annotated[int, Path(ge=1)]
Limit = Annotated[int, Query(ge=1, le=20)]

# HTTP status of each reason a league can't be analyzed; the codes live in the service layer.
_REFUSAL_STATUS = {
    "LEAGUE_NOT_FOUND": 404,
    "LEAGUE_NOT_SUPPORTED": 422,
    "LEAGUE_SEASON_NOT_CURRENT": 422,
    "LEAGUE_NOT_DRAFTED": 422,
    "ROSTER_NOT_FOUND": 404,
    "PLAYER_NOT_ON_ROSTER": 422,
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


def _guarded[T](league_id: str, compute: Callable[[], T]) -> T:
    """Run one league computation, turning the service's refusals into API errors."""
    try:
        return compute()
    except LeagueAnalysisError as exc:
        raise ApiError(_REFUSAL_STATUS[exc.code], exc.code, str(exc)) from exc
    except ValuesUnavailableError as exc:
        raise ApiError(503, "VALUES_UNAVAILABLE", str(exc)) from exc
    except SleeperError as exc:
        # The league id is public and safe to log; Sleeper's message is not needed.
        logger.warning("Sleeper unavailable for league %s: %s", league_id, type(exc).__name__)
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
    return _guarded(league_id, lambda: analyze_league(db, sleeper, league_id))


@router.get(
    "/sleeper/leagues/{league_id}/teams/{roster_id}/targets",
    response_model=TradeTargetsResponse,
    responses=error_responses(404, 503),
)
def trade_targets(
    sleeper: Sleeper, db: DbSession, league_id: LeagueId, roster_id: RosterId, limit: Limit = 10
) -> TradeTargetsResponse:
    """Trades with the other teams that raise this team's best weekly lineup without lowering
    the partner's, where the market value gap is at most 15% of the larger side. Best for
    this team first."""
    return _guarded(league_id, lambda: team_targets(db, sleeper, league_id, roster_id, limit=limit))


@router.get(
    "/sleeper/leagues/{league_id}/teams/{roster_id}/waivers",
    response_model=WaiverResponse,
    responses=error_responses(404, 503),
)
def waiver_pickups(
    sleeper: Sleeper, db: DbSession, league_id: LeagueId, roster_id: RosterId, limit: Limit = 10
) -> WaiverResponse:
    """Unrostered players who would most improve this team's best weekly lineup, each with
    the player to drop when the roster is full."""
    return _guarded(league_id, lambda: team_waivers(db, sleeper, league_id, roster_id, limit=limit))


@router.post(
    "/sleeper/leagues/{league_id}/trades/evaluate",
    response_model=LeagueTradeResponse,
    responses=error_responses(404, 429, 503),
    dependencies=[Depends(limit_evaluations)],
)
def evaluate_trade_in_league(
    sleeper: Sleeper, db: DbSession, league_id: LeagueId, body: LeagueTradeRequest
) -> LeagueTradeResponse:
    """A trade between two teams of a league: the calculator's market verdict plus how each
    team's best weekly lineup changes, including any player it must drop to make room."""
    return _guarded(league_id, lambda: evaluate_in_league(db, sleeper, league_id, body))
