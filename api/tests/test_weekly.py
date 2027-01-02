"""The weekly update: what runs, in which week, and what one job's failure does."""

import logging
from collections.abc import Sequence

import pytest

import weekly
from app.ingest import __main__ as ingest_cli
from app.sleeper.models import NflState
from tests.ingest.fake_sleeper_basic import NFL_STATE_PATH, FakeSleeper, make_client, nfl_state


def state(season_type: str, week: int) -> NflState:
    return NflState(season=2027, week=week, season_type=season_type, previous_season=2026)


class Calls:
    """Stands in for a command line: records each call, then returns or raises."""

    def __init__(self, outcome: int | Exception = 0) -> None:
        self.outcome = outcome
        self.calls: list[tuple[str, ...]] = []

    def __call__(self, arguments: Sequence[str]) -> int:
        self.calls.append(tuple(arguments))
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


@pytest.mark.parametrize("outcome", [1, RuntimeError("no such file")])
def test_a_failed_job_does_not_stop_the_next_one_and_is_reported(
    outcome: int | Exception, caplog: pytest.LogCaptureFixture
) -> None:
    after = Calls()
    jobs = [weekly.Job("first", Calls(outcome), ()), weekly.Job("second", after, ("go",))]

    with caplog.at_level(logging.INFO):
        code = weekly.run_jobs(jobs, week=6)

    assert code == 1
    assert after.calls == [("go",)]
    assert "first: FAILED" in caplog.text
    assert "second: done" in caplog.text


def test_all_jobs_passing_returns_zero() -> None:
    assert weekly.run_jobs([weekly.Job("only", Calls(), ())], week=6) == 0


def test_week_1_skips_the_jobs_that_need_a_played_game(caplog: pytest.LogCaptureFixture) -> None:
    needs_games = Calls()

    with caplog.at_level(logging.INFO):
        code = weekly.run_jobs([weekly.Job("usage", needs_games, (), first_week=2)], week=1)

    assert code == 0
    assert needs_games.calls == []
    assert "usage: skipped until week 2" in caplog.text


def test_the_model_is_published_for_the_season_being_played() -> None:
    model = next(job for job in weekly.jobs_for(2027) if job.name == "trained model")

    assert model.arguments == ("publish", "--season", "2027")
    assert model.first_week == 2


@pytest.mark.parametrize(
    ("season_type", "week", "expected"),
    [("pre", 3, 0), ("regular", 17, 17), ("regular", 18, 18), ("post", 1, None), ("off", 0, None)],
)
def test_the_week_to_update_for(season_type: str, week: int, expected: int | None) -> None:
    assert weekly.week_of(state(season_type, week)) == expected


def names_run(week: int) -> set[str]:
    ran = Calls()
    jobs = [
        weekly.Job(j.name, ran, (j.name,), j.first_week, j.last_week) for j in weekly.jobs_for(2027)
    ]
    weekly.run_jobs(jobs, week=week)
    return {name for (name,) in ran.calls}


def test_week_18_still_collects_week_17s_points_but_no_new_projections() -> None:
    assert names_run(18) == {"players", "results", "injuries", "usage", "leagues", "trades"}


def test_preseason_skips_everything_that_needs_a_game_or_a_practice_report() -> None:
    assert names_run(0) == {"players", "projections", "results", "leagues", "trades"}


def test_after_the_season_nothing_is_downloaded(monkeypatch: pytest.MonkeyPatch) -> None:
    sleeper = FakeSleeper({NFL_STATE_PATH: {**nfl_state(), "season_type": "post"}})
    monkeypatch.setattr(ingest_cli, "open_client", lambda: make_client(sleeper))
    monkeypatch.setattr(ingest_cli, "configure_logging", lambda: None)
    ran = Calls()
    monkeypatch.setattr(weekly, "jobs_for", lambda season: [weekly.Job("any", ran, ())])

    assert weekly.main() == 0
    assert ran.calls == []
