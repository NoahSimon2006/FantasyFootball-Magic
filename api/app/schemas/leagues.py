"""Request/response models for the league analyzer (`/api/v1/sleeper/...`).

This module is the contract between the API worker and the web workers: change it only
together with a regenerated OpenAPI file. Everything about a Sleeper user's league (league
and manager names included) exists only in these responses and the short in-memory Sleeper
cache. Nothing here is ever written to the database.
"""

from datetime import date
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.players import PlayerRef
from app.schemas.trades import (
    MAX_PLAYERS_PER_SIDE,
    DriverOut,
    PlayerId,
    TradeEvaluationResponse,
)
from app.schemas.values import LeagueFormatOut, PlayerValueOut

LeagueKind = Literal["redraft", "keeper", "dynasty", "unknown"]
GradePosition = Literal["QB", "RB", "WR", "TE", "BENCH"]
NoticeCode = Literal[
    "KEEPER_LEAGUE",
    "BEST_BALL",
    "CUSTOM_SCORING",
    "TE_PREMIUM",
    "K_DEF_NOT_VALUED",
    "IDP_NOT_VALUED",
    "UNVALUED_PLAYERS",
    "SEASON_COMPLETE",
]


class LeagueSummaryOut(BaseModel):
    league_id: str
    name: str  # Sleeper's league name, display only
    season: int
    status: str  # pre_draft | drafting | in_season | complete
    league_format: LeagueFormatOut
    kind: LeagueKind
    supported: bool
    unsupported_reason: str | None  # plain-English reason when supported is False


class UserLeaguesResponse(BaseModel):
    user_id: str
    season: int
    leagues: list[LeagueSummaryOut]  # supported leagues first, then by name


class NoticeOut(BaseModel):
    code: NoticeCode
    message: str


class GradeOut(BaseModel):
    """A team's standing in one position group, relative to the rest of ITS league.

    Shown as "3rd of 12" (`rank`, `of`) or "T-3rd" when `tied`. `z` only drives heatmap
    shading; the headline is always the rank.
    """

    position: GradePosition
    score: float  # starters' points over replacement per week (BENCH: trade value)
    rank: int  # 1 = best in the league; tied teams share a rank
    tied: bool
    of: int  # teams in the league
    z: float
    league_median: float


class RosterPlayerOut(BaseModel):
    player: PlayerValueOut
    age: int | None
    role: Literal["starter", "bench", "reserve"]  # in this week's best lineup
    start_share: float  # share of the remaining weeks he starts, 0..1
    lineup_cost: float  # points per week the lineup loses without him
    valued: bool  # False for K/DEF/IDP and ids we have no projection for (never an error)


class TeamOut(BaseModel):
    roster_id: int
    owner_id: str | None
    manager: str  # Sleeper display name, or "Team 7" when the roster has no owner
    team_name: str | None
    wins: int
    losses: int
    ties: int
    points_for: float
    max_points_for: float | None
    lineup_points_per_week: float  # the power score: projected best-lineup points per week
    power_rank: int
    roster_value: float  # sum of v0 player values: the naive baseline, shown not ranked on
    value_weighted_age: float | None
    grades: list[GradeOut]  # QB, RB, WR, TE, BENCH
    needs: list[str]  # positions where one more starter helps most, best first
    surplus: list[str]  # player ids worth more on the market than in this lineup
    players: list[RosterPlayerOut]


class LeagueAnalysisResponse(BaseModel):
    league: LeagueSummaryOut
    method: Literal["projections_and_results_v1"]
    snapshot_date: date
    from_week: int
    through_week: int
    notices: list[NoticeOut]
    teams: list[TeamOut]  # in power_rank order


class TradeSuggestionOut(BaseModel):
    partner_roster_id: int
    partner_manager: str
    give: list[PlayerRef]
    get: list[PlayerRef]
    my_lineup_change: float  # points per week
    partner_lineup_change: float
    value_gap: float  # market value received minus given, in value points
    drivers: list[DriverOut]


class TradeTargetsResponse(BaseModel):
    roster_id: int
    snapshot_date: date
    searched: int  # trades examined, so the UI can say "checked 2,184 trades"
    suggestions: list[TradeSuggestionOut]


class WaiverPickupOut(BaseModel):
    player: PlayerValueOut
    lineup_gain: float  # points per week added to this team's lineup
    drop: PlayerRef | None  # who to drop if the roster is full


class WaiverResponse(BaseModel):
    roster_id: int
    snapshot_date: date
    pickups: list[WaiverPickupOut]


class LeagueTradeRequest(BaseModel):
    """A trade between two rosters of one league: what each side receives. `roster_a` is the
    team asking ("your" lineup in the drivers), `roster_b` its trade partner. One side may be
    empty (giving a player away): the lineup changes still answer a real question."""

    model_config = ConfigDict(extra="forbid")  # a misspelled field is an error, not ignored

    roster_a: int = Field(ge=1)
    roster_b: int = Field(ge=1)
    receives_a: list[PlayerId] = Field(max_length=MAX_PLAYERS_PER_SIDE)  # must all be on roster_b
    receives_b: list[PlayerId] = Field(max_length=MAX_PLAYERS_PER_SIDE)  # must all be on roster_a

    @model_validator(mode="after")
    def _a_real_trade(self) -> Self:
        if self.roster_a == self.roster_b:
            raise ValueError("a team can't trade with itself")
        if not self.receives_a and not self.receives_b:
            raise ValueError("the trade has no players")
        for side in (self.receives_a, self.receives_b):
            if len(set(side)) != len(side):
                raise ValueError("a player is listed twice on the same side")
        both = sorted(set(self.receives_a) & set(self.receives_b))
        if both:
            raise ValueError(f"player(s) on both sides of the trade: {', '.join(both)}")
        return self


class RankChangeOut(BaseModel):
    """A team's rank in its league before and after a trade. OVERALL ranks lineup points."""

    position: Literal["OVERALL", "QB", "RB", "WR", "TE", "BENCH"]
    before: int  # 1 = best; tied teams share a rank
    before_tied: bool
    after: int
    after_tied: bool
    of: int


class LineupPlayerOut(PlayerRef):
    points: float  # projected, in an average week he plays


class LineupSeatOut(BaseModel):
    """One starting spot, before and after the trade. None is a spot nobody can fill."""

    slot: str  # QB, RB, WR, TE, FLEX, SUPER_FLEX, WRRB_FLEX or REC_FLEX
    before: LineupPlayerOut | None
    after: LineupPlayerOut | None


class LineupImpactOut(BaseModel):
    roster_id: int
    before: float  # lineup points per week
    after: float
    change: float
    by_position: dict[str, float]  # change per position group (QB, RB, WR, TE)
    # Players the team must cut to get back under the roster limit, in the order they are
    # cut; empty when nobody is. A list, since taking in three players for one forces two.
    dropped: list[PlayerRef]
    ranks: list[RankChangeOut]  # OVERALL, QB, RB, WR, TE, BENCH
    # Who starts in a normal week, with everyone playing. `before`/`after` above average every
    # week left, byes included, so they don't equal the sum of these.
    seats: list[LineupSeatOut]


class LeagueTradeResponse(BaseModel):
    """The market verdict (same fields as the calculator) plus each team's lineup change."""

    market: TradeEvaluationResponse
    lineup_a: LineupImpactOut
    lineup_b: LineupImpactOut
