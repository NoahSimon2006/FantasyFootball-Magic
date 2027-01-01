"""Small builders for putting known data into the test database.

Each function adds rows to the given session and flushes (never commits; the `db_session`
fixture rolls everything back after the test).
"""

from collections.abc import Mapping
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy.orm import Session

from app.db.models import (
    InjuryReport,
    League,
    LeagueRosterSnapshot,
    Player,
    PlayerOutlookRow,
    PlayerWeekUsage,
    ProjectionSnapshot,
    Trade,
    TradeAsset,
    ValidationLeague,
)

SEASON = 2026


def add_players(session: Session, positions: Mapping[str, str]) -> None:
    """One Player per `player_id: position`, named "Player <id>"."""
    now = datetime(2026, 10, 15, tzinfo=UTC)
    for player_id, position in positions.items():
        session.add(
            Player(
                player_id=player_id,
                full_name=f"Player {player_id}",
                position=position,
                team="DEN",
                status="Active",
                updated_at=now,
            )
        )
    session.flush()


def add_player(session: Session, player_id: str, position: str, **columns: Any) -> None:
    """One Player on DEN named "Player <id>"; `columns` replaces any of its columns."""
    defaults = {
        "full_name": f"Player {player_id}",
        "team": "DEN",
        "status": "Active",
        "updated_at": datetime(2026, 12, 31, tzinfo=UTC),
    }
    session.add(Player(player_id=player_id, position=position, **{**defaults, **columns}))
    session.flush()


def add_injury(session: Session, player_id: str, **columns: Any) -> None:
    """A week-17 injury-report row for a DEN player."""
    defaults = {"season": SEASON, "week": 17, "team": "DEN", "full_name": f"Player {player_id}"}
    session.add(
        InjuryReport(gsis_id=f"g-{player_id}", player_id=player_id, **{**defaults, **columns})
    )
    session.flush()


def add_usage(
    session: Session,
    player_id: str | None,
    weeks: tuple[int, ...],
    *,
    team: str = "DEN",
    pass_attempts: int = 0,
    carries: int = 0,
    targets: int = 0,
) -> None:
    """The same stat line in each of `weeks`. `player_id=None` is a player Sleeper lacks."""
    for week in weeks:
        session.add(
            PlayerWeekUsage(
                season=SEASON,
                week=week,
                gsis_id=f"g-{player_id}",
                player_id=player_id,
                full_name=f"Player {player_id}",
                team=team,
                pass_attempts=pass_attempts,
                carries=carries,
                targets=targets,
            )
        )
    session.flush()


def add_league(
    session: Session,
    league_id: str,
    *,
    league_type: int = 0,
    roster_positions: list[str] | None = None,
) -> None:
    session.add(
        League(
            league_id=league_id,
            season=SEASON,
            status="in_season",
            league_type=league_type,
            total_rosters=12,
            ppr=1.0,
            is_superflex=False,
            roster_positions=roster_positions,
        )
    )
    session.flush()


def add_trade(
    session: Session,
    transaction_id: str,
    league_id: str,
    created_at: datetime,
    *,
    players: tuple[str, ...] = (),
    picks: int = 0,
) -> None:
    """A trade that sent each of `players` from roster 1 to roster 2, plus `picks` draft picks."""
    session.add(
        Trade(
            transaction_id=transaction_id,
            league_id=league_id,
            season=SEASON,
            week=6,
            created_at=created_at,
            roster_ids=[1, 2],
            raw={},
        )
    )
    session.flush()
    for player_id in players:
        session.add(
            TradeAsset(
                transaction_id=transaction_id,
                asset_type="player",
                from_roster_id=1,
                to_roster_id=2,
                player_id=player_id,
            )
        )
    for _ in range(picks):
        session.add(
            TradeAsset(
                transaction_id=transaction_id,
                asset_type="pick",
                from_roster_id=1,
                to_roster_id=2,
                pick_season=SEASON + 1,
                pick_round=1,
            )
        )
    session.flush()


def add_snapshot(
    session: Session, day: date, weekly_points: Mapping[str, float], weeks: tuple[int, ...]
) -> None:
    """A projection snapshot taken on `day`: each player scores `points` in each of `weeks`.

    Reception-free numbers (std = half = full PPR) keep hand calculations simple.
    """
    for player_id, points in weekly_points.items():
        for week in weeks:
            session.add(
                ProjectionSnapshot(
                    snapshot_date=day,
                    season=SEASON,
                    week=week,
                    player_id=player_id,
                    pts_ppr=points,
                    pts_half_ppr=points,
                    pts_std=points,
                )
            )
    session.flush()


def add_validation_league(session: Session, league_id: str) -> None:
    """Put an existing league (see `add_league`) into the grade-validation sample."""
    session.add(ValidationLeague(league_id=league_id, reason="test sample"))
    session.flush()


def add_roster_snapshot(
    session: Session,
    day: date,
    league_id: str,
    roster_id: int,
    *,
    players: tuple[str, ...] = (),
    starters: tuple[str, ...] = (),
    record: tuple[int, int, int] = (0, 0, 0),
    points_for: float = 0.0,
    max_points_for: float | None = None,
) -> None:
    """One roster of `league_id` as it stood on `day`. `record` is (wins, losses, ties)."""
    wins, losses, ties = record
    session.add(
        LeagueRosterSnapshot(
            snapshot_date=day,
            league_id=league_id,
            roster_id=roster_id,
            players=list(players),
            starters=list(starters),
            wins=wins,
            losses=losses,
            ties=ties,
            points_for=points_for,
            max_points_for=max_points_for,
        )
    )
    session.flush()


def add_outlook(session: Session, player_id: str, *, week: int, points: float) -> None:
    """One stored outcome-model prediction for a QB who plays every one of 10 games."""
    session.add(
        PlayerOutlookRow(
            season=SEASON,
            week=week,
            player_id=player_id,
            position="QB",
            standard_points=points,
            receptions=0.0,
            games_share=1.0,
            games_left=10,
            spread=3.0,
            trained_through=SEASON - 1,
            created_at=datetime(SEASON, 10, 15, tzinfo=UTC),
        )
    )
    session.flush()
