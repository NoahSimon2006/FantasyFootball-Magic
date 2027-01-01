"""ingest_injuries and ingest_usage: replace a season's rows, under Sleeper's ids."""

from datetime import UTC, datetime

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import InjuryReport, PlayerWeekUsage
from app.ingest.nflverse import NflverseStats, ingest_injuries, ingest_usage
from app.nflverse.client import NflverseError
from tests.nflverse.fake_nflverse import FakeNflverse, injury_row, make_client, week_row
from tests.seed import add_players


def injuries(session: Session, fake: FakeNflverse) -> NflverseStats:
    with make_client(fake) as client:
        return ingest_injuries(session, client, season=2026)


def usage(session: Session, fake: FakeNflverse) -> NflverseStats:
    with make_client(fake) as client:
        return ingest_usage(session, client, season=2026)


def test_stores_a_report_under_the_sleeper_id(db_session: Session) -> None:
    add_players(db_session, {"1": "WR"})
    fake = FakeNflverse(injuries=[injury_row("g1", report_status="Questionable", team="LA")])

    injuries(db_session, fake)

    row = db_session.scalars(select(InjuryReport)).one()
    assert (row.player_id, row.team, row.injury) == ("1", "LAR", "Ankle")
    assert (row.practice_status, row.game_status) == ("limited", "Questionable")
    assert row.source_updated_at == datetime(2027, 1, 1, 7, 1, 6, tzinfo=UTC)


def test_rerunning_adds_no_rows(db_session: Session) -> None:
    add_players(db_session, {"1": "WR"})
    fake = FakeNflverse(injuries=[injury_row("g1"), injury_row("g2")], weeks=[week_row("g1")])

    for _ in range(2):
        injuries(db_session, fake)
        usage(db_session, fake)

    assert len(db_session.scalars(select(InjuryReport)).all()) == 2
    assert len(db_session.scalars(select(PlayerWeekUsage)).all()) == 1


def test_a_player_dropped_from_a_corrected_report_is_removed(db_session: Session) -> None:
    fake = FakeNflverse(injuries=[injury_row("g1"), injury_row("g2")])
    injuries(db_session, fake)
    fake.injuries.pop()

    injuries(db_session, fake)

    assert db_session.scalars(select(InjuryReport.gsis_id)).all() == ["g1"]


def test_unmatched_skill_players_are_kept_counted_and_logged(
    db_session: Session, caplog: pytest.LogCaptureFixture
) -> None:
    add_players(db_session, {"1": "WR"})
    fake = FakeNflverse(
        injuries=[injury_row("g1"), injury_row("g2"), injury_row("g3", position="G")]
    )

    stats = injuries(db_session, fake)

    assert (stats.rows, stats.skill_players, stats.unmatched) == (3, 2, ("Player g2",))
    assert "No Sleeper id for 1 player(s): Player g2" in caplog.text


def test_a_sleeper_id_we_do_not_have_counts_as_unmatched(db_session: Session) -> None:
    stats = injuries(db_session, FakeNflverse(injuries=[injury_row("g1")]))

    assert stats.unmatched == ("Player g1",)


def test_a_file_that_lost_weeks_keeps_the_stored_data(db_session: Session) -> None:
    fake = FakeNflverse(injuries=[injury_row("g1", week=17)])
    injuries(db_session, fake)
    fake.injuries = [injury_row("g1", week=3)]

    with pytest.raises(NflverseError, match="stops at week 3 but week 17"):
        injuries(db_session, fake)

    assert db_session.scalars(select(InjuryReport.week)).all() == [17]


def test_playoff_weeks_are_left_out(db_session: Session) -> None:
    rows = [week_row("g1"), week_row("g1", week=19, season_type="POST")]

    assert usage(db_session, FakeNflverse(weeks=rows)).through_week == 16


def test_usage_keeps_zero_target_games_and_anyone_who_touched_the_ball(
    db_session: Session,
) -> None:
    rows = [
        week_row("g1", targets=0),
        week_row("punter", position="P", targets=0, attempts=1),
        week_row("corner", position="CB", targets=0),
    ]

    usage(db_session, FakeNflverse(weeks=rows))

    stored = db_session.scalars(select(PlayerWeekUsage.gsis_id)).all()
    assert sorted(stored) == ["g1", "punter"]
