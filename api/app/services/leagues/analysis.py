"""Rank every team of a league and grade its position groups (`analyze_league`)."""

import statistics
from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.db.models import Player
from app.schemas.leagues import (
    GradeOut,
    GradePosition,
    LeagueAnalysisResponse,
    LeagueKind,
    NoticeCode,
    NoticeOut,
    RosterPlayerOut,
    TeamOut,
)
from app.services.leagues.loading import (
    Squad,
    load_league,
    player_out,
    release_connection,
)
from app.services.leagues.lookup import (
    summarize,
)
from app.services.values import (
    ValuesResult,
)
from app.sleeper.cached import CachedSleeperReader
from app.sleeper.models import SleeperLeague
from app.valuation.formats import LeagueFormat
from app.valuation.lineup import lineup_cost
from app.valuation.scoring import scoring_notices
from app.valuation.team_strength import (
    bench_value,
    grade_league,
    group_points_over_replacement,
    league_median_starters,
    power_ranks,
    surplus_and_needs,
    value_weighted_age,
)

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
    """
    loaded = load_league(session, reader, league_id)
    release_connection(session)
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
    squad: Squad,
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
                player=player_out(pid, context.players, context.values),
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
