"""The Sleeper league analyzer: Sleeper data in, response schemas out.

- `lookup`: a user's leagues, league formats, and the reasons a league is refused
- `loading`: fetch one league and line up our projections for its rosters
- `analysis`: power ranks and position grades for every team
- `trades`: trade targets, waiver pickups and in-league trade evaluation

The database is read only for projections and player rows; nothing about a user's leagues is
ever written. The only copy of a league's data is the short-lived in-memory Sleeper cache.
The numbers come from `app.valuation` (pure); this package gathers inputs and shapes outputs.
Import from here, not from the submodules.
"""

from app.services.leagues.analysis import analyze_league
from app.services.leagues.lookup import (
    LeagueAnalysisError,
    LeagueNotDraftedError,
    LeagueNotFoundError,
    LeagueNotSupportedError,
    LeagueSeasonNotCurrentError,
    PlayerNotOnRosterError,
    RosterNotFoundError,
    SleeperUserNotFoundError,
    format_of,
    kind_of,
    summarize,
    user_leagues,
)
from app.services.leagues.trades import evaluate_in_league, team_targets, team_waivers

__all__ = [
    "LeagueAnalysisError",
    "LeagueNotDraftedError",
    "LeagueNotFoundError",
    "LeagueNotSupportedError",
    "LeagueSeasonNotCurrentError",
    "PlayerNotOnRosterError",
    "RosterNotFoundError",
    "SleeperUserNotFoundError",
    "analyze_league",
    "evaluate_in_league",
    "format_of",
    "kind_of",
    "summarize",
    "team_targets",
    "team_waivers",
    "user_leagues",
]
