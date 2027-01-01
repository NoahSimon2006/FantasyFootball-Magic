"""The experimental outcome model's estimate for a trade, from stored predictions.

Predictions come from `python -m outcome_model publish`. This reads the rows for the same week
the v0 values start from, so the two answers on the page describe the same stretch of season.
"""

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import PlayerOutlookRow
from app.schemas.outcome import OutcomeEstimateOut
from app.valuation.formats import LeagueFormat
from app.valuation.outcome import (
    OUTCOME_LAST_WEEK,
    PlayerOutlook,
    estimate_outcome,
    replacement_per_game,
)


def outcome_estimate(
    session: Session,
    fmt: LeagueFormat,
    receives_a: Sequence[str],
    receives_b: Sequence[str],
    *,
    season: int,
    from_week: int,
) -> OutcomeEstimateOut:
    """The estimate, or the reason there isn't one. Never a guess for an unknown player."""
    rows = session.scalars(
        select(PlayerOutlookRow).where(
            PlayerOutlookRow.season == season, PlayerOutlookRow.week == from_week
        )
    ).all()
    outlooks = {
        row.player_id: PlayerOutlook(
            position=row.position,
            standard_points=row.standard_points,
            receptions=row.receptions,
            games_share=row.games_share,
            games_left=row.games_left,
            spread=row.spread,
        )
        for row in rows
    }
    missing = [pid for pid in [*receives_a, *receives_b] if pid not in outlooks]
    if not rows or missing:
        return OutcomeEstimateOut(
            state="players_not_covered" if rows else "no_data",
            missing_player_ids=missing if rows else [],
            season=season,
            from_week=from_week,
            through_week=OUTCOME_LAST_WEEK,
        )
    estimate = estimate_outcome(
        [outlooks[pid] for pid in receives_a],
        [outlooks[pid] for pid in receives_b],
        replacement_per_game(outlooks, fmt),
        ppr=fmt.ppr,
    )
    return OutcomeEstimateOut(
        state="estimated",
        win_probability_a=round(estimate.win_probability_a, 4),
        expected_a=round(estimate.expected_a, 2),
        expected_b=round(estimate.expected_b, 2),
        season=season,
        from_week=from_week,
        through_week=OUTCOME_LAST_WEEK,
        trained_through=rows[0].trained_through,
    )
