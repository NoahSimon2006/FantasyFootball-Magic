"""Checked facts about the players in a trade. Context only: none of it changes a value."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class InjuryReportOut(BaseModel):
    """What the newest weekly injury report says. Absence is spelled out, never "healthy"."""

    # listed: on it. not_listed: the team reported, without this player. no_report: nothing
    # from this team for `week` (not posted yet, or a bye). no_team: a free agent. no_data: no
    # injury reports loaded at all.
    state: Literal["listed", "not_listed", "no_report", "no_team", "no_data"]
    season: int | None = None
    week: int | None = None
    injury: str | None = None
    non_injury_reason: Literal["rest", "other"] | None = None  # listed, but not for an injury
    practice_status: Literal["full", "limited", "did_not_participate"] | None = None
    game_status: str | None = None  # "Questionable", "Doubtful", "Out"
    published_at: datetime | None = None  # when nflverse published the file


class AvailabilityOut(BaseModel):
    """Two sources side by side, because they can disagree and each knows things the other
    doesn't: Sleeper has injured reserve, the weekly report has practice."""

    sleeper_status: str | None  # "IR", "Out", "Questionable", ...; None = no designation
    sleeper_body_part: str | None
    sleeper_as_of: datetime | None  # None in a replay: Sleeper only has today's statuses
    report: InjuryReportOut


class UsageOut(BaseModel):
    """A player's share of the team's chances, over the games he has a stat line in."""

    season: int
    through_week: int
    games: int
    teams: list[str]  # more than one after an in-season move, oldest first
    targets: int
    target_share: float  # 0 to 1
    target_share_last_4: float | None  # None until there are more than 4 games
    carries: int | None  # running backs only, like the two shares below
    carry_share: float | None
    carry_share_last_4: float | None


class TeammateOut(BaseModel):
    """Someone this player's production depends on, or competes with."""

    role: Literal["starting_qb", "most_pass_attempts", "target_leader", "next_rusher"]
    player_id: str
    name: str
    position: str
    amount: int  # this season, for this team: pass attempts, targets or carries, by role
    availability: AvailabilityOut


class PlayerContextOut(BaseModel):
    player_id: str
    availability: AvailabilityOut
    usage: UsageOut | None  # RB, WR and TE with a stat line this season
    supporting_cast: list[TeammateOut]
