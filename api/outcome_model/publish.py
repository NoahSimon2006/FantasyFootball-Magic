"""Store a season's predictions in `player_outlooks`, the only thing the API reads."""

from datetime import UTC, datetime

import pandas as pd
from sqlalchemy import delete, insert
from sqlalchemy.orm import Session

from app.db.models import PlayerOutlookRow
from outcome_model.evaluate import outlook_of
from outcome_model.features import SeasonFiles


def publish(
    session: Session, files: SeasonFiles, predicted: pd.DataFrame, *, trained_through: int
) -> int:
    """Replace the season's predictions in the caller's transaction; returns rows stored."""
    sleeper = {gsis: player_id for player_id, gsis in files.sleeper_ids().items()}
    now = datetime.now(UTC)
    rows = []
    for row in predicted.itertuples():
        player_id = sleeper.get(str(row.player))
        if player_id is None:
            continue
        outlook = outlook_of(row)
        rows.append(
            {
                "season": files.season,
                "week": int(str(row.week)),
                "player_id": player_id,
                "position": outlook.position,
                "standard_points": outlook.standard_points,
                "receptions": outlook.receptions,
                "games_share": outlook.games_share,
                "games_left": outlook.games_left,
                "spread": outlook.spread,
                "trained_through": trained_through,
                "created_at": now,
            }
        )
    if not rows:
        raise ValueError(f"no predictions for {files.season}; keeping the stored ones")
    session.execute(delete(PlayerOutlookRow).where(PlayerOutlookRow.season == files.season))
    session.execute(insert(PlayerOutlookRow), rows)
    return len(rows)
