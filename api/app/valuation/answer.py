"""One answer to "who is winning this trade?", and how sure we are.

Everything on the trade page (the arrow, the confidence under it, the full evaluation) reads
this one answer, so no two parts of the page can disagree about who is ahead.

The trained model gives it whenever it can: on 2,920 real 2026 trades it named the right side
62.1% of the time, against 57.7% for the projections verdict. When it can't (see
`BackupReason`) the projections verdict answers instead, without a confidence, because its
percentages were only ever checked midseason.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

from app.valuation.outcome import PlayerOutlook, estimate_outcome, expected_value
from app.valuation.trade import TradeEvaluation

Winner = Literal["a", "b"]
# week_not_covered: no predictions for this week (the model covers weeks 2 to 16).
# player_not_covered: a QB, RB, WR or TE it has no prediction for.
# injured_since: a player went on a long-term list after the predictions were made.
BackupReason = Literal["week_not_covered", "player_not_covered", "injured_since"]


@dataclass(frozen=True)
class TradeAnswer:
    """`winner` is the team that RECEIVES more value; None only when the sides are equal."""

    winner: Winner | None
    confidence: float | None  # chance the winner really gets more, 0.5 to 1; None = untested
    value_a: float  # points above a free agent in what A receives, rest of the season
    value_b: float
    player_values: dict[str, float]


def _winner(value_a: float, value_b: float) -> Winner | None:
    if value_a == value_b:
        return None
    return "a" if value_a > value_b else "b"


def model_answer(
    receives_a: Sequence[str],
    receives_b: Sequence[str],
    outlooks: Mapping[str, PlayerOutlook],
    replacement: Mapping[str, float],
    *,
    ppr: float,
) -> TradeAnswer:
    """The trained model's answer. Players without an outlook (kickers, defenses) count as 0,
    so the caller must already have refused any player that is missing for another reason."""
    a = [outlooks[pid] for pid in receives_a if pid in outlooks]
    b = [outlooks[pid] for pid in receives_b if pid in outlooks]
    estimate = estimate_outcome(a, b, replacement, ppr=ppr)
    winner = _winner(estimate.expected_a, estimate.expected_b)
    chance_a = estimate.win_probability_a
    return TradeAnswer(
        winner=winner,
        confidence=None if winner is None else max(chance_a, 1.0 - chance_a),
        value_a=estimate.expected_a,
        value_b=estimate.expected_b,
        player_values={
            pid: expected_value(outlooks[pid], replacement, ppr=ppr) if pid in outlooks else 0.0
            for pid in [*receives_a, *receives_b]
        },
    )


def backup_answer(evaluation: TradeEvaluation, values: Mapping[str, float]) -> TradeAnswer:
    """The projections verdict's answer. It always names the side that is ahead, even inside
    the 5% band the verdict calls "even": the page promises a side, and says it's a guess."""
    a, b = evaluation.side_a, evaluation.side_b
    return TradeAnswer(
        winner=_winner(a.adjusted_total, b.adjusted_total),
        confidence=None,
        value_a=a.adjusted_total,
        value_b=b.adjusted_total,
        player_values={pid: values[pid] for pid in [*a.player_ids, *b.player_ids]},
    )
