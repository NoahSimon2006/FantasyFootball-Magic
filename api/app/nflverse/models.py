"""The rows we read from nflverse's public CSV files, parsed at the edge.

nflverse (https://github.com/nflverse/nflverse-data) publishes NFL data as CSV files under
CC-BY-4.0: free to use with credit. Its players carry a "gsis" id, the NFL's own; only the
roster file also knows the Sleeper id, so that file is our bridge between the two.

A CSV cell is always text and a missing value is an empty string, so blanks become None here.
"""

from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, BeforeValidator, Field

# Sleeper's code for a team where nflverse's differs.
TEAM_CODES = {"LA": "LAR"}
NOT_INJURY_PREFIX = "Not injury related"


def _blank_to_none(value: object) -> object:
    return None if isinstance(value, str) and not value.strip() else value


def _sleeper_team(value: object) -> object:
    return TEAM_CODES.get(value, value) if isinstance(value, str) else value


OptionalText = Annotated[str | None, BeforeValidator(_blank_to_none)]
RequiredText = Annotated[str, Field(min_length=1)]
Team = Annotated[str, BeforeValidator(_sleeper_team), Field(min_length=2, max_length=3)]


class PracticeStatus(StrEnum):
    """nflverse's wording. A wording we don't know fails the parse, so it can't be misread."""

    FULL = "Full Participation in Practice"
    LIMITED = "Limited Participation in Practice"
    DID_NOT_PARTICIPATE = "Did Not Participate In Practice"


class InjuryReportRow(BaseModel):
    """One player on one team's injury report for one week."""

    season: int
    season_type: str  # "REG" or "POST"
    week: int
    team: Team
    gsis_id: RequiredText
    full_name: RequiredText
    position: OptionalText
    report_primary_injury: OptionalText
    report_secondary_injury: OptionalText
    report_status: OptionalText  # the game status: Questionable, Doubtful, Out
    practice_primary_injury: OptionalText
    practice_secondary_injury: OptionalText
    practice_status: Annotated[PracticeStatus | None, BeforeValidator(_blank_to_none)]

    def _listed_reasons(self) -> list[str]:
        """The game report's reasons, or the practice report's when it gives none."""
        game = (self.report_primary_injury, self.report_secondary_injury)
        practice = (self.practice_primary_injury, self.practice_secondary_injury)
        return [r for r in game if r] or [r for r in practice if r]

    @property
    def injury(self) -> str | None:
        """ "Ankle" or "Ankle, Knee". None when no injury is named."""
        parts = [r for r in self._listed_reasons() if not r.startswith(NOT_INJURY_PREFIX)]
        return ", ".join(parts) or None

    @property
    def non_injury_reason(self) -> str | None:
        """Why a player with no injury is listed, e.g. "resting player"."""
        if self.injury is not None:
            return None
        for reason in self._listed_reasons():
            return reason.removeprefix(NOT_INJURY_PREFIX).strip(" -") or "other"
        return None


class RosterRow(BaseModel):
    gsis_id: OptionalText
    sleeper_id: OptionalText


class PlayerWeekRow(BaseModel):
    """One player's passing, rushing and receiving chances in one game."""

    season: int
    season_type: str
    week: int
    team: Team
    player_id: RequiredText  # the gsis id, under another name in this file
    player_display_name: RequiredText
    position: OptionalText
    attempts: int
    carries: int
    targets: int
