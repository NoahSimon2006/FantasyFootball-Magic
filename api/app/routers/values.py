from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.deps import DbSession
from app.errors import ApiError, error_responses
from app.schemas.values import LeagueFormatOut, ValuesResponse
from app.services.player_values_out import player_value_out
from app.services.values import (
    ValuesResult,
    ValuesUnavailableError,
    compute_values,
    league_format,
)
from app.valuation.formats import LeagueFormat

router = APIRouter(tags=["values"], responses=error_responses(422, 503))


def values_or_503(
    db: DbSession, fmt: LeagueFormat, *, snapshot_date: date | None = None
) -> ValuesResult:
    """Compute values, turning "no projections ingested yet" into a clear 503."""
    try:
        return compute_values(db, fmt, snapshot_date=snapshot_date)
    except ValuesUnavailableError as exc:
        raise ApiError(503, "VALUES_UNAVAILABLE", str(exc)) from exc


def format_out(fmt: LeagueFormat) -> LeagueFormatOut:
    return LeagueFormatOut(teams=fmt.teams, ppr=fmt.ppr, superflex=fmt.is_superflex)


@router.get("/values", response_model=ValuesResponse)
def list_values(
    db: DbSession,
    teams: Annotated[int, Query(ge=2, le=32)] = 12,
    ppr: Annotated[float, Query(ge=0.0, le=1.0)] = 1.0,
    superflex: bool = False,
    position: Literal["QB", "RB", "WR", "TE"] | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ValuesResponse:
    """Players ranked by value (expected points over replacement) for a league format."""
    fmt = league_format(teams=teams, ppr=ppr, superflex=superflex)
    result = values_or_503(db, fmt)
    ranked = sorted(result.values.values(), key=lambda value: value.overall_rank)
    if position is not None:
        ranked = [value for value in ranked if value.position == position]
    page = ranked[offset : offset + limit]
    return ValuesResponse(
        snapshot_date=result.snapshot_date,
        season=result.season,
        from_week=result.from_week,
        through_week=result.through_week,
        league_format=format_out(fmt),
        total=len(ranked),
        players=[player_value_out(result, v.player_id, result.players[v.player_id]) for v in page],
    )
