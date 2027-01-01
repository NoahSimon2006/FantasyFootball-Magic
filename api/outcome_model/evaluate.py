"""Score the model on real trades: did the side it preferred get more out of the deal?

Each trade is valued from every player's first kickoff after it was made, in that league's own
scoring and lineup. "Actual" value uses the same replacement level as the estimate, so the two
measure the same thing. The arithmetic is the API's own (`app.valuation.outcome`).
"""

import math
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import League, Player, Trade, TradeAsset
from app.valuation.formats import LeagueFormat
from app.valuation.outcome import (
    OUTCOME_FIRST_WEEK,
    OUTCOME_LAST_WEEK,
    PlayerOutlook,
    estimate_outcome,
    replacement_per_game,
)
from outcome_model.features import POSITIONS, SeasonFiles

REDRAFT = 0


@dataclass(frozen=True)
class PastTrade:
    league_id: str
    made_at: datetime
    fmt: LeagueFormat
    sides: tuple[tuple[str, ...], tuple[str, ...]]  # Sleeper ids each team received


def load_trades(session: Session, season: int) -> tuple[list[PastTrade], Counter[str]]:
    """The season's two-team redraft trades of QB/RB/WR/TE, and why the others were left out."""
    query = (
        select(
            Trade.transaction_id,
            Trade.created_at,
            League,
            TradeAsset.asset_type,
            TradeAsset.to_roster_id,
            TradeAsset.player_id,
            Player.position,
        )
        .join(League, League.league_id == Trade.league_id)
        .join(TradeAsset, TradeAsset.transaction_id == Trade.transaction_id)
        .outerjoin(Player, Player.player_id == TradeAsset.player_id)
        .where(Trade.season == season, League.league_type == REDRAFT)
        .order_by(Trade.transaction_id)
    )
    assets: dict[str, list[Any]] = defaultdict(list)
    for row in session.execute(query):
        assets[row.transaction_id].append(row)
    trades, left_out = [], Counter[str]()
    for rows in assets.values():
        league: League = rows[0].League
        teams = sorted({row.to_roster_id for row in rows})
        if any(row.asset_type != "player" for row in rows):
            left_out["includes a pick or FAAB"] += 1
        elif any(row.position not in POSITIONS for row in rows):
            left_out["includes a kicker, defense or other position"] += 1
        elif len(teams) != 2:
            left_out["not two-sided"] += 1
        elif not league.roster_positions or league.ppr is None:
            left_out["league lineup unknown"] += 1
        else:
            fmt = LeagueFormat.from_roster_positions(
                league.roster_positions, teams=league.total_rosters, ppr=league.ppr
            )
            first, second = (
                tuple(row.player_id for row in rows if row.to_roster_id == team) for team in teams
            )
            trades.append(PastTrade(league.league_id, rows[0].created_at, fmt, (first, second)))
    return trades, left_out


def score_trades(
    trades: Iterable[PastTrade], files: SeasonFiles, predicted: pd.DataFrame
) -> tuple[pd.DataFrame, Counter[str]]:
    """One row per trade: the estimate, the season-average baseline and what happened."""
    kickoffs = {(g.team, g.week): g.kickoff for g in files.games.itertuples()}
    gsis = files.sleeper_ids()
    # week -> gsis id -> that week's row
    weeks = {
        int(week): {row.player: row for row in table.itertuples()}
        for week, table in predicted.groupby("week")
    }
    outlooks = {w: {p: outlook_of(r) for p, r in rows.items()} for w, rows in weeks.items()}
    replacement: dict[Any, dict[str, float]] = {}

    def first_week_after(player: str, made_at: datetime) -> int | None:
        for week in range(1, OUTCOME_LAST_WEEK + 1):
            row = weeks.get(max(week, OUTCOME_FIRST_WEEK), {}).get(player)
            kickoff = kickoffs.get((row.team, week)) if row else None
            if kickoff is not None and kickoff > made_at:
                return week
        return None

    scored, left_out = [], Counter[str]()
    for trade in trades:
        ids = [[gsis.get(pid) for pid in side] for side in trade.sides]
        if any(pid is None for side in ids for pid in side):
            left_out["player not matched"] += 1
            continue
        starts = [[first_week_after(str(p), trade.made_at) for p in side] for side in ids]
        known = [week for side in starts for week in side if week is not None]
        if len(known) < sum(map(len, starts)):
            left_out["too late in the season, or no data"] += 1
            continue
        if min(known) < OUTCOME_FIRST_WEEK:
            left_out["before the end of week 1"] += 1
            continue
        fmt, start = trade.fmt, min(known)
        key = (start, fmt.ppr, fmt.teams, tuple(sorted(fmt.slots.items())))
        if key not in replacement:
            replacement[key] = replacement_per_game(outlooks[start], fmt)
        level = replacement[key]
        sides = [
            [(outlooks[w][p], weeks[w][p]) for p, w in zip(side, when, strict=True)]
            for side, when in zip(ids, starts, strict=True)
        ]
        a, b = ([outlook for outlook, _ in side] for side in sides)
        # scale=1 gives the plain "margin in standard deviations", before any calibration.
        raw = estimate_outcome(a, b, level, ppr=fmt.ppr, scale=1.0)
        actual = [sum(_actual(row, level, fmt.ppr) for _, row in side) for side in sides]
        average = [sum(_average(row, level, fmt.ppr) for _, row in side) for side in sides]
        everyone = [pair for side in sides for pair in side]
        star = max(everyone, key=lambda pair: pair[0].points_per_game(fmt.ppr))[1].player
        scored.append(
            {
                "season": files.season,
                "star": star,
                "deviations": math.log(raw.win_probability_a / (1 - raw.win_probability_a)),
                "expected": raw.expected_a - raw.expected_b,
                "average": average[0] - average[1],
                "actual": actual[0] - actual[1],
            }
        )
    return pd.DataFrame(scored), left_out


def outlook_of(row: Any) -> PlayerOutlook:
    return PlayerOutlook(
        position=row.position,
        standard_points=float(row.standard_points),
        receptions=float(row.receptions),
        games_share=float(row.games_share),
        games_left=int(row.games_left),
        spread=float(row.spread),
    )


def _actual(row: Any, replacement: dict[str, float], ppr: float) -> float:
    points = row.after_points + ppr * row.after_rec
    return max(0.0, float(points - replacement[row.position] * row.after_games))


def _average(row: Any, replacement: dict[str, float], ppr: float) -> float:
    """The baseline: he keeps scoring his season average and never misses a game."""
    if row.games == 0:
        return 0.0
    per_game = row.mean_points + ppr * row.mean_rec
    return max(0.0, float(per_game - replacement[row.position])) * int(row.games_left)


def report(scored: pd.DataFrame) -> str:
    """Accuracy, probability error and calibration, each trade judged by a fit without its star.

    One star's season decides hundreds of trades at once, so they are kept together when
    splitting and resampling. Otherwise the same fact would be counted hundreds of times.
    """
    decided = scored[scored.actual != 0].reset_index(drop=True)
    won = (decided.actual > 0).to_numpy()
    model = _held_out(decided[["deviations"]].to_numpy(), won, decided.star)
    average = _held_out(decided[["average"]].to_numpy() / 50, won, decided.star)
    scale = _fit_scale(decided[["deviations"]].to_numpy(), won).coef_[0, 0]
    gain = (average - won) ** 2 - (model - won) ** 2
    low, high = _interval(gain, decided.star)
    lines = [
        f"{len(decided):,} decided trades ({len(scored) - len(decided):,} exact ties left out)",
        f"WIN_PROBABILITY_SCALE = {scale:.4f}",
        f"picked the winner: model {_accuracy(model, won):.1%}, "
        f"season average {_accuracy(average, won):.1%}",
        f"Brier score: model {np.mean((model - won) ** 2):.4f}, "
        f"season average {np.mean((average - won) ** 2):.4f} "
        f"(gain {gain.mean():.4f}, 95% interval {low:.4f} to {high:.4f})",
        "said -> happened:",
    ]
    sure = np.maximum(model, 1 - model)
    right = (model > 0.5) == won
    for lowest, highest in ((0.5, 0.55), (0.55, 0.6), (0.6, 0.65), (0.65, 0.7), (0.7, 1.01)):
        rows = (sure >= lowest) & (sure < highest)
        if rows.any():
            lines.append(f"  {sure[rows].mean():.0%} -> {right[rows].mean():.0%} ({rows.sum():,})")
    return "\n".join(lines)


def _fit_scale(x: Any, won: Any) -> LogisticRegression:
    return LogisticRegression(alpha=0.1, fit_intercept=False).fit(x, won)


def _held_out(x: Any, won: Any, groups: pd.Series) -> Any:
    probability = np.zeros(len(x))
    for fit, test in GroupKFold(5).split(x, groups=groups):
        probability[test] = _fit_scale(x[fit], won[fit]).predict_proba(x[test])[:, 1]
    return probability


def _accuracy(probability: Any, won: Any) -> float:
    return float(np.mean((probability > 0.5) == won))


def _interval(values: Any, groups: pd.Series, draws: int = 4000) -> tuple[float, float]:
    _, index = np.unique(groups, return_inverse=True)
    total, count = np.bincount(index, values), np.bincount(index)
    pick = np.random.default_rng(0).integers(0, len(total), (draws, len(total)))
    low, high = np.percentile(total[pick].sum(1) / count[pick].sum(1), [2.5, 97.5])
    return float(low), float(high)
