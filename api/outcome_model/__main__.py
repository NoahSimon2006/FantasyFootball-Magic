"""Command line for the outcome model. Run from `api/`; see the package docstring."""

import argparse
import logging
import sys
import time
from collections import Counter
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from app.config import get_settings
from app.db.session import session_scope
from app.nflverse.client import NflverseClient
from outcome_model.evaluate import load_trades, report, score_trades
from outcome_model.features import SeasonFiles, load_season, season_table
from outcome_model.player_model import predict
from outcome_model.publish import publish

FIRST_TRAINING_SEASON = 2021
TRADE_SEASONS = (2025, 2026)
logger = logging.getLogger("outcome_model")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m outcome_model", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    publish_command = commands.add_parser("publish", help="store a season's predictions")
    publish_command.add_argument("--season", type=int, default=max(TRADE_SEASONS))
    commands.add_parser("evaluate", help="score the model against real trades")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", stream=sys.stderr)
    logging.getLogger("httpx2").setLevel(logging.WARNING)

    started = time.monotonic()
    last = args.season if args.command == "publish" else max(TRADE_SEASONS)
    files, tables = build_tables(last)
    if args.command == "publish":
        predicted = predict_season(tables, last)
        with session_scope() as session:
            stored = publish(session, files[last], predicted, trained_through=last - 1)
        logger.info("stored %d predictions for %d", stored, last)
    else:
        scored = []
        for season in TRADE_SEASONS:
            with session_scope() as session:
                trades, left_out = load_trades(session, season)
            rows, more = score_trades(trades, files[season], predict_season(tables, season))
            dropped: Counter[str] = left_out + more
            logger.info("%d: %d trades scored, left out: %s", season, len(rows), dict(dropped))
            scored.append(rows)
        print(report(pd.concat(scored)))
    logger.info("done in %.0fs", time.monotonic() - started)
    return 0


def build_tables(last: int) -> tuple[dict[int, SeasonFiles], dict[int, pd.DataFrame]]:
    """Every season's files and features. The first season only supplies "last season"."""
    seasons = range(FIRST_TRAINING_SEASON - 1, last + 1)
    with NflverseClient.from_settings(get_settings()) as client, ThreadPoolExecutor(4) as pool:
        loaded = pool.map(lambda season: load_season(client, season), seasons)
        files = dict(zip(seasons, loaded, strict=True))
    tables = {season: season_table(files[season], files[season - 1]) for season in seasons[1:]}
    return files, tables


def predict_season(tables: dict[int, pd.DataFrame], season: int) -> pd.DataFrame:
    """Predictions for one season from a model that has only seen the seasons before it."""
    return predict(pd.concat([t for year, t in tables.items() if year < season]), tables[season])


if __name__ == "__main__":
    sys.exit(main())
