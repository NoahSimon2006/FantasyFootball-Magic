"""The grade-validation study's data: a fixed random sample of leagues, and dated roster snapshots.

Why this exists: the league analyzer grades every team, and the only honest way to show the
grades mean something is to predict, then compare with what happened. So on one day (T0) we
record every roster of a fixed sample of redraft leagues, and on a later day (T1) record them
again; the change in each team's `max_points_for` (the points of its best possible lineups,
which removes managers' start/sit mistakes) is the target the grades are scored against.

Two jobs, both bounded by a Sleeper request budget and safe to stop and rerun:

* `sample_leagues` draws the sample into `validation_leagues`. Candidates are walked in an
  order fixed by the seed (md5 of "seed:league_id"), never by chance or by crawl order, so the
  same seed over the same candidate set always yields the same leagues, and a rerun continues
  the same sequence instead of drawing a new one. Leagues with IDP slots are skipped because
  the value model has no IDP projections; the slots live in `roster_positions`, which most
  crawled rows lack, so it's fetched (1 request) the first time a candidate comes up.
* `snapshot_rosters` stores one `league_roster_snapshots` row per roster for a given day (1
  request per league). A league already snapshotted that day is skipped, so an interrupted run
  resumes; `refresh=True` re-fetches it and overwrites that day's rows. Earlier days are never
  touched.

Data minimization: ids and numbers only. Owner ids, usernames, display names and team names
are never stored or logged (log lines name a league by its Sleeper `league_id` only).
"""

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import String, exists, func, literal, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.db.models import League, LeagueRosterSnapshot, ValidationLeague
from app.ingest.crawl import MAX_FAILURES_IN_A_ROW, REDRAFT_LEAGUE_TYPE
from app.sleeper.client import SleeperClient, SleeperError, SleeperUnavailableError
from app.sleeper.models import SleeperRoster

logger = logging.getLogger(__name__)

# Individual-defensive-player slots. The value model has no IDP projections, so a league with
# any of these can't be graded. DE/DT/CB/S are the per-position variants some commissioners use
# instead of the grouped DL/DB slots.
IDP_SLOTS = frozenset({"DL", "LB", "DB", "IDP_FLEX", "DE", "DT", "CB", "S"})

# Fewer teams than this makes a within-league rank correlation too coarse to mean much.
MIN_TEAMS = 8

SAMPLE_STATUS = "in_season"


@dataclass(frozen=True)
class SampleStats:
    """What one `sample_leagues` run did."""

    target: int  # the sample size asked for
    sampled: int  # leagues in `validation_leagues` now, from this and earlier runs
    added: int  # of those, added by this run
    skipped_idp: int  # candidates walked past because they have IDP slots
    skipped_unknown_positions: int  # walked past: Sleeper has no roster_positions for them
    skipped_small: int  # otherwise-eligible leagues with fewer than MIN_TEAMS teams
    leagues_failed: int  # candidates Sleeper failed on this run (retried by the next run)
    requests_used: int  # Sleeper requests made, retries included


@dataclass(frozen=True)
class SnapshotStats:
    """What one `snapshot_rosters` run did."""

    snapshot_date: date
    leagues_snapshotted: int  # leagues fetched and stored by this run
    rosters_written: int  # roster rows inserted or overwritten
    leagues_failed: int  # leagues Sleeper failed on or returned no rosters for
    leagues_already_done: int  # leagues skipped: already snapshotted on this date
    leagues_remaining: int  # sample leagues still without a snapshot for this date
    requests_used: int  # Sleeper requests made, retries included


def has_idp_slots(roster_positions: Sequence[str]) -> bool:
    return any(slot in IDP_SLOTS for slot in roster_positions)


def sample_leagues(
    session: Session,
    client: SleeperClient,
    *,
    season: int,
    target: int,
    seed: int,
    max_requests: int,
    batch_size: int = 200,
) -> SampleStats:
    """Add leagues to `validation_leagues` until it holds `target`, or the budget runs out.

    Candidates are redraft (`league_type` 0) leagues of `season` that are in season with at
    least `MIN_TEAMS` teams, walked in the order of md5("<seed>:<league_id>"). A candidate
    whose `roster_positions` is unknown costs one request to find out (the answer is stored on
    the league either way, so no league is ever asked about twice); one with IDP slots is
    skipped. Leagues already sampled count toward `target` and are never added again, so a
    rerun with the same seed continues the same sequence.

    The walk stops at the first candidate it can't afford to look up, rather than skipping on
    to later ones, so what's been sampled is always a prefix of the seed's sequence (a league
    Sleeper fails on is the one exception: it's left for the next run, so a later league may be
    sampled first). After `MAX_FAILURES_IN_A_ROW` failures in a row the run stops early.

    Raises:
        ValueError: if `target` or `batch_size` is below 1.
    """
    if target < 1:
        raise ValueError(f"target must be at least 1, got {target}")
    if batch_size < 1:
        raise ValueError(f"batch_size must be at least 1, got {batch_size}")
    requests_at_start = client.requests_made  # counts every attempt, retries included
    reason = f"seed={seed} type0 in_season >={MIN_TEAMS} teams no-IDP"
    order_key = func.md5(literal(f"{seed}:", String) + League.league_id)
    eligible = (
        League.league_type == REDRAFT_LEAGUE_TYPE,
        League.season == season,
        League.status == SAMPLE_STATUS,
    )
    not_sampled = ~exists().where(ValidationLeague.league_id == League.league_id)

    sampled = session.execute(select(func.count()).select_from(ValidationLeague)).scalar_one()
    added = skipped_idp = skipped_unknown = leagues_failed = failures_in_a_row = 0
    cursor: tuple[str, str] | None = None  # (order key, league_id) of the last candidate seen
    out_of_budget = False

    while sampled < target and not out_of_budget and failures_in_a_row < MAX_FAILURES_IN_A_ROW:
        query = (
            select(League.league_id, League.roster_positions, order_key.label("order_key"))
            .where(*eligible, League.total_rosters >= MIN_TEAMS, not_sampled)
            .order_by(order_key, League.league_id)
            .limit(batch_size)
        )
        if cursor is not None:
            query = query.where(tuple_(order_key, League.league_id) > tuple_(*cursor))
        batch = session.execute(query).all()
        if not batch:
            break  # every candidate has been looked at
        for league_id, positions, key in batch:
            if sampled >= target or failures_in_a_row >= MAX_FAILURES_IN_A_ROW:
                break
            cursor = (key, league_id)
            if positions is None:
                if client.requests_made - requests_at_start + 1 > max_requests:
                    out_of_budget = True
                    break
                try:
                    positions = _fetch_roster_positions(session, client, league_id)
                except SleeperUnavailableError as exc:
                    leagues_failed += 1
                    failures_in_a_row += 1
                    logger.warning(
                        "Sleeper unavailable for league %s; leaving it for the next run: %s",
                        league_id,
                        exc,
                    )
                    if failures_in_a_row >= MAX_FAILURES_IN_A_ROW:
                        logger.error(
                            "Sleeper failed %d times in a row, so it's likely down or "
                            "throttling us; stopping this sample early (finished work is saved)",
                            failures_in_a_row,
                        )
                    continue
                failures_in_a_row = 0
            if not positions:  # Sleeper has none, so IDP can't be ruled out
                skipped_unknown += 1
            elif has_idp_slots(positions):
                skipped_idp += 1
            else:
                session.execute(
                    insert(ValidationLeague)
                    .values(league_id=league_id, reason=reason)
                    .on_conflict_do_nothing(index_elements=[ValidationLeague.league_id])
                )
                sampled += 1
                added += 1
            session.commit()  # progress survives a crash or Ctrl+C; one league at most is lost
    session.commit()

    skipped_small = session.execute(
        select(func.count()).select_from(League).where(*eligible, League.total_rosters < MIN_TEAMS)
    ).scalar_one()
    return SampleStats(
        target=target,
        sampled=sampled,
        added=added,
        skipped_idp=skipped_idp,
        skipped_unknown_positions=skipped_unknown,
        skipped_small=skipped_small,
        leagues_failed=leagues_failed,
        requests_used=client.requests_made - requests_at_start,
    )


def _fetch_roster_positions(session: Session, client: SleeperClient, league_id: str) -> list[str]:
    """Ask Sleeper for the league's slots and store them on the `leagues` row.

    A league Sleeper doesn't know (404) or sends no slots for is stored as `[]`: the answer is
    final for this study, and storing it keeps the next run from asking again.
    """
    league = client.get_league(league_id)
    positions = [] if league is None else list(league.roster_positions or [])
    session.execute(
        update(League).where(League.league_id == league_id).values(roster_positions=positions)
    )
    return positions


def snapshot_rosters(
    session: Session,
    client: SleeperClient,
    *,
    snapshot_date: date,
    max_requests: int,
    refresh: bool = False,
    batch_size: int = 25,
) -> SnapshotStats:
    """Store `snapshot_date`'s rosters of every league in `validation_leagues`.

    One request per league. Leagues already snapshotted on `snapshot_date` are skipped (so an
    interrupted run resumes where it stopped) unless `refresh` is set, which fetches them again
    and overwrites that day's rows. Rows are keyed on (date, league, roster), so a repeat never
    adds duplicates and never touches another day's rows. Each league is stored and committed
    on its own; a league is only started when the budget covers it.

    A league Sleeper fails on, or answers with no rosters (deleted), is logged by its id and
    skipped; the rest of the batch carries on. After `MAX_FAILURES_IN_A_ROW` failures in a row
    the run stops early, since Sleeper is then likely down or throttling us.

    Raises:
        ValueError: if `batch_size` is below 1.
    """
    if batch_size < 1:
        raise ValueError(f"batch_size must be at least 1, got {batch_size}")
    requests_at_start = client.requests_made
    done_today = exists().where(
        LeagueRosterSnapshot.league_id == ValidationLeague.league_id,
        LeagueRosterSnapshot.snapshot_date == snapshot_date,
    )
    leagues_snapshotted = rosters_written = leagues_failed = failures_in_a_row = 0
    last_league_id = ""  # leagues are walked in id order; this is where the last batch ended
    out_of_budget = False

    while not out_of_budget and failures_in_a_row < MAX_FAILURES_IN_A_ROW:
        query = (
            select(ValidationLeague.league_id)
            .where(ValidationLeague.league_id > last_league_id)
            .order_by(ValidationLeague.league_id)
            .limit(batch_size)
            .with_for_update(skip_locked=True)
        )
        if not refresh:
            query = query.where(~done_today)
        league_ids = session.scalars(query).all()
        if not league_ids:
            break
        for league_id in league_ids:
            last_league_id = league_id
            if client.requests_made - requests_at_start + 1 > max_requests:
                out_of_budget = True
                break
            try:
                rosters = client.get_league_rosters(league_id)
            except SleeperUnavailableError as exc:
                leagues_failed += 1
                failures_in_a_row += 1
                logger.warning(
                    "Sleeper unavailable for league %s; leaving it for the next run: %s",
                    league_id,
                    exc,
                )
                if failures_in_a_row >= MAX_FAILURES_IN_A_ROW:
                    logger.error(
                        "Sleeper failed %d times in a row, so it's likely down or throttling "
                        "us; stopping this snapshot early (finished leagues are saved)",
                        failures_in_a_row,
                    )
                    break
                continue
            except SleeperError as exc:  # e.g. a response that isn't a list: this league only
                leagues_failed += 1
                logger.warning("Skipping league %s: %s", league_id, exc)
                continue
            failures_in_a_row = 0
            if not rosters:
                leagues_failed += 1
                logger.warning("Skipping league %s: Sleeper returned no rosters", league_id)
                continue
            rosters_written += _upsert_snapshot(session, league_id, snapshot_date, rosters)
            session.commit()
            leagues_snapshotted += 1
        session.commit()  # releases the locks on leagues that were claimed but not reached
    session.commit()

    sample_size = session.execute(select(func.count()).select_from(ValidationLeague)).scalar_one()
    snapshotted_total = session.execute(
        select(func.count()).select_from(ValidationLeague).where(done_today)
    ).scalar_one()
    return SnapshotStats(
        snapshot_date=snapshot_date,
        leagues_snapshotted=leagues_snapshotted,
        rosters_written=rosters_written,
        leagues_failed=leagues_failed,
        leagues_already_done=snapshotted_total - leagues_snapshotted if not refresh else 0,
        leagues_remaining=sample_size - snapshotted_total,
        requests_used=client.requests_made - requests_at_start,
    )


def _upsert_snapshot(
    session: Session, league_id: str, snapshot_date: date, rosters: Sequence[SleeperRoster]
) -> int:
    """Write one row per roster for `snapshot_date`, overwriting that day's existing rows.

    Only ids and numbers are copied; the roster's `owner_id` and co-owners are deliberately
    left behind. Returns the number of rows written.
    """
    by_roster_id = {
        roster.roster_id: {
            "snapshot_date": snapshot_date,
            "league_id": league_id,
            "roster_id": roster.roster_id,
            "players": roster.players or [],
            "starters": roster.starters or [],
            "wins": roster.settings.wins,
            "losses": roster.settings.losses,
            "ties": roster.settings.ties,
            "points_for": roster.settings.points_for,
            "max_points_for": roster.settings.max_points_for,
        }
        for roster in rosters
    }
    statement = insert(LeagueRosterSnapshot).values(list(by_roster_id.values()))
    session.execute(
        statement.on_conflict_do_update(
            index_elements=[
                LeagueRosterSnapshot.snapshot_date,
                LeagueRosterSnapshot.league_id,
                LeagueRosterSnapshot.roster_id,
            ],
            set_={
                column: getattr(statement.excluded, column)
                for column in (
                    "players",
                    "starters",
                    "wins",
                    "losses",
                    "ties",
                    "points_for",
                    "max_points_for",
                )
            }
            | {"fetched_at": func.now()},
        )
    )
    return len(by_roster_id)
