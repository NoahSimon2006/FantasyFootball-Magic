"""Player-weeks in, expected points per game and share of games played out.

Two learners, averaged: a ridge regression (steady, hard to fool) and gradient boosting (finds
curves and interactions). On 2025 each beat the season average on its own, and averaging needs
no tuning.
"""

from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import RidgeCV
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from outcome_model.features import DECAYED, POSITIONS, STATS

COLUMNS = [
    *("games", "missed_in_a_row", "games_left", "injury", "played_share", "week"),
    *("experience", "draft_pick", "last_points", "last_rec", "last_chances", "last_games"),
    *(f"mean_{name}" for name in STATS),
    *(f"recent_{name}" for name in STATS),
    *(f"decayed_{name}" for name in DECAYED),
]
PRIOR_GAMES = 4  # last season counts as this many games of this season
NEWCOMER_SHARE = 0.6  # a player with no last season starts at this share of his position's median


DECIMALS = 9  # see inputs()


def inputs(table: pd.DataFrame) -> pd.DataFrame:
    """The model's input columns, including blends of last season and this one.

    Rounded, because noise in the 15th decimal (from adding the same numbers in another order)
    is enough to flip a tree's split and move a prediction by up to a point a game.
    """
    table = table.round(DECIMALS)
    x = table[COLUMNS].astype(float).copy()
    for position in POSITIONS:
        x[position] = (table.position == position).astype(float)
    for name in DECAYED:
        typical = table.groupby("position")[f"last_{name}"].transform("median")
        prior = table[f"last_{name}"].fillna(typical * NEWCOMER_SHARE)
        so_far = table[f"mean_{name}"].fillna(0) * table.games
        x[f"blend_{name}"] = (prior * PRIOR_GAMES + so_far) / (PRIOR_GAMES + table.games)
    return x.round(DECIMALS)


def _fit(kind: str, x: pd.DataFrame, y: Any, weight: Any) -> Any:
    if kind == "boosting":
        model = HistGradientBoostingRegressor(
            max_iter=180,
            learning_rate=0.04,
            max_leaf_nodes=12,
            min_samples_leaf=150,
            l2_regularization=20,
            random_state=0,
        )
        return model.fit(x, y, sample_weight=weight)
    ridge = make_pipeline(SimpleImputer(), StandardScaler(), RidgeCV([10, 100, 1000]))
    return ridge.fit(x, y, ridgecv__sample_weight=weight)


def _predict_with(kind: str, train: pd.DataFrame, table: pd.DataFrame) -> pd.DataFrame:
    x, new = inputs(train), inputs(table)
    train = train.round(DECIMALS)
    scored = (train.after_games > 0).to_numpy()
    games = train.after_games[scored].to_numpy(float)
    points = (train.after_points / train.after_games)[scored]
    receptions = (train.after_rec / train.after_games)[scored]
    out = pd.DataFrame(index=table.index)
    out["standard_points"] = _fit(kind, x[scored], points, games).predict(new)
    out["receptions"] = _fit(kind, x[scored], receptions, games).predict(new).clip(0)

    has_games = (train.games_left > 0).to_numpy()
    share = (train.after_games / train.games_left)[has_games].clip(0, 1)
    left = train.games_left[has_games].to_numpy(float)
    out["games_share"] = _fit(kind, x[has_games], share, left).predict(new).clip(0.02, 1)

    # How far off to expect to be: squared errors on held-out players, explained by how good a
    # player is and how many games are left to average over.
    ppr = (points + receptions).to_numpy()
    held_out = np.zeros(len(ppr))
    rows = x[scored]
    for fit, test in GroupKFold(3).split(rows, groups=train.player[scored]):
        model = _fit(kind, rows.iloc[fit], ppr[fit], games[fit])
        held_out[test] = model.predict(rows.iloc[test])
    level = held_out.clip(0)
    design = np.c_[np.ones(len(level)), level, level / games]
    base, by_level, by_games = np.linalg.lstsq(design, (ppr - held_out) ** 2, rcond=None)[0]
    expected = (out.standard_points + out.receptions).clip(0)
    expected_games = (out.games_share * table.games_left).clip(1)
    variance = base + by_level * expected + by_games * expected / expected_games
    out["spread"] = np.sqrt(variance.clip(1))
    return out


def predict(train: pd.DataFrame, table: pd.DataFrame) -> pd.DataFrame:
    """`table` with predictions from a model trained on `train` (other, earlier seasons)."""
    if train.season.max() >= table.season.min():
        raise ValueError("train only on seasons before the one being predicted")
    both = [_predict_with(kind, train, table) for kind in ("ridge", "boosting")]
    return table.assign(**{name: (both[0][name] + both[1][name]) / 2 for name in both[0]})
