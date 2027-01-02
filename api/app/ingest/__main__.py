"""Command-line entry point for the ingest jobs. Run from `api/`:

    uv run python -m app.ingest players
    uv run python -m app.ingest projections [--season S] [--from-week W] [--to-week W]
    uv run python -m app.ingest results [--season S]
    uv run python -m app.ingest seed
    uv run python -m app.ingest crawl [--max-requests N] [--seasons S [S ...]]
    uv run python -m app.ingest trades [--season S] [--max-requests N]
    uv run python -m app.ingest sample [--leagues N] [--seed S] [--season S] [--max-requests N]
    uv run python -m app.ingest rosters [--max-requests N] [--refresh]
    uv run python -m app.ingest injuries [--season S]
    uv run python -m app.ingest usage [--season S]
    uv run python -m app.ingest stats

Each run opens one Sleeper client and one `session_scope()`: the command's writes are
committed when it finishes and rolled back if it fails (jobs may also commit as they go).
Log lines go to stderr; `stats` prints its report to stdout.
"""

import argparse
import logging
import sys
import time
from collections.abc import Callable, Sequence
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.models import PlayerWeekPoints
from app.db.session import session_scope
from app.ingest.players import ingest_players
from app.ingest.projections import ingest_projections
from app.ingest.results import ingest_results
from app.ingest.stats import collect_stats, format_stats
from app.nflverse.client import NflverseClient, NflverseError
from app.sleeper.client import SleeperClient, SleeperError
from app.valuation.calendar import LAST_FANTASY_WEEK

# Named explicitly: under `python -m`, __name__ is "__main__", which says nothing in a log.
logger = logging.getLogger("app.ingest")

LAST_REGULAR_SEASON_WEEK = 18
DEFAULT_CRAWL_MAX_REQUESTS = 1500
DEFAULT_TRADES_MAX_REQUESTS = 3000
DEFAULT_SAMPLE_MAX_REQUESTS = 1000
DEFAULT_ROSTERS_MAX_REQUESTS = 1000
DEFAULT_SAMPLE_LEAGUES = 400
DEFAULT_SAMPLE_SEED = 2026

# A command gets the parsed arguments, the session, and the client, and returns a short
# summary of what it did.
Command = Callable[[argparse.Namespace, Session, SleeperClient], str]


class CommandError(Exception):
    """A failure worth one log line rather than a traceback, such as missing configuration."""


def main(argv: Sequence[str] | None = None) -> int:
    """Run one ingest command and return the process exit code (0 on success)."""
    args = build_parser().parse_args(argv)
    configure_logging()
    command: Command = args.run
    started = time.monotonic()
    with open_client() as client:
        try:
            with session_scope() as session:
                summary = command(args, session, client)
        except (SleeperError, NflverseError, CommandError) as exc:
            logger.error(
                "%s failed | %s | Sleeper requests: %d", args.command, exc, client.requests_made
            )
            return 1
    logger.info(
        "%s done | %s | Sleeper requests: %d | %.1fs",
        args.command,
        summary,
        client.requests_made,
        time.monotonic() - started,
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.ingest", description="Pull Sleeper data into the database."
    )
    commands = parser.add_subparsers(dest="command", required=True, metavar="COMMAND")

    players = commands.add_parser("players", help="upsert NFL players at fantasy positions")
    players.set_defaults(run=_players)

    projections = commands.add_parser(
        "projections", help="snapshot weekly projections under today's date (UTC)"
    )
    projections.add_argument("--season", type=int, help="default: the current NFL season")
    projections.add_argument(
        "--from-week", type=int, help="default: this week in the current season, else week 1"
    )
    projections.add_argument(
        "--to-week",
        type=int,
        default=LAST_REGULAR_SEASON_WEEK,
        help="default: %(default)s, the last regular-season week",
    )
    projections.set_defaults(run=_projections)

    results = commands.add_parser(
        "results", help="store what players actually scored each week (run weekly)"
    )
    results.add_argument(
        "--season", type=int, help="default: the current season, plus last season if missing"
    )
    results.set_defaults(run=_results)

    seed = commands.add_parser(
        "seed", help="start the crawl frontier from the SLEEPER_SEED_USERNAMES users"
    )
    seed.set_defaults(run=_seed)

    crawl = commands.add_parser("crawl", help="discover leagues, starting from the frontier")
    crawl.add_argument(
        "--max-requests",
        type=int,
        default=DEFAULT_CRAWL_MAX_REQUESTS,
        help="Sleeper request budget for this run (default: %(default)s)",
    )
    crawl.add_argument(
        "--seasons", type=int, nargs="+", help="default: the current and previous seasons"
    )
    crawl.set_defaults(run=_crawl)

    trades = commands.add_parser("trades", help="fetch trades from the crawled leagues")
    trades.add_argument("--season", type=int, help="default: the current NFL season")
    trades.add_argument(
        "--max-requests",
        type=int,
        default=DEFAULT_TRADES_MAX_REQUESTS,
        help="Sleeper request budget for this run (default: %(default)s)",
    )
    trades.add_argument(
        "--league-type",
        type=int,
        choices=(0, 1, 2),
        default=0,
        help=(
            "Sleeper settings.type of the leagues to fetch: 0 redraft (default, what values "
            "are learned from), 1 keeper, 2 dynasty. Use 2 with a small --max-requests to "
            "collect a sample for the stats report's league-type check."
        ),
    )
    trades.set_defaults(run=_trades)

    sample = commands.add_parser(
        "sample", help="draw the grade-validation sample of leagues (seeded, resumable)"
    )
    sample.add_argument(
        "--leagues",
        type=int,
        default=DEFAULT_SAMPLE_LEAGUES,
        help="sample size; leagues already sampled count toward it (default: %(default)s)",
    )
    sample.add_argument(
        "--seed",
        type=int,
        default=DEFAULT_SAMPLE_SEED,
        help="fixes the order candidates are walked in (default: %(default)s)",
    )
    sample.add_argument("--season", type=int, help="default: the current NFL season")
    sample.add_argument(
        "--max-requests",
        type=int,
        default=DEFAULT_SAMPLE_MAX_REQUESTS,
        help="Sleeper request budget for this run (default: %(default)s)",
    )
    sample.set_defaults(run=_sample)

    rosters = commands.add_parser(
        "rosters", help="snapshot today's (UTC) rosters of the sampled leagues"
    )
    rosters.add_argument(
        "--max-requests",
        type=int,
        default=DEFAULT_ROSTERS_MAX_REQUESTS,
        help="Sleeper request budget for this run (default: %(default)s)",
    )
    rosters.add_argument(
        "--refresh",
        action="store_true",
        help="also re-fetch leagues already snapshotted today, overwriting that day's rows",
    )
    rosters.set_defaults(run=_rosters)

    injuries = commands.add_parser(
        "injuries", help="replace a season's weekly injury reports (from nflverse)"
    )
    injuries.add_argument("--season", type=int, help="default: the current NFL season")
    injuries.set_defaults(run=_injuries)

    usage = commands.add_parser(
        "usage", help="replace a season's weekly passes, carries and targets (from nflverse)"
    )
    usage.add_argument("--season", type=int, help="default: the current NFL season")
    usage.set_defaults(run=_usage)

    stats = commands.add_parser("stats", help="print row counts and the league-type check")
    stats.set_defaults(run=_stats)
    return parser


def configure_logging() -> None:
    """INFO and above to stderr, one timestamped line per message."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
        stream=sys.stderr,
    )
    # httpx2 logs every request at INFO, so a 1,500-request crawl would bury the summaries.
    logging.getLogger("httpx2").setLevel(logging.WARNING)


def open_client() -> SleeperClient:
    """The run's Sleeper client. Tests replace this to serve canned responses instead."""
    return SleeperClient.from_settings(get_settings())


def open_nflverse() -> NflverseClient:
    """The run's nflverse client. Tests replace this to serve canned files instead."""
    return NflverseClient.from_settings(get_settings())


def utc_now() -> datetime:
    """The current time in UTC. Tests replace this to pin the clock."""
    return datetime.now(UTC)


# --- Commands ------------------------------------------------------------------------------
# The crawl and trades jobs are imported inside their commands, so a problem in one job's
# module can't stop the other commands from running.


def _players(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    written = ingest_players(session, client, now=utc_now())
    return f"players upserted: {written:,}"


def _projections(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    season: int | None = args.season
    from_week: int | None = args.from_week
    if season is None or from_week is None:  # only then does Sleeper need to be asked
        state = client.get_nfl_state()
        if season is None:
            season = state.season
        if from_week is None:
            # The current season's earlier weeks are already played.
            from_week = state.regular_season_week if season == state.season else 1
    to_week: int = args.to_week
    if from_week > to_week:
        raise CommandError(f"no weeks to fetch: from week {from_week} is after week {to_week}")
    if from_week > LAST_FANTASY_WEEK:
        # Values add up weeks through LAST_FANTASY_WEEK, so this would become the newest
        # snapshot and leave every player with no value at all.
        raise CommandError(
            f"week {from_week} is after the fantasy season (values stop at week "
            f"{LAST_FANTASY_WEEK}); keeping the existing snapshot"
        )
    # A UTC calendar day, like every timestamp in the database, so a snapshot's label
    # doesn't depend on the time zone of the machine that ran the job.
    snapshot_date = utc_now().date()
    written = ingest_projections(
        session,
        client,
        season=season,
        weeks=range(from_week, to_week + 1),
        snapshot_date=snapshot_date,
    )
    return (
        f"projection rows stored: {written:,} ({season} weeks {from_week}-{to_week}, "
        f"snapshot {snapshot_date.isoformat()})"
    )


def _results(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    state = client.get_nfl_state()
    seasons: list[int] = [args.season] if args.season is not None else [state.season]
    last_season = state.season - 1
    if args.season is None and not session.scalar(
        select(PlayerWeekPoints.player_id).where(PlayerWeekPoints.season == last_season).limit(1)
    ):
        seasons.append(last_season)  # what week 1 leans on, before anyone has played
    summaries = []
    for season in seasons:
        through = LAST_FANTASY_WEEK
        if season == state.season:
            through = min(state.regular_season_week, LAST_FANTASY_WEEK)
        written = ingest_results(session, client, season=season, weeks=range(1, through + 1))
        summaries.append(f"{season} weeks 1-{through}: {written:,}")
    return f"player games stored: {', '.join(summaries)}"


def _seed(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    from app.ingest.crawl import seed_users

    usernames = get_settings().seed_usernames
    if not usernames:
        raise CommandError(
            "no seed usernames: set SLEEPER_SEED_USERNAMES (comma-separated) in api/.env "
            "or the environment"
        )
    result = seed_users(session, client, usernames)
    if result.unknown:
        logger.warning("No Sleeper user with these usernames: %s", ", ".join(result.unknown))
    if not result.resolved:
        raise CommandError("none of the seed usernames exist on Sleeper")
    return f"seed usernames resolved: {result.resolved} of {len(usernames)}"


def _crawl(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    from app.ingest.crawl import crawl_leagues

    seasons: list[int]
    if args.seasons:
        seasons = args.seasons
    else:
        state = client.get_nfl_state()
        seasons = [state.season, state.previous_season]
    stats = crawl_leagues(session, client, seasons=seasons, max_requests=args.max_requests)
    return f"seasons {', '.join(map(str, seasons))}: {stats}"


def _trades(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    from app.ingest.trades import ingest_trades

    state = client.get_nfl_state()
    season: int = state.season if args.season is None else args.season
    if season == state.season:
        # This week's trades may still be coming in: fetch through this week, but count
        # only the weeks before it as complete.
        through_week = state.regular_season_week
        completed_through_week = through_week - 1
    else:
        # A past season is over, so every regular-season week is complete.
        through_week = completed_through_week = LAST_REGULAR_SEASON_WEEK
    stats = ingest_trades(
        session,
        client,
        season=season,
        through_week=through_week,
        completed_through_week=completed_through_week,
        max_requests=args.max_requests,
        league_type=args.league_type,
    )
    return f"season {season} league type {args.league_type} through week {through_week}: {stats}"


def _sample(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    from app.ingest.rosters import sample_leagues

    season: int = client.get_nfl_state().season if args.season is None else args.season
    stats = sample_leagues(
        session,
        client,
        season=season,
        target=args.leagues,
        seed=args.seed,
        max_requests=args.max_requests,
    )
    return f"season {season} seed {args.seed}: {stats}"


def _rosters(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    from app.ingest.rosters import snapshot_rosters

    # A UTC calendar day, like the projection snapshots, so T0 and T1 are labelled the same
    # way whatever the time zone of the machine that ran the job.
    stats = snapshot_rosters(
        session,
        client,
        snapshot_date=utc_now().date(),
        max_requests=args.max_requests,
        refresh=args.refresh,
    )
    return str(stats)


def _injuries(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    from app.ingest.nflverse import ingest_injuries

    season: int = client.get_nfl_state().season if args.season is None else args.season
    with open_nflverse() as nflverse:
        return f"injury reports {ingest_injuries(session, nflverse, season=season)}"


def _usage(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    from app.ingest.nflverse import ingest_usage

    season: int = client.get_nfl_state().season if args.season is None else args.season
    with open_nflverse() as nflverse:
        return f"usage {ingest_usage(session, nflverse, season=season)}"


def _stats(args: argparse.Namespace, session: Session, client: SleeperClient) -> str:
    print(format_stats(collect_stats(session)))
    return "report printed"


if __name__ == "__main__":
    sys.exit(main())
