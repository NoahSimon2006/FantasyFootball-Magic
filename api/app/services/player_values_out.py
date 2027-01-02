"""One valued player as the API shows them: overall value, this week, and results so far."""

from app.db.models import Player
from app.schemas.values import PlayerValueOut, SeasonFormOut, ThisWeekOut
from app.services.values import ValuesResult
from app.valuation.projection_values import points_for_format


def player_value_out(
    result: ValuesResult, player_id: str, player: Player | None, *, unknown_position: str = ""
) -> PlayerValueOut:
    """Display fields for any Sleeper id. No projection means worth 0, not an error."""
    value = result.values.get(player_id)
    team = player.team if player else None
    return PlayerValueOut(
        player_id=player_id,
        name=player.full_name if player else f"Unknown player {player_id}",
        position=(player.position if player else None) or unknown_position,
        team=team,
        ros_points=round(value.ros_points, 2) if value else 0.0,
        value=round(value.value, 2) if value else 0.0,
        overall_rank=value.overall_rank if value else None,
        position_rank=value.position_rank if value else None,
        this_week=_this_week(result, player_id, team),
        form=_form(result, player_id),
    )


def _this_week(result: ValuesResult, player_id: str, team: str | None) -> ThisWeekOut:
    snapshot = result.snapshot
    week = snapshot.current_week
    projection = snapshot.this_week.get(player_id)
    if projection is not None:
        return ThisWeekOut(
            week=week,
            status="projected",
            points=round(points_for_format(projection, result.fmt.ppr), 2),
            opponent=snapshot.opponents.get(player_id),
        )
    # Without a stored schedule we can't tell a bye from a player who just isn't projected.
    on_bye = bool(snapshot.teams_playing) and team is not None
    on_bye = on_bye and team not in snapshot.teams_playing
    return ThisWeekOut(
        week=week, status="bye" if on_bye else "not_projected", points=0.0, opponent=None
    )


def _form(result: ValuesResult, player_id: str) -> SeasonFormOut | None:
    snapshot = result.snapshot
    points = snapshot.form.get(player_id) or snapshot.last_season.get(player_id)
    if points is None:
        return None
    return SeasonFormOut(
        season=points.season,
        games=points.games,
        points_per_game=round(points.per_game(result.fmt.ppr), 2),
    )
