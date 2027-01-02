"""The weekly update: every job the site's numbers depend on, in one command. Run from `api/`:

    uv run python -m weekly

Tuesday is the day for it: Monday's game is in, and nflverse has published the week. Every job
replaces or adds to what is stored, so running it twice is safe. A job that fails is reported
and the others still run, because fresh injuries are worth having on a day projections are
down. The exit code is 1 if anything failed, so a scheduler can tell.

This sits outside `app/` because its last job trains the outcome model, and the API must never
import the training code.
"""

import logging
import sys
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass

import outcome_model.__main__ as model_cli
from app.ingest import __main__ as ingest_cli
from app.sleeper.client import SleeperError
from app.sleeper.models import NflState
from app.valuation.calendar import LAST_FANTASY_WEEK
from app.valuation.outcome import OUTCOME_FIRST_WEEK

logger = logging.getLogger("weekly")

Run = Callable[[Sequence[str]], int]  # takes command-line arguments, returns an exit code


@dataclass(frozen=True)
class Job:
    name: str
    run: Run
    arguments: tuple[str, ...]
    first_week: int = 1  # before this week there are no games for the job to read


def jobs_for(season: int) -> list[Job]:
    """In order of how much the site needs them, so a run cut short has done the most."""
    return [
        Job("players", ingest_cli.main, ("players",)),
        Job("projections", ingest_cli.main, ("projections",)),
        Job("results", ingest_cli.main, ("results",)),
        Job("injuries", ingest_cli.main, ("injuries",)),
        Job("usage", ingest_cli.main, ("usage",), first_week=2),
        Job(
            "trained model",
            model_cli.main,
            ("publish", "--season", str(season)),
            first_week=OUTCOME_FIRST_WEEK,
        ),
        # Only the yearly accuracy test reads these two, and they take the most requests.
        Job("leagues", ingest_cli.main, ("crawl",)),
        Job("trades", ingest_cli.main, ("trades",)),
    ]


def main() -> int:
    ingest_cli.configure_logging()
    try:
        with ingest_cli.open_client() as client:
            state = client.get_nfl_state()
    except SleeperError as exc:
        logger.error("weekly update not started: Sleeper didn't say what week it is | %s", exc)
        return 1
    if not in_season(state):
        logger.info("nothing to update: the %d fantasy season isn't being played", state.season)
        return 0
    return run_jobs(jobs_for(state.season), week=state.regular_season_week)


def in_season(state: NflState) -> bool:
    """Preseason counts: week 1 is valued from projections before anyone has played."""
    playing = state.season_type in ("pre", "regular")
    return playing and state.regular_season_week <= LAST_FANTASY_WEEK


def run_jobs(jobs: Sequence[Job], *, week: int) -> int:
    """Run every job, whatever happens to the others; 1 if any of them failed."""
    results: list[str] = []
    failed = False
    for job in jobs:
        if week < job.first_week:
            results.append(f"{job.name}: skipped until week {job.first_week}")
            continue
        logger.info("starting %s", job.name)
        started = time.monotonic()
        ok = _succeeded(job)
        failed = failed or not ok
        took = f"{time.monotonic() - started:.0f}s"
        results.append(f"{job.name}: {'done' if ok else 'FAILED, see above'} ({took})")
    logger.log(
        logging.ERROR if failed else logging.INFO,
        "weekly update %s\n  %s",
        "finished with failures" if failed else "finished",
        "\n  ".join(results),
    )
    return 1 if failed else 0


def _succeeded(job: Job) -> bool:
    try:
        return job.run(job.arguments) == 0
    except Exception:  # the one place a job's crash must not stop the jobs after it
        logger.exception("%s crashed", job.name)
        return False


if __name__ == "__main__":
    sys.exit(main())
