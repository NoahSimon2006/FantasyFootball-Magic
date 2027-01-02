"""Database tables for Sleeper data, plus injury reports and usage from nflverse.

Data minimization: we store Sleeper *ids* needed to crawl and to value trades, never
usernames, display names, avatars, or league names of other people.
"""

from datetime import date, datetime
from typing import Any

from sqlalchemy import ForeignKey, Index, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Player(Base):
    """NFL players from Sleeper's daily `/players/nfl` dump (fantasy positions only)."""

    __tablename__ = "players"

    player_id: Mapped[str] = mapped_column(primary_key=True)
    full_name: Mapped[str]
    position: Mapped[str | None]
    team: Mapped[str | None]
    age: Mapped[int | None]
    years_exp: Mapped[int | None]
    status: Mapped[str | None]
    injury_status: Mapped[str | None]
    injury_body_part: Mapped[str | None]
    # Place on the team's depth chart: ("QB", 1) is the starting quarterback. Sleeper blanks
    # the position for some hurt players, so never read "no position" as "not a starter".
    depth_chart_position: Mapped[str | None]
    depth_chart_order: Mapped[int | None]
    updated_at: Mapped[datetime]


class ProjectionSnapshot(Base):
    """Weekly projected points as fetched on `snapshot_date`.

    Append-only by date: re-fetching on the same day overwrites that day's row, but never
    an earlier day's, so "projection movers" can compare today against last week.
    """

    __tablename__ = "projection_snapshots"

    snapshot_date: Mapped[date] = mapped_column(primary_key=True)
    season: Mapped[int] = mapped_column(primary_key=True)
    week: Mapped[int] = mapped_column(primary_key=True)
    player_id: Mapped[str] = mapped_column(primary_key=True)
    pts_ppr: Mapped[float]
    pts_half_ppr: Mapped[float]
    pts_std: Mapped[float]
    # NULL in snapshots taken before 2027-01-02, which didn't store the schedule.
    opponent: Mapped[str | None]
    game_date: Mapped[date | None]


class PlayerWeekPoints(Base):
    """What a player actually scored in one game, in the formats Sleeper provides.

    Only games played have a row, so counting rows counts games.
    """

    __tablename__ = "player_week_points"

    season: Mapped[int] = mapped_column(primary_key=True)
    week: Mapped[int] = mapped_column(primary_key=True)
    player_id: Mapped[str] = mapped_column(primary_key=True)
    game_date: Mapped[date | None]
    pts_ppr: Mapped[float]
    pts_half_ppr: Mapped[float]
    pts_std: Mapped[float]


class InjuryReport(Base):
    """One player on a team's weekly injury report (nflverse, CC-BY-4.0).

    All positions are stored, because a team with no rows at all for a week hasn't posted its
    report. That must never be confused with "this player isn't on the report".
    """

    __tablename__ = "injury_reports"

    season: Mapped[int] = mapped_column(primary_key=True)
    week: Mapped[int] = mapped_column(primary_key=True)
    gsis_id: Mapped[str] = mapped_column(primary_key=True)  # the NFL's player id
    player_id: Mapped[str | None] = mapped_column(index=True)  # Sleeper's; NULL = no match
    full_name: Mapped[str]
    team: Mapped[str]
    injury: Mapped[str | None]
    non_injury_reason: Mapped[str | None]  # e.g. "resting player"; set only without an injury
    practice_status: Mapped[str | None]  # "full" | "limited" | "did_not_participate"
    game_status: Mapped[str | None]  # "Questionable" | "Doubtful" | "Out"
    source_updated_at: Mapped[datetime | None]  # when nflverse published the file


class PlayerWeekUsage(Base):
    """One player's passes, carries and targets in one game (nflverse, CC-BY-4.0).

    `team` is who he played for that week, so a traded player's shares stay correct.
    """

    __tablename__ = "player_week_usage"
    __table_args__ = (Index("ix_player_week_usage_season_team", "season", "team"),)

    season: Mapped[int] = mapped_column(primary_key=True)
    week: Mapped[int] = mapped_column(primary_key=True)
    gsis_id: Mapped[str] = mapped_column(primary_key=True)
    player_id: Mapped[str | None] = mapped_column(index=True)
    full_name: Mapped[str]
    team: Mapped[str]
    pass_attempts: Mapped[int]
    carries: Mapped[int]
    targets: Mapped[int]
    source_updated_at: Mapped[datetime | None]


class PlayerOutlookRow(Base):
    """What the experimental outcome model expects of a player from one week on.

    Written by `python -m outcome_model publish`; the API only reads it. Every row of a season
    comes from a model trained on earlier seasons, so no row has seen its own answer.
    """

    __tablename__ = "player_outlooks"

    season: Mapped[int] = mapped_column(primary_key=True)
    week: Mapped[int] = mapped_column(primary_key=True)  # the first week still to be played
    player_id: Mapped[str] = mapped_column(primary_key=True)
    position: Mapped[str]
    standard_points: Mapped[float]  # per game played, without reception points
    receptions: Mapped[float]  # per game played
    games_share: Mapped[float]  # share of the remaining games he is expected to play
    games_left: Mapped[int]
    spread: Mapped[float]  # standard deviation of his rest-of-season points per game
    trained_through: Mapped[int]  # the newest season the model learned from
    created_at: Mapped[datetime]


class CrawlUser(Base):
    """A Sleeper user id in the crawl frontier. Only the id is stored."""

    __tablename__ = "crawl_users"

    user_id: Mapped[str] = mapped_column(primary_key=True)
    discovered_at: Mapped[datetime] = mapped_column(server_default=func.now())
    # NULL = still waiting in the frontier; set once this user's leagues were fetched.
    leagues_fetched_at: Mapped[datetime | None]


class League(Base):
    """A Sleeper league and the settings that decide which value format it belongs to."""

    __tablename__ = "leagues"
    __table_args__ = (Index("ix_leagues_season_type", "season", "league_type"),)

    league_id: Mapped[str] = mapped_column(primary_key=True)
    season: Mapped[int]
    status: Mapped[str]
    # Sleeper settings.type: 0 = redraft (validated by the crawler), 1 keeper, 2 dynasty.
    league_type: Mapped[int | None]
    total_rosters: Mapped[int]
    ppr: Mapped[float]  # points per reception: 0, 0.5, 1
    is_superflex: Mapped[bool]
    trade_deadline: Mapped[int | None]
    previous_league_id: Mapped[str | None]
    # Sleeper's `roster_positions` (e.g. ["QB","RB","RB","WR","WR","TE","FLEX","BN",...]).
    # Needed to rebuild a league's lineup slots for the grade-validation snapshots. NULL until
    # the crawler or the roster-snapshot job sees the league's full settings.
    roster_positions: Mapped[list[str] | None] = mapped_column(JSONB)
    discovered_at: Mapped[datetime] = mapped_column(server_default=func.now())
    # Crawl progress: NULL = not done yet. Lets every job resume where it stopped.
    members_fetched_at: Mapped[datetime | None]
    trades_fetched_through_week: Mapped[int] = mapped_column(default=0, server_default="0")
    trades_fetched_at: Mapped[datetime | None]

    # Mirrors the trades.league_id FK's ON DELETE CASCADE. With the default cascade, deleting
    # a league made the ORM set each trade's league_id to NULL first, which the NOT NULL
    # column rejects; passive_deletes leaves unloaded trades to the database's cascade.
    trades: Mapped[list["Trade"]] = relationship(
        back_populates="league", cascade="all, delete-orphan", passive_deletes=True
    )


class ValidationLeague(Base):
    """A league drawn (once, with a fixed seed) for the grade-validation study.

    Storing the draw makes the sample fixed and reproducible: later snapshots follow the
    same leagues instead of whichever the crawler happens to know that week.
    """

    __tablename__ = "validation_leagues"

    league_id: Mapped[str] = mapped_column(
        ForeignKey("leagues.league_id", ondelete="CASCADE"), primary_key=True
    )
    sampled_at: Mapped[datetime] = mapped_column(server_default=func.now())
    reason: Mapped[str]  # e.g. "seed=2026 type0 in_season >=8 teams no-IDP"


class LeagueRosterSnapshot(Base):
    """One roster of a validation league as it stood on `snapshot_date`. Append-only by date.

    Ids and numbers only: no owner id, display name, or team name. Differencing two dates'
    `max_points_for` gives each team's best-possible-lineup points over that window, which is
    the target the team grades are scored against. Re-running on the same day overwrites
    that day's rows, never an earlier day's.
    """

    __tablename__ = "league_roster_snapshots"

    snapshot_date: Mapped[date] = mapped_column(primary_key=True)
    league_id: Mapped[str] = mapped_column(
        ForeignKey("leagues.league_id", ondelete="CASCADE"), primary_key=True
    )
    roster_id: Mapped[int] = mapped_column(primary_key=True)
    players: Mapped[list[str]] = mapped_column(JSONB)
    starters: Mapped[list[str]] = mapped_column(JSONB)
    wins: Mapped[int]
    losses: Mapped[int]
    ties: Mapped[int]
    points_for: Mapped[float]
    max_points_for: Mapped[float | None]  # NULL when Sleeper omits ppts
    fetched_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Trade(Base):
    """A completed trade. `raw` keeps Sleeper's full payload so we can re-derive assets."""

    __tablename__ = "trades"

    transaction_id: Mapped[str] = mapped_column(primary_key=True)
    league_id: Mapped[str] = mapped_column(
        ForeignKey("leagues.league_id", ondelete="CASCADE"), index=True
    )
    season: Mapped[int]
    week: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(index=True)
    roster_ids: Mapped[list[int]] = mapped_column(JSONB)
    raw: Mapped[dict[str, Any]] = mapped_column(JSONB)
    ingested_at: Mapped[datetime] = mapped_column(server_default=func.now())

    league: Mapped[League] = relationship(back_populates="trades")
    assets: Mapped[list["TradeAsset"]] = relationship(
        back_populates="trade", cascade="all, delete-orphan", passive_deletes=True
    )


class TradeAsset(Base):
    """One thing that changed hands in a trade: a player, a draft pick, or FAAB dollars."""

    __tablename__ = "trade_assets"

    id: Mapped[int] = mapped_column(primary_key=True)
    transaction_id: Mapped[str] = mapped_column(
        ForeignKey("trades.transaction_id", ondelete="CASCADE"), index=True
    )
    asset_type: Mapped[str]  # "player" | "pick" | "faab"
    from_roster_id: Mapped[int | None]
    to_roster_id: Mapped[int]
    player_id: Mapped[str | None] = mapped_column(index=True)
    pick_season: Mapped[int | None]
    pick_round: Mapped[int | None]
    faab_amount: Mapped[int | None]

    trade: Mapped[Trade] = relationship(back_populates="assets")
