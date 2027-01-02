from datetime import date
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.answer import TradeAnswerOut
from app.schemas.outcome import OutcomeEstimateOut
from app.schemas.player_context import PlayerContextOut
from app.schemas.values import LeagueFormatOut, PlayerValueOut

MAX_PLAYERS_PER_SIDE = 10

# Sleeper ids are digits ("9493") or, for a team defense, its code ("DEN"). Anything else is
# refused here, before it can reach Postgres (which errors on a NUL character). The classes
# are spelled out because \d and \w also match non-ASCII digits and letters.
PlayerId = Annotated[str, Field(pattern=r"^[A-Za-z0-9]{1,20}$")]


class TradeEvaluateRequest(BaseModel):
    """What each team RECEIVES, plus the league format to value it in."""

    # A misspelled field must be an error: ignored, it would silently change the answer.
    model_config = ConfigDict(extra="forbid")

    receives_a: list[PlayerId] = Field(max_length=MAX_PLAYERS_PER_SIDE)
    receives_b: list[PlayerId] = Field(max_length=MAX_PLAYERS_PER_SIDE)
    teams: int = Field(default=12, ge=2, le=32)
    ppr: float = Field(default=1.0, ge=0.0, le=1.0)
    superflex: bool = False
    # Answer as of the midseason week `GET /trades/replay` names, from what was known then.
    replay: bool = False

    @model_validator(mode="after")
    def _a_real_trade(self) -> Self:
        if not self.receives_a or not self.receives_b:
            raise ValueError("each team must receive at least one player")
        for side in (self.receives_a, self.receives_b):
            if len(set(side)) != len(side):
                raise ValueError("a player is listed twice on the same side")
        both = sorted(set(self.receives_a) & set(self.receives_b))
        if both:
            raise ValueError(f"player(s) on both sides of the trade: {', '.join(both)}")
        return self


class TradeSideOut(BaseModel):
    players: list[PlayerValueOut]
    raw_total: float  # plain sum of player values
    adjusted_total: float  # after the depth discount; this decides the verdict


class DriverOut(BaseModel):
    """One reason behind a verdict, with its number. The UI renders these as evidence chips
    and the AI advisor receives the same list, so both always tell the same story."""

    # lineup_change / roster_drop only appear on in-league trades (/sleeper/leagues/.../trades).
    kind: Literal["value_gap", "depth_adjustment", "lineup_change", "roster_drop"]
    side: Literal["a", "b"] | None  # which team it favors or applies to; None when even
    amount: float  # value points; projected points per week for lineup_change
    label: str  # plain-English sentence for display


class TradeEvaluationResponse(BaseModel):
    side_a: TradeSideOut  # what team A receives
    side_b: TradeSideOut  # what team B receives
    verdict: Literal["a", "b", "even"]  # which team receives more value
    # The answer the page shows: who is winning and how sure. None while a side is empty. The
    # verdict below is the projections' own, and decides only when `answer.method` is "backup".
    answer: TradeAnswerOut | None
    margin: float  # gap in adjusted value points
    margin_share: float  # gap as a share of the larger side, 0 to 1
    drivers: list[DriverOut]
    # Facts to weigh next to the verdict. Kept out of `drivers` because they moved nothing:
    # the projections may or may not already reflect them.
    player_context: list[PlayerContextOut]
    # A second opinion from the experimental trained model. It never changes the verdict.
    outcome_estimate: OutcomeEstimateOut
    # How the values were computed: projections mixed with real results, with no trade-market
    # evidence yet. The field exists so the UI and advisor can say so honestly.
    method: Literal["projections_and_results_v1"]
    snapshot_date: date
    league_format: LeagueFormatOut


class ReplayOut(BaseModel):
    """The past week the calculator can go back to, when the trained model covers it."""

    available: bool
    season: int | None = None
    week: int | None = None
