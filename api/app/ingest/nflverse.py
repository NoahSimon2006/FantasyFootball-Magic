"""Load nflverse's injury reports and weekly usage into our tables, under Sleeper's ids.

Each run replaces the season's rows with what the file says now, in the caller's transaction.
Replacing, rather than upserting, is what removes a player whom a corrected report no longer
lists. If anything fails, the transaction rolls back and the last good data stays.

Players we can't match to a Sleeper id are kept with `player_id` NULL: a team's totals need
every target, and "has this team posted a report?" needs every listed player.
"""

import logging
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import delete, func, insert, select
from sqlalchemy.orm import Session

from app.db.models import InjuryReport, Player, PlayerWeekUsage
from app.nflverse.client import NflverseClient, NflverseError

logger = logging.getLogger(__name__)

REGULAR_SEASON = "REG"
# Who the match rate is measured on, and whose quiet games are still worth a row.
SKILL_POSITIONS = frozenset({"QB", "RB", "WR", "TE"})


@dataclass(frozen=True)
class NflverseStats:
    season: int
    through_week: int
    rows: int
    skill_players: int
    unmatched: tuple[str, ...]  # names of skill players with no Sleeper id
    updated_at: datetime | None

    def __str__(self) -> str:
        matched = self.skill_players - len(self.unmatched)
        published = f"{self.updated_at:%Y-%m-%d %H:%M} UTC" if self.updated_at else "unknown"
        return (
            f"{self.season} through week {self.through_week}: {self.rows:,} rows, "
            f"{matched} of {self.skill_players} QB/RB/WR/TE matched to Sleeper, "
            f"file published {published}"
        )


def ingest_injuries(session: Session, client: NflverseClient, *, season: int) -> NflverseStats:
    """Replace `season`'s injury reports. Every position is stored, not just fantasy ones."""
    file = client.get_injuries(season)
    reports = [row for row in file.rows if row.season_type == REGULAR_SEASON]
    sleeper_ids = _sleeper_ids(session, client, season)
    rows: list[dict[str, object]] = [
        {
            "season": row.season,
            "week": row.week,
            "gsis_id": row.gsis_id,
            "player_id": sleeper_ids.get(row.gsis_id),
            "full_name": row.full_name,
            "team": row.team,
            "injury": row.injury,
            "non_injury_reason": row.non_injury_reason,
            "practice_status": row.practice_status.name.lower() if row.practice_status else None,
            "game_status": row.report_status,
            "source_updated_at": file.updated_at,
        }
        for row in reports
    ]
    through_week = _replace_season(
        session, InjuryReport, season, rows, {row.week for row in reports}
    )
    skill = {row.gsis_id: row.full_name for row in reports if row.position in SKILL_POSITIONS}
    return _stats(season, through_week, len(rows), skill, sleeper_ids, file.updated_at)


def ingest_usage(session: Session, client: NflverseClient, *, season: int) -> NflverseStats:
    """Replace `season`'s weekly pass attempts, carries and targets.

    A skill player's game with no chances is kept as a row of zeros, because "no targets" and
    "didn't play" are different facts.
    """
    file = client.get_player_weeks(season)
    games = [
        row
        for row in file.rows
        if row.season_type == REGULAR_SEASON
        and (row.position in SKILL_POSITIONS or row.attempts or row.carries or row.targets)
    ]
    sleeper_ids = _sleeper_ids(session, client, season)
    rows: list[dict[str, object]] = [
        {
            "season": row.season,
            "week": row.week,
            "gsis_id": row.player_id,
            "player_id": sleeper_ids.get(row.player_id),
            "full_name": row.player_display_name,
            "team": row.team,
            "pass_attempts": row.attempts,
            "carries": row.carries,
            "targets": row.targets,
            "source_updated_at": file.updated_at,
        }
        for row in games
    ]
    through_week = _replace_season(
        session, PlayerWeekUsage, season, rows, {row.week for row in games}
    )
    skill = {
        row.player_id: row.player_display_name for row in games if row.position in SKILL_POSITIONS
    }
    return _stats(season, through_week, len(rows), skill, sleeper_ids, file.updated_at)


def _sleeper_ids(session: Session, client: NflverseClient, season: int) -> dict[str, str]:
    """gsis id -> Sleeper id, for the players we have in our own `players` table."""
    known = set(session.scalars(select(Player.player_id)))
    return {
        row.gsis_id: row.sleeper_id
        for row in client.get_roster(season).rows
        if row.gsis_id and row.sleeper_id in known
    }


def _replace_season(
    session: Session,
    table: type[InjuryReport] | type[PlayerWeekUsage],
    season: int,
    rows: Sequence[dict[str, object]],
    weeks: Collection[int],
) -> int:
    """Swap in the new rows and return their newest week.

    Refuses a file that stops earlier than what is stored: that is a broken upload, and
    replacing good weeks with nothing would read as "nobody is hurt".
    """
    if not rows:
        raise NflverseError(f"nflverse has no regular-season rows for {season}")
    through_week = max(weeks)
    stored = session.scalar(select(func.max(table.week)).where(table.season == season))
    if stored is not None and through_week < stored:
        raise NflverseError(
            f"nflverse's {season} file stops at week {through_week} but week {stored} is already "
            "stored; keeping the stored data"
        )
    session.execute(delete(table).where(table.season == season))
    session.execute(insert(table), list(rows))
    return through_week


def _stats(
    season: int,
    through_week: int,
    rows: int,
    skill: dict[str, str],
    sleeper_ids: dict[str, str],
    updated_at: datetime | None,
) -> NflverseStats:
    unmatched = tuple(sorted(name for gsis, name in skill.items() if gsis not in sleeper_ids))
    if unmatched:
        logger.warning("No Sleeper id for %d player(s): %s", len(unmatched), ", ".join(unmatched))
    return NflverseStats(season, through_week, rows, len(skill), unmatched, updated_at)
