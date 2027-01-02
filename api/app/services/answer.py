"""Pick the method that can answer a trade, and answer it (see `app.valuation.answer`)."""

from collections.abc import Mapping, Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Player, PlayerOutlookRow
from app.schemas.answer import PlayerWorthOut, TradeAnswerOut
from app.services.values import ValuesResult
from app.valuation.answer import BackupReason, backup_answer, model_answer
from app.valuation.formats import VALUED_POSITIONS
from app.valuation.outcome import OUTCOME_LAST_WEEK, PlayerOutlook, replacement_per_game
from app.valuation.trade import TradeEvaluation

# Sleeper's designations that mean missing weeks, not just the next game.
LONG_ABSENCES = frozenset({"IR", "PUP", "NFI", "Sus", "COV", "DNR"})
# Predictions are made once a week. A player on one of those lists whom the model still expects
# in most of his games went on it afterwards, so the prediction is out of date.
STALE_GAMES_SHARE = 0.5


def load_outlooks(session: Session, season: int, week: int) -> dict[str, PlayerOutlook]:
    """Every stored prediction for one week, by player id."""
    return {
        row.player_id: PlayerOutlook(
            position=row.position,
            standard_points=row.standard_points,
            receptions=row.receptions,
            games_share=row.games_share,
            games_left=row.games_left,
            spread=row.spread,
        )
        for row in session.scalars(
            select(PlayerOutlookRow).where(
                PlayerOutlookRow.season == season, PlayerOutlookRow.week == week
            )
        )
    }


def trade_answer(
    session: Session,
    result: ValuesResult,
    evaluation: TradeEvaluation,
    values: Mapping[str, float],
    *,
    is_today: bool = True,
) -> TradeAnswerOut | None:
    """The answer for a trade already valued as `evaluation`; None while one side is empty.

    `is_today` is False for a past week, where a player's current injury status says nothing.
    """
    receives_a, receives_b = evaluation.side_a.player_ids, evaluation.side_b.player_ids
    if not receives_a or not receives_b:
        return None
    traded = [*receives_a, *receives_b]
    rows = {
        row.player_id: row
        for row in session.scalars(select(Player).where(Player.player_id.in_(traded)))
    }
    not_counted = [
        pid for pid in traded if pid not in rows or rows[pid].position not in VALUED_POSITIONS
    ]
    outlooks = load_outlooks(session, result.season, result.from_week)
    reason, because = _why_backup(
        [pid for pid in traded if pid not in not_counted], outlooks, rows, is_today=is_today
    )
    answer = (
        model_answer(
            receives_a,
            receives_b,
            outlooks,
            replacement_per_game(outlooks, result.fmt),
            ppr=result.fmt.ppr,
        )
        if reason is None
        else backup_answer(evaluation, values)
    )
    return TradeAnswerOut(
        winner=answer.winner,
        confidence=None if answer.confidence is None else round(answer.confidence, 4),
        method="model" if reason is None else "backup",
        backup_reason=reason,
        backup_player_ids=because,
        value_a=round(answer.value_a, 2),
        value_b=round(answer.value_b, 2),
        players=[
            PlayerWorthOut(player_id=pid, value=round(answer.player_values[pid], 2))
            for pid in traded
        ],
        hinges_on=list(answer.hinges_on),
        not_counted=not_counted,
        season=result.season,
        from_week=result.from_week,
        through_week=OUTCOME_LAST_WEEK if reason is None else result.through_week,
    )


def _why_backup(
    counted: Sequence[str],
    outlooks: Mapping[str, PlayerOutlook],
    rows: Mapping[str, Player],
    *,
    is_today: bool,
) -> tuple[BackupReason | None, list[str]]:
    """Why the trained model can't answer, and the players behind it; (None, []) if it can."""
    if not outlooks:
        return "week_not_covered", []
    missing = [pid for pid in counted if pid not in outlooks]
    if missing:
        return "player_not_covered", missing
    hurt = [
        pid
        for pid in counted
        if is_today
        and rows[pid].injury_status in LONG_ABSENCES
        and outlooks[pid].games_share > STALE_GAMES_SHARE
    ]
    return ("injured_since", hurt) if hurt else (None, [])
