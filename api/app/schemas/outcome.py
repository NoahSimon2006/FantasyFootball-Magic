"""The experimental outcome model's answer for one trade."""

from typing import Literal

from pydantic import BaseModel


class OutcomeEstimateOut(BaseModel):
    """Which side should get more out of the trade, from a model trained on past seasons.

    Experimental: it sits beside the verdict and never changes it. Without an estimate the
    numbers are None and `state` says why, so a gap never reads as a 50% chance.
    """

    # estimated: all numbers set. players_not_covered: a kicker, a defense, or a player the
    # model has no data on (see missing_player_ids). no_data: nothing is stored for this week.
    state: Literal["estimated", "players_not_covered", "no_data"]
    win_probability_a: float | None = None  # chance that what team A receives is worth more
    expected_a: float | None = None  # expected points above a free agent, over those weeks
    expected_b: float | None = None
    missing_player_ids: list[str] = []
    season: int
    from_week: int
    through_week: int
    trained_through: int | None = None  # the newest season the model learned from
