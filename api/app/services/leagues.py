"""League lookups, analysis, trade targets, waiver pickups and in-league trades for the
Sleeper league analyzer: Sleeper DTOs in, schemas out.

The database is read only for projections and player rows; nothing about a user's leagues is
ever written. The only copy of a league's data is the short-lived in-memory Sleeper cache.
The numbers come from `app.valuation` (pure); this module gathers inputs and shapes outputs.
"""

import statistics
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Player
from app.schemas.leagues import (
    GradeOut,
    GradePosition,
    LeagueAnalysisResponse,
    LeagueKind,
    LeagueSummaryOut,
    LeagueTradeRequest,
    LeagueTradeResponse,
    LineupImpactOut,
    NoticeCode,
    NoticeOut,
    RosterPlayerOut,
    TeamOut,
    TradeSuggestionOut,
    TradeTargetsResponse,
    UserLeaguesResponse,
    WaiverPickupOut,
    WaiverResponse,
)
from app.schemas.players import PlayerRef
from app.schemas.trades import DriverOut, TradeEvaluationResponse, TradeSideOut
from app.schemas.values import LeagueFormatOut, PlayerValueOut
from app.services.explain import build_drivers, lineup_change_driver, roster_drop_driver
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
from app.sleeper.models import SleeperLeague, SleeperLeagueUser, SleeperRoster
from app.valuation.formats import LeagueFormat
from app.valuation.league_trade import LineupImpact, evaluate_league_trade
from app.valuation.lineup import SeasonLineup, lineup_cost, season_lineup
from app.valuation.projection_values import points_for_format
from app.valuation.scoring import league_kind, scoring_notices
from app.valuation.targets import Suggestion, free_agent_upgrades, suggest_trades
from app.valuation.team_strength import (
    bench_value,
    grade_league,
    group_points_over_replacement,
    league_median_starters,
    power_ranks,
    surplus_and_needs,
    value_weighted_age,
)
from app.valuation.trade import SideValue, TradeEvaluation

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
    subject, verb = ("player isn't", "doesn't") if count == 1 else ("players aren't", "don't")
    return (
        f"{count} rostered {subject} valued (kickers, defenses, IDP, or no projection) and "
        f"{verb} count toward lineups or grades."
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


@dataclass(frozen=True)
class _Loaded:
    """One league's rosters and projections, gathered once for any of the league endpoints."""

    league: SleeperLeague
    kind: LeagueKind
    fmt: LeagueFormat
    weeks: list[int]
    values: ValuesResult
    rostered: set[str]  # every id on any roster, injured reserve included
    players: dict[str, Player]
    positions: dict[str, str]
    weekly: dict[int, dict[str, float]]
    value_of: dict[str, float]
    squads: list[_Squad]
    free_agents: list[str]  # valued ids nobody rosters; empty unless asked for

    @property
    def roster_limit(self) -> int | None:
        """Active roster spots: every slot except injured reserve. None when Sleeper sent no
        roster positions, which means "no limit" rather than "no room"."""
        spots = [slot for slot in self.league.roster_positions or [] if slot != "IR"]
        return len(spots) or None

    def squad(self, roster_id: int) -> _Squad:
        for squad in self.squads:
            if squad.roster_id == roster_id:
                return squad
        raise RosterNotFoundError(f"This league has no roster {roster_id}.")


def _release_connection(session: Session) -> None:
    """Hand the database connection back to the pool before waiting on Sleeper.

    A Session keeps its connection until its transaction ends. Sleeper can take seconds to
    answer and the pool is small, so a slow Sleeper would otherwise use up every connection
    and block requests that never needed Sleeper. We only read, so nothing is being saved;
    the next query simply takes a connection again.
    """
    session.commit()


def _load(
    session: Session, reader: CachedSleeperReader, league_id: str, *, free_agents: bool = False
) -> _Loaded:
    """Fetch a league and its rosters (two Sleeper requests cold, none warm) and line up the
    projections for them. Raises a `LeagueAnalysisError` for a league we refuse.

    Checks run cheapest first: the league record alone rules out dynasty leagues before any
    database or roster request is made. With `free_agents`, every valued player nobody
    rosters is projected too; they come from our snapshot, so they cost no Sleeper request.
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
    _release_connection(session)
    rosters = reader.get_league_rosters(league_id)
    if all(not roster.players for roster in rosters):
        raise LeagueNotDraftedError("Every roster in this league is empty.")

    fmt = format_of(league)
    weeks = sorted(
        {p.week for p in snapshot.projections if snapshot.first_week <= p.week <= LAST_FANTASY_WEEK}
    )
    if not weeks:
        raise ValuesUnavailableError("the projections snapshot has no remaining weeks")
    values = compute_values(session, fmt, snapshot=snapshot)

    rostered = {pid for r in rosters for pid in [*(r.players or []), *(r.reserve or [])]}
    players: dict[str, Player] = dict(values.players)
    missing = rostered - players.keys()
    if missing:
        players.update(
            {
                row.player_id: row
                for row in session.scalars(select(Player).where(Player.player_id.in_(missing)))
            }
        )
    unowned = sorted(values.values.keys() - rostered) if free_agents else []
    positions = {pid: row.position or "" for pid, row in players.items()}
    weekly = _weekly_points(snapshot, fmt.ppr, weeks, rostered | set(unowned))

    squads = []
    for roster in rosters:
        everyone = list(dict.fromkeys(roster.players or []))
        injured = set(roster.reserve or [])
        active = [pid for pid in everyone if pid not in injured]
        squads.append(
            _Squad(roster, everyone, active, season_lineup(active, weekly, positions, fmt.slots))
        )
    return _Loaded(
        league=league,
        kind=kind,
        fmt=fmt,
        weeks=weeks,
        values=values,
        rostered=rostered,
        players=players,
        positions=positions,
        weekly=weekly,
        value_of={pid: v.value for pid, v in values.values.items()},
        squads=squads,
        free_agents=unowned,
    )


def analyze_league(
    session: Session, reader: CachedSleeperReader, league_id: str
) -> LeagueAnalysisResponse:
    """Rank every team of a Sleeper league by its projected best weekly lineup.

    Cold, this costs three Sleeper requests (league, rosters, users); warm, none. Raises a
    `LeagueAnalysisError` subclass for a league we refuse, `ValuesUnavailableError` when no
    projections are ingested, and lets `SleeperError` through for the router to map.
    """
    loaded = _load(session, reader, league_id)
    _release_connection(session)
    users = reader.get_league_users(league_id)
    league, kind, fmt, weeks = loaded.league, loaded.kind, loaded.fmt, loaded.weeks
    values, rostered, players = loaded.values, loaded.rostered, loaded.players
    positions, weekly, value_of = loaded.positions, loaded.weekly, loaded.value_of
    squads = loaded.squads
    replacement = {v.position: v.replacement_points for v in values.values.values()}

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


# --- Trade targets, waiver pickups and in-league trades -------------------------------------


def _player_ref(player_id: str, players: Mapping[str, Player]) -> PlayerRef:
    row = players.get(player_id)
    if row is None:
        return PlayerRef(
            player_id=player_id, name=f"Unknown player {player_id}", position="UNK", team=None
        )
    return PlayerRef(
        player_id=player_id, name=row.full_name, position=row.position or "UNK", team=row.team
    )


def _manager(roster: SleeperRoster, users: Sequence[SleeperLeagueUser]) -> str:
    """The manager's display name, or "Team N" for an orphaned or unnamed roster."""
    for user in users:
        if user.user_id == roster.owner_id and user.display_name:
            return user.display_name
    return f"Team {roster.roster_id}"


def _impact_out(roster_id: int, impact: LineupImpact, loaded: _Loaded) -> LineupImpactOut:
    return LineupImpactOut(
        roster_id=roster_id,
        before=round(impact.before, 2),
        after=round(impact.after, 2),
        change=round(impact.change, 2),
        by_position={group: round(c, 2) for group, c in impact.by_position.items()},
        dropped=[_player_ref(pid, loaded.players) for pid in impact.dropped],
    )


def _lineup_drivers(
    side: Literal["a", "b"], impact: LineupImpact, loaded: _Loaded
) -> list[DriverOut]:
    """The lineup change, then one driver per player cut to make room."""
    drivers = [lineup_change_driver(side, impact.change)]
    drivers += [
        roster_drop_driver(side, _player_ref(pid, loaded.players), loaded.value_of.get(pid, 0.0))
        for pid in impact.dropped
    ]
    return drivers


def _market_out(
    evaluation: TradeEvaluation, loaded: _Loaded, *, extra_drivers: Sequence[DriverOut] = ()
) -> TradeEvaluationResponse:
    """The calculator's response for a trade, rounded the way `/trades/evaluate` rounds, with
    `extra_drivers` after the market's own."""

    def side_out(side: SideValue) -> TradeSideOut:
        return TradeSideOut(
            players=[_player_out(pid, loaded.players, loaded.values) for pid in side.player_ids],
            raw_total=round(side.raw_total, 2),
            adjusted_total=round(side.adjusted_total, 2),
        )

    fmt = loaded.fmt
    return TradeEvaluationResponse(
        side_a=side_out(evaluation.side_a),
        side_b=side_out(evaluation.side_b),
        verdict=evaluation.verdict,
        margin=round(evaluation.margin, 2),
        margin_share=round(evaluation.margin_share, 4),
        drivers=[*build_drivers(evaluation), *extra_drivers],
        method="projection_vor_v0",
        snapshot_date=loaded.values.snapshot_date,
        league_format=LeagueFormatOut(teams=fmt.teams, ppr=fmt.ppr, superflex=fmt.is_superflex),
    )


def _suggestion_out(
    suggestion: Suggestion,
    partner: SleeperRoster,
    users: Sequence[SleeperLeagueUser],
    loaded: _Loaded,
) -> TradeSuggestionOut:
    return TradeSuggestionOut(
        partner_roster_id=partner.roster_id,
        partner_manager=_manager(partner, users),
        give=[_player_ref(pid, loaded.players) for pid in suggestion.give],
        get=[_player_ref(pid, loaded.players) for pid in suggestion.get],
        my_lineup_change=round(suggestion.mine.change, 2),
        partner_lineup_change=round(suggestion.theirs.change, 2),
        value_gap=round(suggestion.value_gap, 2),
        drivers=[
            *_lineup_drivers("a", suggestion.mine, loaded),
            *_lineup_drivers("b", suggestion.theirs, loaded),
        ],
    )


def team_targets(
    session: Session, reader: CachedSleeperReader, league_id: str, roster_id: int, *, limit: int
) -> TradeTargetsResponse:
    """Trades with the other teams that raise this team's best weekly lineup without lowering
    the partner's, at a price inside the fairness band (see `suggest_trades`).

    Three Sleeper requests cold (league, rosters, users), none warm; the users only name each
    partner. Raises `RosterNotFoundError` for a roster id the league doesn't have.
    """
    loaded = _load(session, reader, league_id)
    loaded.squad(roster_id)  # refuse an unknown roster before spending a request on users
    _release_connection(session)
    users = reader.get_league_users(league_id)
    search = suggest_trades(
        roster_id,
        {squad.roster_id: squad.active for squad in loaded.squads},
        loaded.value_of,
        loaded.weekly,
        loaded.positions,
        loaded.fmt.slots,
        roster_limit=loaded.roster_limit,
        baselines={squad.roster_id: squad.lineup for squad in loaded.squads},
        limit=limit,
    )
    partners = {squad.roster_id: squad.roster for squad in loaded.squads}
    return TradeTargetsResponse(
        roster_id=roster_id,
        snapshot_date=loaded.values.snapshot_date,
        searched=search.searched,
        suggestions=[
            _suggestion_out(suggestion, partners[suggestion.partner], users, loaded)
            for suggestion in search.suggestions
        ],
    )


def team_waivers(
    session: Session, reader: CachedSleeperReader, league_id: str, roster_id: int, *, limit: int
) -> WaiverResponse:
    """The free agents that add the most to this team's best weekly lineup, each with the
    player to drop when the roster is full (see `free_agent_upgrades`).

    A free agent is any player we value whom no roster in the league holds. They come from our
    projections snapshot, so this costs two Sleeper requests cold (league, rosters) and none
    warm. Raises `RosterNotFoundError` for a roster id the league doesn't have.
    """
    loaded = _load(session, reader, league_id, free_agents=True)
    squad = loaded.squad(roster_id)
    pickups = free_agent_upgrades(
        squad.active,
        loaded.free_agents,
        loaded.value_of,
        loaded.weekly,
        loaded.positions,
        loaded.fmt.slots,
        roster_limit=loaded.roster_limit,
        baseline=squad.lineup,
        limit=limit,
    )
    return WaiverResponse(
        roster_id=roster_id,
        snapshot_date=loaded.values.snapshot_date,
        pickups=[
            WaiverPickupOut(
                player=_player_out(pickup.player_id, loaded.players, loaded.values),
                lineup_gain=round(pickup.gain, 2),
                drop=_player_ref(pickup.dropped, loaded.players) if pickup.dropped else None,
            )
            for pickup in pickups
        ],
    )


def evaluate_in_league(
    session: Session, reader: CachedSleeperReader, league_id: str, body: LeagueTradeRequest
) -> LeagueTradeResponse:
    """A trade between two rosters of one league: the calculator's market verdict plus how each
    team's best weekly lineup changes, after any cut the roster limit forces.

    Two Sleeper requests cold (league, rosters), none warm. Raises `RosterNotFoundError` for a
    roster the league doesn't have and `PlayerNotOnRosterError` for a player the sending team
    doesn't hold. Players we don't value (kickers, defenses, IDP) trade at 0: they are real
    players on a real roster, not the typos `PLAYER_NOT_FOUND` guards against.
    """
    loaded = _load(session, reader, league_id)
    team_a, team_b = loaded.squad(body.roster_a), loaded.squad(body.roster_b)
    for sender, sent in ((team_b, body.receives_a), (team_a, body.receives_b)):
        absent = [pid for pid in sent if pid not in sender.everyone]
        if absent:
            raise PlayerNotOnRosterError(
                f"Roster {sender.roster_id} doesn't have player(s) {', '.join(absent)}."
            )
    traded = [*body.receives_a, *body.receives_b]
    values = {**dict.fromkeys(traded, 0.0), **loaded.value_of}
    evaluation = evaluate_league_trade(
        team_a.active,
        team_b.active,
        body.receives_a,
        body.receives_b,
        values,
        loaded.weekly,
        loaded.positions,
        loaded.fmt.slots,
        loaded.roster_limit,
        baseline_a=team_a.lineup,
        baseline_b=team_b.lineup,
    )
    lineup_drivers = [
        *_lineup_drivers("a", evaluation.team_a, loaded),
        *_lineup_drivers("b", evaluation.team_b, loaded),
    ]
    return LeagueTradeResponse(
        market=_market_out(evaluation.market, loaded, extra_drivers=lineup_drivers),
        lineup_a=_impact_out(team_a.roster_id, evaluation.team_a, loaded),
        lineup_b=_impact_out(team_b.roster_id, evaluation.team_b, loaded),
    )
