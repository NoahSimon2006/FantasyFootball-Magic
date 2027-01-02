"""The trade page's one answer: who is winning, by how much, and how sure we are."""

from typing import Literal

from pydantic import BaseModel


class PlayerWorthOut(BaseModel):
    player_id: str
    value: float  # points above a free agent over the weeks covered; 0 if `not_counted`


class TradeAnswerOut(BaseModel):
    """`winner` is the team that receives more value. None only when both sides are equal."""

    winner: Literal["a", "b"] | None
    confidence: float | None  # 0.5 to 1. None = this method's percentages aren't tested
    # model: the trained model. backup: the projections verdict, when the model can't answer.
    method: Literal["model", "backup"]
    backup_reason: Literal["week_not_covered", "player_not_covered", "injured_since"] | None
    backup_player_ids: list[str]  # who caused the backup, for the last two reasons
    value_a: float
    value_b: float
    players: list[PlayerWorthOut]  # what A receives, then what B receives
    # Players on the winning side without whom the answer would flip to the other side.
    hinges_on: list[str]
    not_counted: list[str]  # kickers, defenses and other positions no method values
    season: int
    from_week: int
    through_week: int
