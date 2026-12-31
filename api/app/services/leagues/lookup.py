"""A user's Sleeper leagues, what each league's settings mean for us, and why we refuse some."""

from app.schemas.leagues import (
    LeagueKind,
    LeagueSummaryOut,
    UserLeaguesResponse,
)
from app.schemas.values import LeagueFormatOut
from app.services.values import (
    league_format,
)
from app.sleeper.cached import CachedSleeperReader
from app.sleeper.models import SleeperLeague
from app.valuation.formats import LeagueFormat
from app.valuation.scoring import league_kind

SUPPORTED_KINDS: frozenset[LeagueKind] = frozenset({"redraft", "keeper"})
UNSUPPORTED_REASONS: dict[LeagueKind, str] = {
    "dynasty": "Dynasty leagues aren't supported: values are rest-of-season only.",
    "unknown": "This league type isn't supported: we can't tell how it values players.",
}


class SleeperUserNotFoundError(Exception):
    """Sleeper has no user with this username."""


class LeagueAnalysisError(Exception):
    """A league that can't be analyzed, for a reason the person should be told.

    `code` is the API error code; the router decides the HTTP status. The message is plain
    English and never contains a username, user id or manager name.
    """

    code = "LEAGUE_ANALYSIS_FAILED"


class LeagueNotFoundError(LeagueAnalysisError):
    """Sleeper answered `null`: the league doesn't exist (or isn't readable, same thing)."""

    code = "LEAGUE_NOT_FOUND"


class LeagueNotSupportedError(LeagueAnalysisError):
    """Dynasty or an unrecognized league type."""

    code = "LEAGUE_NOT_SUPPORTED"


class LeagueSeasonNotCurrentError(LeagueAnalysisError):
    """The league's season isn't the season our projections cover."""

    code = "LEAGUE_SEASON_NOT_CURRENT"


class LeagueNotDraftedError(LeagueAnalysisError):
    """The draft hasn't finished, so there are no rosters to compare."""

    code = "LEAGUE_NOT_DRAFTED"


class RosterNotFoundError(LeagueAnalysisError):
    """The league has no roster with this id."""

    code = "ROSTER_NOT_FOUND"


class PlayerNotOnRosterError(LeagueAnalysisError):
    """A trade sends a player the sending team doesn't have."""

    code = "PLAYER_NOT_ON_ROSTER"


def kind_of(settings_type: int | None) -> LeagueKind:
    return league_kind(settings_type)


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
        supported=kind in SUPPORTED_KINDS,
        unsupported_reason=UNSUPPORTED_REASONS.get(kind),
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
