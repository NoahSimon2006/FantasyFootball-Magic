"""Facts about the players in a trade: injuries, practice, usage and the teammates around them.

These never touch a value or a verdict. Projections may already price in an injury or a hurt
quarterback, and subtracting it again would count it twice, so the facts are returned next to
the verdict instead. They are evidence, not opinions: who the quarterback is and whether he
practiced, never "weak supporting cast".

Supporting cast is ranked by what players did this season, not by the depth chart, because
Sleeper drops hurt players down (or off) the chart. Only the starting quarterback comes from it.
"""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal, cast

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import InjuryReport, Player, PlayerWeekUsage
from app.schemas.player_context import (
    AvailabilityOut,
    InjuryReportOut,
    PlayerContextOut,
    TeammateOut,
    UsageOut,
)

RECENT_GAMES = 4
ALL_WEEKS = 99  # later than any NFL week
RECEIVERS = frozenset({"WR", "TE"})
SKILL_POSITIONS = ("QB", "RB", "WR", "TE")

type Role = Literal["starting_qb", "most_pass_attempts", "target_leader", "next_rusher"]


@dataclass(frozen=True)
class _Totals:
    """One player's (or a whole team's) chances, summed."""

    pass_attempts: int = 0
    carries: int = 0
    targets: int = 0


@dataclass(frozen=True)
class _Reports:
    """The newest week of injury reports, limited to the players asked about."""

    is_today: bool = True  # False: as of a past week, when today's tags don't apply
    season: int | None = None
    week: int | None = None
    published_at: datetime | None = None
    teams: frozenset[str] = frozenset()  # teams that posted anything for that week
    by_player: dict[str, InjuryReport] = field(default_factory=dict)


@dataclass(frozen=True)
class _Usage:
    """This season's usage, for the players asked about and the teams they are on."""

    season: int
    through_week: int
    games: dict[str, list[PlayerWeekUsage]]  # player_id -> his games, oldest first
    week_totals: dict[tuple[int, str], _Totals]  # (week, team) -> the whole team's chances
    for_team: dict[tuple[str, str], _Totals]  # (team, player_id) -> his chances for that team


def player_context(
    session: Session, player_ids: Sequence[str], *, season: int, before_week: int | None = None
) -> list[PlayerContextOut]:
    """The facts for each player in `season`, in the order given.

    Before a season's first reports and games there is nothing to say yet, and last season's
    practice report must not stand in for it.

    With `before_week` only weeks before it count, as if it were that week now. Sleeper's own
    injury tags and depth charts are left out then: it only has today's.

    Team defenses and ids we don't know are left out: no injury report covers them. Player
    rows are read here rather than taken from the cached valuation, so that new injury news
    shows up even though the projections behind the values haven't changed.
    """
    rows = session.scalars(
        select(Player).where(Player.player_id.in_(player_ids), Player.position != "DEF")
    )
    subjects = {row.player_id: row for row in rows}
    if not subjects:
        return []
    teams = {row.team for row in subjects.values() if row.team is not None}
    mates: dict[str, list[Player]] = defaultdict(list)
    for row in session.scalars(
        select(Player).where(Player.team.in_(teams), Player.position.in_(SKILL_POSITIONS))
    ):
        mates[cast(str, row.team)].append(row)

    usage = _load_usage(session, subjects, teams, season, before_week)
    cast_of = {
        pid: _supporting_cast(row, mates[row.team] if row.team else [], usage, before_week is None)
        for pid, row in subjects.items()
    }
    everyone = {*subjects, *(mate.player_id for c in cast_of.values() for _, mate, _ in c)}
    reports = _load_reports(session, everyone, season, before_week)
    return [
        PlayerContextOut(
            player_id=pid,
            availability=_availability(subjects[pid], reports),
            usage=_usage_out(subjects[pid], usage) if usage else None,
            supporting_cast=[
                TeammateOut(
                    role=role,
                    player_id=mate.player_id,
                    name=mate.full_name,
                    position=mate.position or "UNK",
                    amount=amount,
                    availability=_availability(mate, reports),
                )
                for role, mate, amount in cast_of[pid]
            ],
        )
        for pid in player_ids
        if pid in subjects
    ]


def _load_reports(
    session: Session, player_ids: Iterable[str], season: int, before_week: int | None
) -> _Reports:
    newest = session.execute(
        select(InjuryReport.week, InjuryReport.source_updated_at)
        .where(InjuryReport.season == season, InjuryReport.week < (before_week or ALL_WEEKS))
        .order_by(InjuryReport.week.desc())
        .limit(1)
    ).one_or_none()
    if newest is None:
        return _Reports(is_today=before_week is None)
    week, published_at = newest
    this_week = (InjuryReport.season == season, InjuryReport.week == week)
    listed = session.scalars(
        select(InjuryReport).where(*this_week, InjuryReport.player_id.in_(player_ids))
    )
    return _Reports(
        is_today=before_week is None,
        season=season,
        week=week,
        published_at=published_at,
        teams=frozenset(session.scalars(select(InjuryReport.team).where(*this_week).distinct())),
        by_player={row.player_id: row for row in listed if row.player_id is not None},
    )


def _load_usage(
    session: Session,
    player_ids: Iterable[str],
    current_teams: set[str],
    season: int,
    before_week: int | None,
) -> _Usage | None:
    """`None` before the season's first games are loaded."""
    table = PlayerWeekUsage
    in_season = (table.season == season, table.week < (before_week or ALL_WEEKS))
    through_week = session.scalar(select(func.max(table.week)).where(*in_season))
    if through_week is None:
        return None
    games: dict[str, list[PlayerWeekUsage]] = defaultdict(list)
    for game in session.scalars(
        select(table).where(*in_season, table.player_id.in_(player_ids)).order_by(table.week)
    ):
        games[cast(str, game.player_id)].append(game)

    sums = (func.sum(table.pass_attempts), func.sum(table.carries), func.sum(table.targets))
    # A traded player's old games are measured against the team he played them for.
    played_for = {game.team for rows in games.values() for game in rows}
    week_totals = {
        (week, team): _Totals(*totals)
        for week, team, *totals in session.execute(
            select(table.week, table.team, *sums)
            .where(*in_season, table.team.in_(played_for))
            .group_by(table.week, table.team)
        )
    }
    for_team = {
        (team, cast(str, player_id)): _Totals(*totals)
        for team, player_id, *totals in session.execute(
            select(table.team, table.player_id, *sums)
            .where(
                *in_season,
                table.team.in_(current_teams),
                table.player_id.is_not(None),
            )
            .group_by(table.team, table.player_id)
        )
    }
    return _Usage(season, through_week, games, week_totals, for_team)


def _availability(player: Player, reports: _Reports) -> AvailabilityOut:
    return AvailabilityOut(
        sleeper_status=player.injury_status if reports.is_today else None,
        sleeper_body_part=player.injury_body_part if reports.is_today else None,
        sleeper_as_of=player.updated_at if reports.is_today else None,
        report=_report_out(player, reports),
    )


def _report_out(player: Player, reports: _Reports) -> InjuryReportOut:
    if reports.week is None:
        return InjuryReportOut(state="no_data")
    row = reports.by_player.get(player.player_id)
    state: Literal["listed", "not_listed", "no_report", "no_team"]
    if row is not None:
        state = "listed"
    elif player.team is None:
        state = "no_team"
    else:
        state = "not_listed" if player.team in reports.teams else "no_report"
    out = InjuryReportOut(
        state=state, season=reports.season, week=reports.week, published_at=reports.published_at
    )
    if row is None:
        return out
    # Teams also list players who are only resting, or away for a private reason. Neither is
    # an injury, and the private reason is nobody's business here.
    reason: Literal["rest", "other"] | None = None
    if row.non_injury_reason is not None:
        reason = "rest" if row.non_injury_reason == "resting player" else "other"
    return InjuryReportOut.model_validate(
        {
            **out.model_dump(),
            "injury": row.injury,
            "non_injury_reason": reason,
            "practice_status": row.practice_status,
            "game_status": row.game_status,
        }
    )


def _usage_out(player: Player, usage: _Usage) -> UsageOut | None:
    games = usage.games.get(player.player_id, [])
    if not games or player.position not in RECEIVERS | {"RB"}:
        return None

    def share(kind: Literal["targets", "carries"], of: Sequence[PlayerWeekUsage]) -> float:
        team_total = sum(getattr(usage.week_totals[g.week, g.team], kind) for g in of)
        mine = sum(getattr(g, kind) for g in of)
        return round(mine / team_total, 4) if team_total else 0.0

    is_back = player.position == "RB"
    recent = games[-RECENT_GAMES:] if len(games) > RECENT_GAMES else None
    return UsageOut(
        season=usage.season,
        through_week=usage.through_week,
        games=len(games),
        teams=list(dict.fromkeys(game.team for game in games)),
        targets=sum(game.targets for game in games),
        target_share=share("targets", games),
        target_share_last_4=share("targets", recent) if recent else None,
        carries=sum(game.carries for game in games) if is_back else None,
        carry_share=share("carries", games) if is_back else None,
        carry_share_last_4=share("carries", recent) if is_back and recent else None,
    )


def _supporting_cast(
    player: Player, roster: Sequence[Player], usage: _Usage | None, is_today: bool
) -> list[tuple[Role, Player, int]]:
    """(role, teammate, season amount) for the teammates that matter to this position.

    Only players still on the team count, so a receiver traded away in October isn't listed as
    someone's supporting cast in December.
    """
    others = [mate for mate in roster if mate.player_id != player.player_id]

    def total(mate: Player) -> _Totals:
        if usage is None or mate.team is None:
            return _Totals()
        return usage.for_team.get((mate.team, mate.player_id), _Totals())

    def leaders(
        role: Role,
        kind: Literal["pass_attempts", "carries", "targets"],
        count: int,
        positions: Sequence[str] = SKILL_POSITIONS,
    ) -> list[tuple[Role, Player, int]]:
        ranked = sorted(
            (
                (getattr(total(mate), kind), mate)
                for mate in others
                if mate.position in positions and getattr(total(mate), kind) > 0
            ),
            key=lambda pair: (-pair[0], pair[1].player_id),
        )
        return [(role, mate, amount) for amount, mate in ranked[:count]]

    if player.position == "QB":
        return leaders("target_leader", "targets", 3)
    if player.position not in RECEIVERS | {"RB"}:
        return []

    passers: list[tuple[Role, Player, int]] = [
        ("starting_qb", mate, total(mate).pass_attempts)
        for mate in others
        if is_today
        and mate.position == "QB"
        and mate.depth_chart_position == "QB"
        and mate.depth_chart_order == 1
    ]
    starters = {mate.player_id for _, mate, _ in passers}
    passers += [
        entry
        for entry in leaders("most_pass_attempts", "pass_attempts", 1, ("QB",))
        if entry[1].player_id not in starters
    ]
    if player.position == "RB":
        return [*leaders("next_rusher", "carries", 1, ("RB",)), *passers]
    return [*passers, *leaders("target_leader", "targets", 2)]
