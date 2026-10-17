"""The grade-validation data jobs: the seeded league sample and the dated roster snapshots.

Sleeper is faked by `FakeSleeper` (no network, no real waiting); the database is the real test
Postgres, and everything a test writes is rolled back afterwards. League and roster ids are
anonymized test ids, never real ones.
"""

import hashlib
import logging
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime
from typing import Any

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.db.models import CrawlUser, League, LeagueRosterSnapshot, ValidationLeague
from app.ingest import __main__ as cli
from app.ingest.crawl import crawl_leagues
from app.ingest.rosters import (
    SampleStats,
    SnapshotStats,
    has_idp_slots,
    sample_leagues,
    snapshot_rosters,
)
from app.sleeper.client import SleeperClient
from tests import seed
from tests.ingest.fake_sleeper_crawl import FakeSleeper, make_client, make_league
from tests.sleeper.helpers import load_fixture

SEASON = 2026
DAY_1 = date(2026, 10, 20)
DAY_2 = date(2026, 10, 27)
OFFENSE = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "K", "DEF", "BN", "BN"]
WITH_IDP = [*OFFENSE, "DL", "LB", "DB"]
# Test league ids look like Sleeper's (18 digits) but belong to no real league.
FIRST_ID = 1_000_000_000_000_000_000


@pytest.fixture
def fake() -> FakeSleeper:
    return FakeSleeper()


@pytest.fixture
def client(fake: FakeSleeper) -> Iterator[SleeperClient]:
    with make_client(fake) as client:
        yield client


def league_id(number: int) -> str:
    return str(FIRST_ID + number)


def add_candidate(
    session: Session,
    number: int,
    *,
    positions: list[str] | None = OFFENSE,
    total_rosters: int = 12,
    league_type: int | None = 0,
    status: str = "in_season",
    season: int = SEASON,
) -> str:
    """A crawled league. `positions=None` is a league the crawler stored without its slots."""
    lid = league_id(number)
    session.add(
        League(
            league_id=lid,
            season=season,
            status=status,
            league_type=league_type,
            total_rosters=total_rosters,
            ppr=1.0,
            is_superflex=False,
            roster_positions=positions,
        )
    )
    session.flush()
    return lid


def add_candidates(session: Session, count: int) -> list[str]:
    return [add_candidate(session, number) for number in range(count)]


def sleeper_has_league(fake: FakeSleeper, lid: str, positions: list[str] | None) -> None:
    """`GET /league/<id>` answers with these slots (or none at all)."""
    league = make_league(lid)
    if positions is None:
        del league["roster_positions"]
    else:
        league["roster_positions"] = positions
    fake.routes[f"/league/{lid}"] = league


def sleeper_has_rosters(fake: FakeSleeper, lid: str, *, points_for_bump: int = 0) -> None:
    """`GET /league/<id>/rosters` answers with the 12 real (anonymized) fixture rosters."""
    rosters: list[dict[str, Any]] = load_fixture("league_rosters.json")
    for roster in rosters:
        roster["league_id"] = lid
        roster["settings"]["fpts"] += points_for_bump
    fake.routes[f"/league/{lid}/rosters"] = rosters


def sampled_ids(session: Session) -> set[str]:
    return set(session.scalars(select(ValidationLeague.league_id)))


def expected_order(seed_value: int, ids: list[str]) -> list[str]:
    """The sequence the spec promises: ids sorted by md5("<seed>:<league_id>")."""
    return sorted(ids, key=lambda i: hashlib.md5(f"{seed_value}:{i}".encode()).hexdigest())


def sample(
    session: Session,
    client: SleeperClient,
    *,
    target: int = 400,
    seed_value: int = 2026,
    max_requests: int = 100,
    batch_size: int = 200,
) -> SampleStats:
    return sample_leagues(
        session,
        client,
        season=SEASON,
        target=target,
        seed=seed_value,
        max_requests=max_requests,
        batch_size=batch_size,
    )


def snapshot(
    session: Session,
    client: SleeperClient,
    *,
    day: date = DAY_1,
    max_requests: int = 100,
    refresh: bool = False,
) -> SnapshotStats:
    return snapshot_rosters(
        session, client, snapshot_date=day, max_requests=max_requests, refresh=refresh
    )


def snapshot_row_count(session: Session) -> int:
    return session.execute(select(func.count()).select_from(LeagueRosterSnapshot)).scalar_one()


# --- The sample -----------------------------------------------------------------------------


def test_the_sample_follows_the_seeds_md5_order(db_session: Session, client: SleeperClient) -> None:
    ids = add_candidates(db_session, 30)

    sample(db_session, client, target=5)

    assert sampled_ids(db_session) == set(expected_order(2026, ids)[:5])


def test_the_same_seed_over_the_same_candidates_draws_the_same_leagues(
    db_session: Session, client: SleeperClient
) -> None:
    add_candidates(db_session, 30)
    sample(db_session, client, target=5)
    first_draw = sampled_ids(db_session)
    db_session.execute(delete(ValidationLeague))

    sample(db_session, client, target=5)

    assert sampled_ids(db_session) == first_draw


def test_a_different_seed_draws_different_leagues(
    db_session: Session, client: SleeperClient
) -> None:
    add_candidates(db_session, 30)
    sample(db_session, client, target=5, seed_value=2026)
    seed_2026 = sampled_ids(db_session)
    db_session.execute(delete(ValidationLeague))

    sample(db_session, client, target=5, seed_value=7)

    assert sampled_ids(db_session) != seed_2026


def test_each_sampled_league_records_the_seed_and_the_rules_it_passed(
    db_session: Session, client: SleeperClient
) -> None:
    add_candidates(db_session, 3)

    sample(db_session, client, target=1, seed_value=2026)

    assert db_session.scalar(select(ValidationLeague.reason)) == (
        "seed=2026 type0 in_season >=8 teams no-IDP"
    )


def test_only_in_season_redraft_leagues_of_the_season_are_candidates(
    db_session: Session, client: SleeperClient
) -> None:
    keeper = add_candidate(db_session, 1, league_type=1)
    dynasty = add_candidate(db_session, 2, league_type=2)
    untyped = add_candidate(db_session, 3, league_type=None)
    last_year = add_candidate(db_session, 4, season=2025)
    drafting = add_candidate(db_session, 5, status="drafting")
    good = add_candidate(db_session, 6)

    sample(db_session, client)

    assert sampled_ids(db_session) == {good}, (keeper, dynasty, untyped, last_year, drafting)


def test_leagues_with_idp_slots_are_skipped_and_counted(
    db_session: Session, client: SleeperClient
) -> None:
    add_candidate(db_session, 1, positions=WITH_IDP)
    add_candidate(db_session, 2, positions=[*OFFENSE, "IDP_FLEX"])
    good = add_candidate(db_session, 3)

    stats = sample(db_session, client)

    assert (sampled_ids(db_session), stats.skipped_idp) == ({good}, 2)


@pytest.mark.parametrize("slot", ["DL", "LB", "DB", "IDP_FLEX"])
def test_each_idp_slot_marks_a_league_as_idp(slot: str) -> None:
    assert has_idp_slots([*OFFENSE, slot])


def test_a_standard_offensive_league_has_no_idp_slots() -> None:
    assert not has_idp_slots(OFFENSE)


def test_leagues_under_8_teams_are_skipped_and_counted(
    db_session: Session, client: SleeperClient
) -> None:
    add_candidate(db_session, 1, total_rosters=6)
    add_candidate(db_session, 2, total_rosters=7)
    eight = add_candidate(db_session, 3, total_rosters=8)

    stats = sample(db_session, client)

    assert (sampled_ids(db_session), stats.skipped_small) == ({eight}, 2)


def test_a_league_without_stored_slots_costs_one_request_to_fill_in(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = add_candidate(db_session, 1, positions=None)
    sleeper_has_league(fake, lid, OFFENSE)

    stats = sample(db_session, client)

    assert (fake.requests, stats.requests_used) == ([f"/league/{lid}"], 1)


def test_filled_in_slots_are_stored_on_the_league(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = add_candidate(db_session, 1, positions=None)
    sleeper_has_league(fake, lid, OFFENSE)

    sample(db_session, client)

    assert db_session.get_one(League, lid).roster_positions == OFFENSE


def test_an_idp_league_found_by_the_lookup_is_skipped_and_never_asked_about_again(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = add_candidate(db_session, 1, positions=None)
    sleeper_has_league(fake, lid, WITH_IDP)
    sample(db_session, client)

    stats = sample(db_session, client)

    assert (fake.requests, stats.skipped_idp, sampled_ids(db_session)) == (
        [f"/league/{lid}"],
        1,
        set(),
    )


def test_a_league_sleeper_does_not_know_is_skipped_and_never_asked_about_again(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = add_candidate(db_session, 1, positions=None)
    fake.routes[f"/league/{lid}"] = None  # Sleeper's 404-style null body
    sample(db_session, client)

    stats = sample(db_session, client)

    assert (fake.requests, stats.skipped_unknown_positions, sampled_ids(db_session)) == (
        [f"/league/{lid}"],
        1,
        set(),
    )


def test_a_league_sleeper_sends_no_slots_for_cannot_be_ruled_idp_free(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = add_candidate(db_session, 1, positions=None)
    sleeper_has_league(fake, lid, None)

    stats = sample(db_session, client)

    assert (stats.skipped_unknown_positions, sampled_ids(db_session)) == (1, set())


def test_leagues_already_sampled_count_toward_the_target_and_are_not_added_again(
    db_session: Session, client: SleeperClient
) -> None:
    add_candidates(db_session, 10)
    sample(db_session, client, target=3)

    stats = sample(db_session, client, target=3)

    assert (stats.added, stats.sampled, len(sampled_ids(db_session))) == (0, 3, 3)


def test_a_rerun_with_a_larger_target_continues_the_same_sequence(
    db_session: Session, client: SleeperClient
) -> None:
    ids = add_candidates(db_session, 20)
    sample(db_session, client, target=3)

    stats = sample(db_session, client, target=7)

    assert (stats.added, sampled_ids(db_session)) == (4, set(expected_order(2026, ids)[:7]))


def test_a_sample_built_in_small_batches_matches_one_built_in_a_single_batch(
    db_session: Session, client: SleeperClient
) -> None:
    ids = add_candidates(db_session, 20)

    sample(db_session, client, target=9, batch_size=2)

    assert sampled_ids(db_session) == set(expected_order(2026, ids)[:9])


def test_the_target_is_not_exceeded_when_there_are_more_candidates(
    db_session: Session, client: SleeperClient
) -> None:
    add_candidates(db_session, 10)

    stats = sample(db_session, client, target=4)

    assert (stats.sampled, len(sampled_ids(db_session))) == (4, 4)


def test_fewer_candidates_than_the_target_samples_all_of_them(
    db_session: Session, client: SleeperClient
) -> None:
    add_candidates(db_session, 3)

    stats = sample(db_session, client, target=400)

    assert (stats.sampled, stats.target) == (3, 400)


def test_the_request_budget_is_respected_and_the_sample_stays_a_prefix_of_the_sequence(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    ids = [add_candidate(db_session, number, positions=None) for number in range(6)]
    for lid in ids:
        sleeper_has_league(fake, lid, OFFENSE)

    stats = sample(db_session, client, max_requests=2)

    assert (stats.requests_used, sampled_ids(db_session)) == (2, set(expected_order(2026, ids)[:2]))


def test_a_later_run_picks_up_where_a_spent_budget_stopped(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    ids = [add_candidate(db_session, number, positions=None) for number in range(6)]
    for lid in ids:
        sleeper_has_league(fake, lid, OFFENSE)
    sample(db_session, client, max_requests=2)

    sample(db_session, client, max_requests=3)

    assert sampled_ids(db_session) == set(expected_order(2026, ids)[:5])


def test_leagues_with_known_slots_need_no_budget(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    add_candidates(db_session, 5)

    stats = sample(db_session, client, max_requests=0)

    assert (stats.sampled, stats.requests_used, fake.requests) == (5, 0, [])


def test_a_league_sleeper_fails_on_is_skipped_and_the_rest_carry_on(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    ids = [add_candidate(db_session, number, positions=None) for number in range(4)]
    broken, *working = expected_order(2026, ids)
    fake.fail(f"/league/{broken}")
    for lid in working:
        sleeper_has_league(fake, lid, OFFENSE)

    stats = sample(db_session, client)

    assert (sampled_ids(db_session), stats.leagues_failed) == (set(working), 1)


def test_a_league_that_failed_is_sampled_by_a_later_run(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = add_candidate(db_session, 1, positions=None)
    fake.fail(f"/league/{lid}")
    sample(db_session, client)
    fake.failing.clear()
    sleeper_has_league(fake, lid, OFFENSE)

    sample(db_session, client)

    assert sampled_ids(db_session) == {lid}


def test_the_sample_stops_early_when_sleeper_keeps_failing(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    for number in range(10):
        lid = add_candidate(db_session, number, positions=None)
        fake.fail(f"/league/{lid}")

    stats = sample(db_session, client)

    assert stats.requests_used == 3


def test_a_target_below_one_is_rejected(db_session: Session, client: SleeperClient) -> None:
    with pytest.raises(ValueError, match="target"):
        sample(db_session, client, target=0)


# --- Roster snapshots -----------------------------------------------------------------------


def sampled_league_with_rosters(session: Session, fake: FakeSleeper, number: int = 1) -> str:
    lid = add_candidate(session, number)
    seed.add_validation_league(session, lid)
    sleeper_has_rosters(fake, lid)
    return lid


def test_a_snapshot_stores_one_row_per_roster(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    sampled_league_with_rosters(db_session, fake)

    stats = snapshot(db_session, client)

    assert (stats.rosters_written, snapshot_row_count(db_session)) == (12, 12)


def test_a_snapshot_row_carries_the_rosters_ids_record_and_points(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = sampled_league_with_rosters(db_session, fake)
    [roster, *_] = load_fixture("league_rosters.json")

    snapshot(db_session, client)

    row = db_session.get_one(LeagueRosterSnapshot, (DAY_1, lid, roster["roster_id"]))
    assert (
        row.players,
        row.starters,
        (row.wins, row.losses, row.ties),
        row.points_for,
        row.max_points_for,
    ) == (roster["players"], roster["starters"], (3, 2, 0), 650.8, 704.8)


def test_a_snapshot_is_dated_with_the_day_it_was_asked_for(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    sampled_league_with_rosters(db_session, fake)

    snapshot(db_session, client, day=DAY_2)

    assert set(db_session.scalars(select(LeagueRosterSnapshot.snapshot_date))) == {DAY_2}


def test_a_roster_without_ppts_stores_null_max_points_for(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = sampled_league_with_rosters(db_session, fake)
    for roster in fake.routes[f"/league/{lid}/rosters"]:
        del roster["settings"]["ppts"]
        del roster["settings"]["ppts_decimal"]

    snapshot(db_session, client)

    assert (
        db_session.scalar(
            select(func.count())
            .select_from(LeagueRosterSnapshot)
            .where(LeagueRosterSnapshot.max_points_for.is_(None))
        )
        == 12
    )


def test_a_roster_without_starters_or_players_stores_empty_lists(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = sampled_league_with_rosters(db_session, fake)
    fake.routes[f"/league/{lid}/rosters"] = [
        {"roster_id": 1, "players": None, "starters": None, "settings": {}}
    ]

    snapshot(db_session, client)

    row = db_session.get_one(LeagueRosterSnapshot, (DAY_1, lid, 1))
    assert (row.players, row.starters, row.wins, row.points_for) == ([], [], 0, 0.0)


def test_no_owner_or_team_name_reaches_the_snapshot_table() -> None:
    columns = {column.name for column in LeagueRosterSnapshot.__table__.columns}
    assert not {name for name in columns if "owner" in name or "name" in name or "user" in name}


def test_a_same_day_rerun_skips_leagues_already_done_and_adds_no_rows(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = sampled_league_with_rosters(db_session, fake)
    snapshot(db_session, client)

    stats = snapshot(db_session, client)

    assert (snapshot_row_count(db_session), fake.requests, stats.leagues_already_done) == (
        12,
        [f"/league/{lid}/rosters"],
        1,
    )


def test_a_same_day_refresh_overwrites_that_days_rows_and_adds_none(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = sampled_league_with_rosters(db_session, fake)
    snapshot(db_session, client)
    sleeper_has_rosters(fake, lid, points_for_bump=10)

    stats = snapshot(db_session, client, refresh=True)

    row = db_session.get_one(LeagueRosterSnapshot, (DAY_1, lid, 1))
    assert (snapshot_row_count(db_session), row.points_for, stats.rosters_written) == (
        12,
        660.8,
        12,
    )


def test_a_snapshot_on_another_day_keeps_the_earlier_days_rows_untouched(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = sampled_league_with_rosters(db_session, fake)
    snapshot(db_session, client, day=DAY_1)
    sleeper_has_rosters(fake, lid, points_for_bump=40)

    snapshot(db_session, client, day=DAY_2)

    first_day = db_session.get_one(LeagueRosterSnapshot, (DAY_1, lid, 1))
    second_day = db_session.get_one(LeagueRosterSnapshot, (DAY_2, lid, 1))
    assert (snapshot_row_count(db_session), first_day.points_for, second_day.points_for) == (
        24,
        650.8,
        690.8,
    )


def test_a_refresh_on_a_later_day_leaves_the_earlier_day_alone(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = sampled_league_with_rosters(db_session, fake)
    snapshot(db_session, client, day=DAY_1)
    sleeper_has_rosters(fake, lid, points_for_bump=40)
    snapshot(db_session, client, day=DAY_2)
    sleeper_has_rosters(fake, lid, points_for_bump=90)

    snapshot(db_session, client, day=DAY_2, refresh=True)

    assert db_session.get_one(LeagueRosterSnapshot, (DAY_1, lid, 1)).points_for == 650.8


def test_a_league_outside_the_sample_is_not_snapshotted(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    add_candidate(db_session, 9)  # crawled, never sampled

    snapshot(db_session, client)

    assert (fake.requests, snapshot_row_count(db_session)) == ([], 0)


def test_a_league_sleeper_fails_on_is_logged_and_the_batch_carries_on(
    db_session: Session,
    fake: FakeSleeper,
    client: SleeperClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    broken = sampled_league_with_rosters(db_session, fake, 1)
    working = sampled_league_with_rosters(db_session, fake, 2)
    fake.fail(f"/league/{broken}/rosters")

    with caplog.at_level(logging.WARNING, logger="app.ingest.rosters"):
        stats = snapshot(db_session, client)

    messages = [record.getMessage() for record in caplog.records]
    assert (
        stats.leagues_failed,
        set(db_session.scalars(select(LeagueRosterSnapshot.league_id))),
        any(broken in message for message in messages),
    ) == (1, {working}, True)


def test_a_league_that_returns_no_rosters_is_skipped_without_aborting(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    gone = sampled_league_with_rosters(db_session, fake, 1)
    working = sampled_league_with_rosters(db_session, fake, 2)
    fake.routes[f"/league/{gone}/rosters"] = None  # Sleeper's 404-style null body

    stats = snapshot(db_session, client)

    assert (stats.leagues_failed, stats.leagues_snapshotted) == (1, 1)
    assert set(db_session.scalars(select(LeagueRosterSnapshot.league_id))) == {working}


def test_a_failed_league_is_snapshotted_by_a_rerun(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    broken = sampled_league_with_rosters(db_session, fake, 1)
    fake.fail(f"/league/{broken}/rosters")
    snapshot(db_session, client)
    fake.failing.clear()

    snapshot(db_session, client)

    assert snapshot_row_count(db_session) == 12


def test_snapshots_stop_early_when_sleeper_keeps_failing(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    for number in range(8):
        lid = sampled_league_with_rosters(db_session, fake, number)
        fake.fail(f"/league/{lid}/rosters")

    stats = snapshot(db_session, client)

    assert stats.requests_used == 3


def test_the_snapshot_request_budget_is_respected_and_a_rerun_finishes_the_job(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    for number in range(5):
        sampled_league_with_rosters(db_session, fake, number)

    first = snapshot(db_session, client, max_requests=2)
    second = snapshot(db_session, client, max_requests=100)

    assert (
        first.requests_used,
        first.leagues_remaining,
        second.requests_used,
        second.leagues_remaining,
        snapshot_row_count(db_session),
    ) == (2, 3, 3, 0, 60)


def test_snapshots_in_small_batches_cover_every_league_once(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    for number in range(5):
        sampled_league_with_rosters(db_session, fake, number)

    stats = snapshot_rosters(
        db_session, client, snapshot_date=DAY_1, max_requests=100, batch_size=2
    )

    assert (stats.leagues_snapshotted, len(fake.requests)) == (5, 5)


def test_a_batch_size_below_one_is_rejected(db_session: Session, client: SleeperClient) -> None:
    with pytest.raises(ValueError, match="batch_size"):
        snapshot_rosters(db_session, client, snapshot_date=DAY_1, max_requests=1, batch_size=0)


# --- The crawler stores roster_positions ----------------------------------------------------


def crawl_one_user(session: Session, fake: FakeSleeper, client: SleeperClient) -> None:
    session.add(CrawlUser(user_id="user-1"))
    session.flush()
    for league in fake.routes[f"/user/user-1/leagues/nfl/{SEASON}"]:
        fake.add_members(league["league_id"], "user-1")  # redraft leagues get expanded
    crawl_leagues(session, client, seasons=[SEASON], max_requests=10)
    fake.requests.clear()


def test_the_crawler_stores_a_leagues_roster_positions(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = league_id(1)
    league = make_league(lid)
    league["roster_positions"] = WITH_IDP
    fake.add_leagues("user-1", SEASON, league)

    crawl_one_user(db_session, fake, client)

    assert db_session.get_one(League, lid).roster_positions == WITH_IDP


def test_a_league_the_crawler_sees_without_slots_gets_a_real_sql_null(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = league_id(1)
    league = make_league(lid)
    del league["roster_positions"]
    fake.add_leagues("user-1", SEASON, league)

    crawl_one_user(db_session, fake, client)

    assert (
        db_session.scalar(
            select(func.count())
            .select_from(League)
            .where(League.league_id == lid, League.roster_positions.is_(None))
        )
        == 1
    )


def test_the_crawler_fills_in_the_slots_of_a_known_league(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = add_candidate(db_session, 1, positions=None)
    fake.add_leagues("user-1", SEASON, make_league(lid))

    crawl_one_user(db_session, fake, client)

    assert db_session.get_one(League, lid).roster_positions is not None


def test_the_crawler_does_not_erase_slots_when_a_later_payload_lacks_them(
    db_session: Session, fake: FakeSleeper, client: SleeperClient
) -> None:
    lid = add_candidate(db_session, 1, positions=OFFENSE)
    league = make_league(lid)
    del league["roster_positions"]
    fake.add_leagues("user-1", SEASON, league)

    crawl_one_user(db_session, fake, client)

    assert db_session.get_one(League, lid).roster_positions == OFFENSE


# --- The CLI --------------------------------------------------------------------------------

NOW = datetime(2026, 10, 20, 23, 30, tzinfo=UTC)  # late on a UTC day: the date comes from here


@pytest.fixture
def cli_env(
    db_session: Session,
    fake: FakeSleeper,
    client: SleeperClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """main() runs against the fake Sleeper and the test's rolled-back database session."""

    @contextmanager
    def session_scope() -> Iterator[Session]:
        yield db_session

    fake.routes["/state/nfl"] = load_fixture("nfl_state.json")
    monkeypatch.setattr(cli, "configure_logging", lambda: None)
    monkeypatch.setattr(cli, "open_client", lambda: make_client(fake))  # main() closes it
    monkeypatch.setattr(cli, "session_scope", session_scope)
    monkeypatch.setattr(cli, "utc_now", lambda: NOW)


def test_the_sample_command_draws_with_its_flags(
    cli_env: None, db_session: Session, client: SleeperClient
) -> None:
    ids = add_candidates(db_session, 20)

    exit_code = cli.main(["sample", "--leagues", "4", "--seed", "7"])

    assert (exit_code, sampled_ids(db_session)) == (0, set(expected_order(7, ids)[:4]))


def test_the_sample_command_defaults_to_the_current_nfl_season(
    cli_env: None, db_session: Session
) -> None:
    add_candidate(db_session, 1, season=2025)
    current = add_candidate(db_session, 2, season=2026)

    cli.main(["sample"])

    assert sampled_ids(db_session) == {current}


def test_the_sample_command_honors_max_requests(
    cli_env: None, db_session: Session, fake: FakeSleeper
) -> None:
    for number in range(5):
        lid = add_candidate(db_session, number, positions=None)
        sleeper_has_league(fake, lid, OFFENSE)

    cli.main(["sample", "--max-requests", "2"])

    assert len(sampled_ids(db_session)) == 2


def test_the_rosters_command_snapshots_under_todays_utc_date(
    cli_env: None, db_session: Session, fake: FakeSleeper
) -> None:
    sampled_league_with_rosters(db_session, fake)

    exit_code = cli.main(["rosters"])

    assert (exit_code, set(db_session.scalars(select(LeagueRosterSnapshot.snapshot_date)))) == (
        0,
        {NOW.date()},
    )


def test_the_rosters_command_honors_max_requests(
    cli_env: None, db_session: Session, fake: FakeSleeper
) -> None:
    for number in range(4):
        sampled_league_with_rosters(db_session, fake, number)

    cli.main(["rosters", "--max-requests", "1"])

    assert snapshot_row_count(db_session) == 12


def test_the_rosters_command_refresh_flag_overwrites_the_days_rows(
    cli_env: None, db_session: Session, fake: FakeSleeper
) -> None:
    lid = sampled_league_with_rosters(db_session, fake)
    cli.main(["rosters"])
    sleeper_has_rosters(fake, lid, points_for_bump=10)

    cli.main(["rosters", "--refresh"])

    assert db_session.get_one(LeagueRosterSnapshot, (NOW.date(), lid, 1)).points_for == 660.8
