"""Compute player values from the latest projection snapshot and real results so far.

The I/O lives here; the math lives in `app.valuation` (pure), so the math stays testable
without a database and this layer stays thin.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.models import Player, PlayerWeekPoints, ProjectionSnapshot
from app.services.snapshot_cache import SnapshotCache
from app.valuation.calendar import LAST_FANTASY_WEEK, current_week
from app.valuation.form import SeasonPoints, blend
from app.valuation.formats import STANDARD_1QB, STANDARD_SUPERFLEX, LeagueFormat
from app.valuation.projection_values import (
    PlayerValue,
    WeeklyProjection,
    player_values,
    ros_points,
)
from app.valuation.trade import UnknownPlayerError


class ValuesUnavailableError(Exception):
    """No projections have been ingested yet, so there is nothing to value."""


def league_format(*, teams: int, ppr: float, superflex: bool) -> LeagueFormat:
    """Sleeper's standard lineup (plus a SUPER_FLEX slot when asked) for `teams` teams."""
    base = STANDARD_SUPERFLEX if superflex else STANDARD_1QB
    return LeagueFormat(teams=teams, ppr=ppr, slots=base.slots)


@dataclass(frozen=True)
class ValuesResult:
    snapshot_date: date
    season: int
    from_week: int
    through_week: int
    values: dict[str, PlayerValue]  # player_id -> value, valued positions only
    players: dict[str, Player]  # player_id -> player row (names, teams) for display
    fmt: LeagueFormat
    snapshot: "Snapshot"  # what the values were computed from: this week, season results


def utc_now() -> datetime:
    """The current time in UTC. Tests replace this to pin the clock."""
    return datetime.now(UTC)


def _nfl_today() -> date:
    """The NFL's calendar day. Twelve hours behind UTC, so a Monday night game that ends after
    midnight still belongs to Monday, and the week turns over on Tuesday morning in the US."""
    return (utc_now() - timedelta(hours=12)).date()


def latest_snapshot_date(session: Session) -> date:
    """The snapshot everything is valued from: the newest, unless VALUES_SNAPSHOT_DATE pins one.

    Every caller that doesn't name a date comes through here, so the pin covers values,
    trades, trending and leagues alike. A pinned day with no rows fails in `_read_snapshot`
    rather than quietly falling back to another day.
    """
    pinned = get_settings().values_snapshot_date
    if pinned is not None:
        return pinned
    snapshot_date: date | None = session.scalar(select(func.max(ProjectionSnapshot.snapshot_date)))
    if snapshot_date is None:
        raise ValuesUnavailableError("no projection snapshots yet; run the projections ingest")
    return snapshot_date


@dataclass(frozen=True)
class Snapshot:
    """One day's weekly projections, loaded once so several computations can share them.

    The league analyzer needs the same rows for player values and for week-by-week lineups.
    Snapshots are shared between requests (see `snapshot_cache`): treat them as read-only.
    """

    snapshot_date: date
    season: int
    current_week: int  # the first week not over yet (see `load_snapshot` for "yet")
    projections: list[WeeklyProjection]  # blended with real results: what values come from
    players: dict[str, Player]  # a row for every projected player we know
    this_week: dict[str, WeeklyProjection]  # Sleeper's own projection for the current week
    opponents: dict[str, str]  # player_id -> opponent in the current week
    teams_playing: frozenset[str]  # empty when the snapshot didn't store the schedule
    form: Mapping[str, SeasonPoints]  # this season's finished weeks; only players with a game
    last_season: Mapping[str, SeasonPoints]


_snapshots: SnapshotCache[Snapshot] = SnapshotCache()


def load_snapshot(session: Session, snapshot_date: date | None = None) -> Snapshot:
    """The weekly projections of one snapshot (the newest unless `snapshot_date` is given).

    The newest is read as of today, so the week moves on even if nobody has loaded fresh
    projections. A named or pinned day is read as of that day: results from after it would
    leak the future into what it said then.
    """
    pinned = get_settings().values_snapshot_date
    day = latest_snapshot_date(session) if snapshot_date is None else snapshot_date
    as_of = _nfl_today() if snapshot_date is None and pinned is None else day
    return _snapshots.get((day, as_of), lambda: _read_snapshot(session, day, as_of))


def _last_games(session: Session, season: int) -> dict[int, date]:
    """Week -> its last game played, for snapshots that didn't store the schedule."""
    return {
        week: last
        for week, last in session.execute(
            select(PlayerWeekPoints.week, func.max(PlayerWeekPoints.game_date))
            .where(PlayerWeekPoints.season == season)
            .group_by(PlayerWeekPoints.week)
        )
        if last is not None
    }


def _season_points(
    session: Session, season: int, before_week: int
) -> dict[int, dict[str, SeasonPoints]]:
    """Season -> player -> points so far: `season` before `before_week`, and all of the last."""
    table = PlayerWeekPoints
    points: dict[int, dict[str, SeasonPoints]] = {season: {}, season - 1: {}}
    for year, player_id, games, *sums in session.execute(
        select(
            table.season,
            table.player_id,
            func.count(),
            func.sum(table.pts_ppr),
            func.sum(table.pts_half_ppr),
            func.sum(table.pts_std),
        )
        .where(
            or_(
                and_(table.season == season, table.week < before_week),
                table.season == season - 1,
            )
        )
        .group_by(table.season, table.player_id)
    ):
        points[year][player_id] = SeasonPoints(year, games, *sums)
    return points


def _read_snapshot(session: Session, day: date, as_of: date) -> Snapshot:
    # Plain columns, not ORM objects: these rows are only copied into WeeklyProjection.
    rows = session.execute(
        select(
            ProjectionSnapshot.season,
            ProjectionSnapshot.player_id,
            ProjectionSnapshot.week,
            ProjectionSnapshot.pts_ppr,
            ProjectionSnapshot.pts_half_ppr,
            ProjectionSnapshot.pts_std,
            ProjectionSnapshot.opponent,
            ProjectionSnapshot.game_date,
        ).where(ProjectionSnapshot.snapshot_date == day)
    ).all()
    if not rows:
        raise ValuesUnavailableError(f"no projections in the {day} snapshot")
    season = max(row.season for row in rows)
    rows = [row for row in rows if row.season == season]
    projected = {row.player_id for row in rows}
    players = {
        player.player_id: player
        for player in session.scalars(select(Player).where(Player.player_id.in_(projected)))
    }
    if _snapshots.ttl > 0:
        # These rows outlive this request's session, so cut them loose from it: otherwise its
        # rollback could expire them while another request is reading them.
        for player in players.values():
            session.expunge(player)
    last_games = _last_games(session, season)
    for row in rows:
        if row.game_date is not None:
            last_games[row.week] = max(row.game_date, last_games.get(row.week, row.game_date))
    week = current_week({row.week for row in rows}, last_games, as_of)
    points = _season_points(session, season, week)
    form, last_season = points[season], points[season - 1]
    projections = [
        WeeklyProjection(
            player_id=row.player_id,
            week=row.week,
            pts_ppr=row.pts_ppr,
            pts_half_ppr=row.pts_half_ppr,
            pts_std=row.pts_std,
        )
        for row in rows
    ]
    opponents = {row.player_id: row.opponent for row in rows if row.week == week and row.opponent}
    return Snapshot(
        snapshot_date=day,
        season=season,
        current_week=week,
        projections=[
            blend(p, form.get(p.player_id), last_season.get(p.player_id)) for p in projections
        ],
        players=players,
        this_week={p.player_id: p for p in projections if p.week == week},
        opponents=opponents,
        teams_playing=frozenset(opponents.values()),
        form=form,
        last_season=last_season,
    )


def compute_values(
    session: Session,
    fmt: LeagueFormat,
    *,
    snapshot_date: date | None = None,
    from_week: int | None = None,
    snapshot: Snapshot | None = None,
) -> ValuesResult:
    """Values for every projected QB/RB/WR/TE under `fmt`.

    Uses the newest snapshot unless `snapshot_date` names another, or `snapshot` supplies one
    already loaded (it takes precedence). Weeks before the snapshot's current week don't
    count. Passing `from_week` values an older snapshot over the same remaining weeks as a
    newer one: without that, every player would seem to lose value between snapshots just
    because a week of games was used up.
    """
    if snapshot is None:
        snapshot = load_snapshot(session, snapshot_date)
    if from_week is None:
        from_week = snapshot.current_week
    totals = ros_points(
        snapshot.projections, ppr=fmt.ppr, from_week=from_week, through_week=LAST_FANTASY_WEEK
    )
    players = {pid: snapshot.players[pid] for pid in totals if pid in snapshot.players}
    positions = {player_id: player.position or "" for player_id, player in players.items()}
    return ValuesResult(
        snapshot_date=snapshot.snapshot_date,
        season=snapshot.season,
        from_week=from_week,
        through_week=LAST_FANTASY_WEEK,
        values=player_values(totals, positions, fmt),
        players=players,
        fmt=fmt,
        snapshot=snapshot,
    )


def players_for_trade(
    session: Session, result: ValuesResult, player_ids: list[str]
) -> tuple[dict[str, float], dict[str, Player]]:
    """Values and player rows for every id in a trade.

    A player we know but who has no projection (out for the season, a kicker) is worth 0:
    that's a real projection of nothing. An id that isn't a known player raises
    UnknownPlayerError instead, so a typo can never quietly count as a worthless player.
    """
    players = {pid: result.players[pid] for pid in player_ids if pid in result.players}
    missing = [pid for pid in player_ids if pid not in players]
    if missing:
        for player in session.scalars(select(Player).where(Player.player_id.in_(missing))):
            players[player.player_id] = player
    unknown = [pid for pid in player_ids if pid not in players]
    if unknown:
        raise UnknownPlayerError(unknown)
    values = {pid: result.values[pid].value if pid in result.values else 0.0 for pid in player_ids}
    return values, players
