"""League lookups for the Sleeper league analyzer: Sleeper DTOs in, API schemas out.

Nothing here touches the database, and nothing about a user's leagues is stored: the only
copy of this data is the short-lived in-memory Sleeper cache.
"""

from app.schemas.leagues import LeagueKind, LeagueSummaryOut, UserLeaguesResponse
from app.schemas.values import LeagueFormatOut
from app.services.values import league_format
from app.sleeper.cached import CachedSleeperReader
from app.sleeper.models import SleeperLeague
from app.valuation.formats import LeagueFormat

# Sleeper's undocumented `settings.type`. Verified by the league-type table in
# `python -m app.ingest stats`; anything else is treated as unknown and refused.
_KINDS: dict[int, LeagueKind] = {0: "redraft", 1: "keeper", 2: "dynasty"}
_SUPPORTED_KINDS: frozenset[LeagueKind] = frozenset({"redraft", "keeper"})
_UNSUPPORTED_REASONS: dict[LeagueKind, str] = {
    "dynasty": "Dynasty leagues aren't supported: values are rest-of-season only.",
    "unknown": "This league type isn't supported: we can't tell how it values players.",
}


class SleeperUserNotFoundError(Exception):
    """Sleeper has no user with this username."""


def kind_of(settings_type: int | None) -> LeagueKind:
    return _KINDS.get(settings_type, "unknown") if settings_type is not None else "unknown"


def format_of(league: SleeperLeague) -> LeagueFormat:
    """The league's real starting slots and scoring.

    A league with no `roster_positions` (rare, but Sleeper doesn't promise it) falls back to
    the standard lineup, with a SUPER_FLEX slot when Sleeper flags it as superflex.
    """
    teams = max(league.total_rosters, 1)
    if league.roster_positions:
        return LeagueFormat.from_roster_positions(
            league.roster_positions, teams=teams, ppr=league.ppr
        )
    return league_format(teams=teams, ppr=league.ppr, superflex=league.is_superflex)


def summarize(league: SleeperLeague) -> LeagueSummaryOut:
    kind = kind_of(league.league_type)
    fmt = format_of(league)
    return LeagueSummaryOut(
        league_id=league.league_id,
        name=league.name or "Unnamed league",
        season=league.season,
        status=league.status,
        league_format=LeagueFormatOut(teams=fmt.teams, ppr=fmt.ppr, superflex=fmt.is_superflex),
        kind=kind,
        supported=kind in _SUPPORTED_KINDS,
        unsupported_reason=_UNSUPPORTED_REASONS.get(kind),
    )


def user_leagues(
    reader: CachedSleeperReader, username: str, season: int | None
) -> UserLeaguesResponse:
    """A user's leagues for `season` (the NFL state's season by default), supported ones first.

    Raises SleeperUserNotFoundError for an unknown username; Sleeper failures propagate as
    `SleeperError` for the router to turn into a 502.
    """
    user = reader.get_user(username)
    if user is None:
        raise SleeperUserNotFoundError
    if season is None:
        season = reader.get_nfl_state().season
    leagues = sorted(
        (summarize(league) for league in reader.get_user_leagues(user.user_id, season)),
        key=lambda summary: (not summary.supported, summary.name.casefold(), summary.league_id),
    )
    return UserLeaguesResponse(user_id=user.user_id, season=season, leagues=leagues)
