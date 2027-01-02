from datetime import date
from typing import Literal

from pydantic import BaseModel


class LeagueFormatOut(BaseModel):
    teams: int
    ppr: float
    superflex: bool


class ThisWeekOut(BaseModel):
    """Sleeper's own projection for the current week. Shown beside the value, never added to it."""

    week: int
    # bye: their team has no game. not_projected: hurt, a backup, or a position we don't value.
    status: Literal["projected", "bye", "not_projected"]
    points: float
    opponent: str | None  # None when the schedule isn't known


class SeasonFormOut(BaseModel):
    """Real results: this season once they have played, otherwise last season."""

    season: int
    games: int
    points_per_game: float


class PlayerValueOut(BaseModel):
    player_id: str
    name: str
    position: str
    team: str | None
    ros_points: float  # expected rest-of-season points: projections mixed with real results
    value: float  # points over replacement level; 0 = waiver-level
    overall_rank: int | None  # None for players the model doesn't rank (e.g. no projection)
    position_rank: int | None
    this_week: ThisWeekOut
    form: SeasonFormOut | None  # None: no NFL game this season or last


class ValuesResponse(BaseModel):
    snapshot_date: date  # which day's projections these values come from
    season: int
    from_week: int
    through_week: int
    league_format: LeagueFormatOut
    total: int  # players matching the filters, before limit/offset
    players: list[PlayerValueOut]
