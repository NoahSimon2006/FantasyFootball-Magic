"""Gather one league's rosters and line up our projections for them.

Every league endpoint starts here: Sleeper data and database rows in, one `LoadedLeague` out.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Player
from app.schemas.leagues import (
    LeagueKind,
)
from app.schemas.values import PlayerValueOut
from app.services.leagues.lookup import (
    SUPPORTED_KINDS,
    UNSUPPORTED_REASONS,
    LeagueNotDraftedError,
    LeagueNotFoundError,
    LeagueNotSupportedError,
    LeagueSeasonNotCurrentError,
    RosterNotFoundError,
    format_of,
    kind_of,
)
from app.services.values import (
    LAST_FANTASY_WEEK,
    Snapshot,
    ValuesResult,
    ValuesUnavailableError,
    compute_values,
    load_snapshot,
)
from app.sleeper.cached import CachedSleeperReader
from app.sleeper.models import SleeperLeague, SleeperRoster
from app.valuation.formats import LeagueFormat
from app.valuation.lineup import SeasonLineup, season_lineup
from app.valuation.projection_values import points_for_format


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


def player_out(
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
class Squad:
    """One roster, split the way the lineup math needs it."""

    roster: SleeperRoster
    everyone: list[str]  # every rostered id, in Sleeper's order, no duplicates
    active: list[str]  # everyone except injured reserve: the ids that can start
    lineup: SeasonLineup

    @property
    def roster_id(self) -> int:
        return self.roster.roster_id


@dataclass(frozen=True)
class LoadedLeague:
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
    squads: list[Squad]
    free_agents: list[str]  # valued ids nobody rosters; empty unless asked for

    @property
    def replacement(self) -> dict[str, float]:
        """Position -> the rest-of-season points of the best free-agent-level player."""
        return {v.position: v.replacement_points for v in self.values.values.values()}

    @property
    def roster_limit(self) -> int | None:
        """Active roster spots: every slot except injured reserve. None when Sleeper sent no
        roster positions, which means "no limit" rather than "no room"."""
        spots = [slot for slot in self.league.roster_positions or [] if slot != "IR"]
        return len(spots) or None

    def squad(self, roster_id: int) -> Squad:
        for squad in self.squads:
            if squad.roster_id == roster_id:
                return squad
        raise RosterNotFoundError(f"This league has no roster {roster_id}.")


def release_connection(session: Session) -> None:
    """Hand the database connection back to the pool before waiting on Sleeper.

    A Session keeps its connection until its transaction ends. Sleeper can take seconds to
    answer and the pool is small, so a slow Sleeper would otherwise use up every connection
    and block requests that never needed Sleeper. We only read, so nothing is being saved;
    the next query simply takes a connection again.
    """
    session.commit()


def load_league(
    session: Session, reader: CachedSleeperReader, league_id: str, *, free_agents: bool = False
) -> LoadedLeague:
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
    if kind not in SUPPORTED_KINDS:
        raise LeagueNotSupportedError(UNSUPPORTED_REASONS[kind])

    snapshot = load_snapshot(session)
    if league.season != snapshot.season:
        raise LeagueSeasonNotCurrentError(
            f"This league is from the {league.season} season; "
            f"our projections are for {snapshot.season}."
        )
    if league.status in ("pre_draft", "drafting"):
        raise LeagueNotDraftedError("This league hasn't finished its draft yet.")
    release_connection(session)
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
            Squad(roster, everyone, active, season_lineup(active, weekly, positions, fmt.slots))
        )
    return LoadedLeague(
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
