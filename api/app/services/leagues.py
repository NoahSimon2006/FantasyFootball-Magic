"""League lookups and analysis for the Sleeper league analyzer: Sleeper DTOs in, schemas out.

The database is read only for projections and player rows; nothing about a user's leagues is
ever written. The only copy of a league's data is the short-lived in-memory Sleeper cache.
The numbers come from `app.valuation` (pure); this module gathers inputs and shapes outputs.
"""

import statistics
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Player
from app.schemas.leagues import (
    GradeOut,
    GradePosition,
    LeagueAnalysisResponse,
    LeagueKind,
    LeagueSummaryOut,
    NoticeCode,
    NoticeOut,
    RosterPlayerOut,
    TeamOut,
    UserLeaguesResponse,
)
from app.schemas.values import LeagueFormatOut, PlayerValueOut
from app.services.values import (
    LAST_FANTASY_WEEK,
    Snapshot,
    ValuesResult,
    ValuesUnavailableError,
    compute_values,
    league_format,
    load_snapshot,
)
from app.sleeper.cached import CachedSleeperReader
from app.sleeper.models import SleeperLeague, SleeperRoster
from app.valuation.formats import LeagueFormat
from app.valuation.lineup import SeasonLineup, lineup_cost, season_lineup
from app.valuation.projection_values import points_for_format
from app.valuation.scoring import league_kind, scoring_notices
from app.valuation.team_strength import (
    bench_value,
    grade_league,
    group_points_over_replacement,
    league_median_starters,
    power_ranks,
    surplus_and_needs,
    value_weighted_age,
)

_SUPPORTED_KINDS: frozenset[LeagueKind] = frozenset({"redraft", "keeper"})
_UNSUPPORTED_REASONS: dict[LeagueKind, str] = {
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


# --- analysis ---------------------------------------------------------------------------

_GRADE_POSITIONS: tuple[GradePosition, ...] = ("QB", "RB", "WR", "TE", "BENCH")

_NOTICE_MESSAGES: dict[NoticeCode, str] = {
    "KEEPER_LEAGUE": (
        "Keeper league: values count only the rest of this season, so they ignore what a "
        "player is worth as a keeper."
    ),
    "BEST_BALL": (
        "Best ball league: lineups are set for you each week, which is how the power score "
        "already works, but start/sit advice doesn't apply."
    ),
    "CUSTOM_SCORING": (
        "This league's scoring differs from standard (for example passing touchdowns or "
        "bonuses). Projections only reflect points per reception, so numbers are approximate."
    ),
    "TE_PREMIUM": "Tight end premium scoring isn't modeled, so tight ends are undervalued.",
    "K_DEF_NOT_VALUED": "Kickers and defenses aren't valued and don't count toward lineups.",
    "IDP_NOT_VALUED": "Individual defensive players aren't valued and don't count toward lineups.",
    "SEASON_COMPLETE": (
        "This league's season is marked complete; the numbers still describe the projected "
        "remaining weeks."
    ),
}


def _unvalued_message(count: int) -> str:
    noun = "player isn't" if count == 1 else "players aren't"
    return (
        f"{count} rostered {noun} valued (kickers, defenses, IDP, or no projection) and "
        "doesn't count toward lineups or grades."
    )


def _notices(league: SleeperLeague, kind: LeagueKind, unvalued: int) -> list[NoticeOut]:
    codes: list[NoticeCode] = []
    if kind == "keeper":
        codes.append("KEEPER_LEAGUE")
    # Sleeper sends null for a scoring key it has no value for; the pure code expects numbers.
    scoring = {key: value for key, value in league.scoring_settings.items() if value is not None}
    codes += scoring_notices(scoring, league.roster_positions or [], league.settings.best_ball)
    if unvalued:
        codes.append("UNVALUED_PLAYERS")
    if league.status == "complete":
        codes.append("SEASON_COMPLETE")
    return [
        NoticeOut(
            code=code,
            message=_unvalued_message(unvalued)
            if code == "UNVALUED_PLAYERS"
            else _NOTICE_MESSAGES[code],
        )
        for code in codes
    ]


def _weekly_points(
    snapshot: Snapshot, ppr: float, weeks: Sequence[int], wanted: set[str]
) -> dict[int, dict[str, float]]:
    """week -> player id -> projected points, for the `wanted` players only.

    Every remaining week gets an entry even when nobody rostered is projected in it, so all
    teams are scored over the same number of weeks.
    """
    weekly: dict[int, dict[str, float]] = {week: {} for week in weeks}
    for projection in snapshot.projections:
        if projection.player_id in wanted and projection.week in weekly:
            weekly[projection.week][projection.player_id] = points_for_format(projection, ppr)
    return weekly


def _player_out(
    player_id: str, players: Mapping[str, Player], values: ValuesResult
) -> PlayerValueOut:
    """Display fields for any Sleeper player id, including ones we have never heard of."""
    row = players.get(player_id)
    name = row.full_name if row is not None else f"Unknown player {player_id}"
    position = (row.position if row is not None else None) or "UNK"
    team = row.team if row is not None else None
    value = values.values.get(player_id)
    return PlayerValueOut(
        player_id=player_id,
        name=name,
        position=position,
        team=team,
        ros_points=value.ros_points if value else 0.0,
        value=value.value if value else 0.0,
        overall_rank=value.overall_rank if value else None,
        position_rank=value.position_rank if value else None,
    )


@dataclass(frozen=True)
class _Squad:
    """One roster, split the way the lineup math needs it."""

    roster: SleeperRoster
    everyone: list[str]  # every rostered id, in Sleeper's order, no duplicates
    active: list[str]  # everyone except injured reserve: the ids that can start
    lineup: SeasonLineup

    @property
    def roster_id(self) -> int:
        return self.roster.roster_id


@dataclass(frozen=True)
class _LeagueContext:
    """Everything about the league that every team's output needs."""

    fmt: LeagueFormat
    weekly: Mapping[int, Mapping[str, float]]
    first_week: int
    positions: Mapping[str, str]
    players: Mapping[str, Player]
    values: ValuesResult
    value_of: Mapping[str, float]
    median_starters: Mapping[str, Mapping[int, float]]
    names: Mapping[str, tuple[str | None, str | None]]  # owner id -> (display name, team name)


def analyze_league(
    session: Session, reader: CachedSleeperReader, league_id: str
) -> LeagueAnalysisResponse:
    """Rank every team of a Sleeper league by its projected best weekly lineup.

    Cold, this costs three Sleeper requests (league, rosters, users); warm, none. Raises a
    `LeagueAnalysisError` subclass for a league we refuse, `ValuesUnavailableError` when no
    projections are ingested, and lets `SleeperError` through for the router to map.

    Checks run cheapest first: the league record alone rules out dynasty leagues before any
    database or roster request is made.
    """
    league = reader.get_league(league_id)
    if league is None:
        raise LeagueNotFoundError("Sleeper has no league with that id.")
    kind = kind_of(league.league_type)
    if kind not in _SUPPORTED_KINDS:
        raise LeagueNotSupportedError(_UNSUPPORTED_REASONS[kind])

    snapshot = load_snapshot(session)
    if league.season != snapshot.season:
        raise LeagueSeasonNotCurrentError(
            f"This league is from the {league.season} season; "
            f"our projections are for {snapshot.season}."
        )
    if league.status in ("pre_draft", "drafting"):
        raise LeagueNotDraftedError("This league hasn't finished its draft yet.")
    rosters = reader.get_league_rosters(league_id)
    if all(not roster.players for roster in rosters):
        raise LeagueNotDraftedError("Every roster in this league is empty.")
    users = reader.get_league_users(league_id)

    fmt = format_of(league)
    weeks = sorted(
        {p.week for p in snapshot.projections if snapshot.first_week <= p.week <= LAST_FANTASY_WEEK}
    )
    if not weeks:
        raise ValuesUnavailableError("the projections snapshot has no remaining weeks")
    values = compute_values(session, fmt, snapshot=snapshot)

    rostered = {pid for roster in rosters for pid in roster.players or []}
    players: dict[str, Player] = dict(values.players)
    missing = rostered - players.keys()
    if missing:
        players.update(
            {
                row.player_id: row
                for row in session.scalars(select(Player).where(Player.player_id.in_(missing)))
            }
        )
    positions = {pid: row.position or "" for pid, row in players.items()}
    weekly = _weekly_points(snapshot, fmt.ppr, weeks, rostered)
    value_of = {pid: v.value for pid, v in values.values.items()}
    replacement = {v.position: v.replacement_points for v in values.values.values()}

    squads = []
    for roster in rosters:
        everyone = list(dict.fromkeys(roster.players or []))
        injured = set(roster.reserve or [])
        active = [pid for pid in everyone if pid not in injured]
        squads.append(
            _Squad(roster, everyone, active, season_lineup(active, weekly, positions, fmt.slots))
        )

    per_week = {squad.roster_id: squad.lineup.total / len(weeks) for squad in squads}
    ranks = power_ranks(per_week)

    # Bench = trade value outside the lineup. A star on bye this week is missing from this
    # week's lineup but is no bench asset, so "outside the lineup" here means a player who
    # starts in fewer than half of the remaining weeks.
    scores: dict[int, dict[str, float]] = {}
    for squad in squads:
        over_replacement = group_points_over_replacement(squad.lineup, replacement, len(weeks))
        regulars = [pid for pid, n in squad.lineup.starts.items() if n * 2 >= len(weeks)]
        scores[squad.roster_id] = {
            **over_replacement,
            "BENCH": bench_value(value_of, squad.everyone, regulars),
        }
    grades = grade_league(scores)
    medians = {
        group: statistics.median(team[group] for team in scores.values())
        for group in _GRADE_POSITIONS
    }

    context = _LeagueContext(
        fmt=fmt,
        weekly=weekly,
        first_week=weeks[0],
        positions=positions,
        players=players,
        values=values,
        value_of=value_of,
        median_starters=league_median_starters(
            {squad.roster_id: squad.lineup for squad in squads}, weekly, positions
        ),
        names={
            user.user_id: (user.display_name, user.metadata.team_name if user.metadata else None)
            for user in users
        },
    )
    teams = [
        _team_out(
            squad,
            context,
            power_rank=ranks[squad.roster_id],
            points_per_week=per_week[squad.roster_id],
            grades=[
                GradeOut(
                    position=group,
                    score=scores[squad.roster_id][group],
                    rank=grades[squad.roster_id][group].rank,
                    tied=grades[squad.roster_id][group].tied,
                    of=grades[squad.roster_id][group].of,
                    z=grades[squad.roster_id][group].z,
                    league_median=medians[group],
                )
                for group in _GRADE_POSITIONS
            ],
        )
        for squad in squads
    ]
    teams.sort(key=lambda team: (team.power_rank, -team.lineup_points_per_week, team.roster_id))

    unvalued = len({pid for pid in rostered if pid not in values.values})
    return LeagueAnalysisResponse(
        league=summarize(league),
        method="projection_vor_v0",
        snapshot_date=values.snapshot_date,
        from_week=values.from_week,
        through_week=values.through_week,
        notices=_notices(league, kind, unvalued),
        teams=teams,
    )


def _team_out(
    squad: _Squad,
    context: _LeagueContext,
    *,
    power_rank: int,
    points_per_week: float,
    grades: list[GradeOut],
) -> TeamOut:
    roster = squad.roster
    display_name, team_name = context.names.get(roster.owner_id or "", (None, None))
    on_roster_values = {
        pid: context.value_of[pid] for pid in squad.everyone if pid in context.value_of
    }
    needs = surplus_and_needs(
        squad.active,
        context.weekly,
        context.positions,
        context.fmt.slots,
        context.value_of,
        context.median_starters,
        baseline=squad.lineup,
    )
    current = {
        pid for group in squad.lineup.lineups[context.first_week].starters.values() for pid in group
    }
    injured = set(roster.reserve or [])
    roster_players = []
    for pid in squad.everyone:
        projected = any(pid in row for row in context.weekly.values())
        cost = (
            lineup_cost(
                squad.active,
                pid,
                context.weekly,
                context.positions,
                context.fmt.slots,
                baseline=squad.lineup,
            )
            if projected and pid not in injured
            else 0.0
        )
        row = context.players.get(pid)
        roster_players.append(
            RosterPlayerOut(
                player=_player_out(pid, context.players, context.values),
                age=row.age if row is not None else None,
                role="reserve" if pid in injured else "starter" if pid in current else "bench",
                start_share=squad.lineup.starts.get(pid, 0) / squad.lineup.weeks,
                lineup_cost=cost,
                valued=pid in context.values.values,
            )
        )
    roster_players.sort(
        key=lambda item: (-item.player.value, -item.player.ros_points, item.player.player_id)
    )
    ages: dict[str, float | None] = {pid: row.age for pid, row in context.players.items()}
    return TeamOut(
        roster_id=roster.roster_id,
        owner_id=roster.owner_id,
        manager=display_name or f"Team {roster.roster_id}",
        team_name=team_name,
        wins=roster.settings.wins,
        losses=roster.settings.losses,
        ties=roster.settings.ties,
        points_for=roster.settings.points_for,
        max_points_for=roster.settings.max_points_for,
        lineup_points_per_week=points_per_week,
        power_rank=power_rank,
        roster_value=sum(on_roster_values.values()),
        value_weighted_age=value_weighted_age(on_roster_values, ages),
        grades=grades,
        needs=list(needs.needs),
        surplus=list(needs.surplus),
        players=roster_players,
    )
