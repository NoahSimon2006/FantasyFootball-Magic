"""Store what players actually scored each week in `player_week_points`.

Each run replaces a week's rows with what Sleeper says now, because the NFL corrects stats for
days after a game. A week still being played is stored too; the value model only counts weeks
that are over.
"""

import logging
from collections.abc import Iterable
from itertools import batched

from sqlalchemy import delete, insert
from sqlalchemy.orm import Session

from app.db.models import PlayerWeekPoints
from app.sleeper.client import SleeperClient

logger = logging.getLogger(__name__)

ROWS_PER_STATEMENT = 1000


def ingest_results(
    session: Session, client: SleeperClient, *, season: int, weeks: Iterable[int]
) -> int:
    """Replace each week's results for `season`; return the rows written. Never commits.

    Only players who played are stored: a game with 0 points is evidence, a missed game isn't.
    A week Sleeper returns nothing for keeps the rows it had.
    """
    written = 0
    for week in weeks:
        # Keyed by player, so a duplicate in Sleeper's list can't break the insert.
        rows = {
            row.player_id: {
                "season": season,
                "week": week,
                "player_id": row.player_id,
                "game_date": row.game_date,
                "pts_ppr": row.pts_ppr,
                "pts_half_ppr": row.pts_half_ppr,
                "pts_std": row.pts_std,
            }
            for row in client.get_weekly_results(season, week)
            if row.played
        }
        if not rows:
            logger.warning("No results for %d week %d; keeping any stored rows", season, week)
            continue
        session.execute(
            delete(PlayerWeekPoints).where(
                PlayerWeekPoints.season == season, PlayerWeekPoints.week == week
            )
        )
        for batch in batched(rows.values(), ROWS_PER_STATEMENT, strict=False):
            session.execute(insert(PlayerWeekPoints), list(batch))
        written += len(rows)
    return written
