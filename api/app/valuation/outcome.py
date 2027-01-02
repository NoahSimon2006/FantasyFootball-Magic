"""Experimental outcome model: which side of a trade will get more out of it, and how surely.

The v0 verdict compares projections. This compares what each side can EXPECT to receive from
now on: for every player, points above a free agent in the games he is likely to play. A
separately trained model (see `outcome_model/`) supplies each player's numbers; this module is
the arithmetic that turns them into one answer, so the API needs no machine learning library.

"Value" is points above replacement, never below 0, because a manager can bench a player who
turns out worse than a free agent. That floor makes uncertainty worth something: a player
expected to score exactly replacement level still has upside, so his expected value is above 0.
"""

import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from app.valuation.formats import LeagueFormat
from app.valuation.projection_values import replacement_levels

# Outcomes were measured through week 16 (2026's week 17 wasn't finished), so estimates stop
# there too. Estimates start at week 2: before any game there is no season to learn from.
OUTCOME_FIRST_WEEK = 2
OUTCOME_LAST_WEEK = 16

# Turns "margin in standard deviations" into a probability. Fitted on the 8,077 decided redraft
# trades of 2025 and 2026 by `python -m outcome_model evaluate`. There is no intercept, so
# swapping the two sides always gives the mirrored answer.
WIN_PROBABILITY_SCALE = 1.0824

# How much of a player's all-or-nothing absence risk is real week-to-week variance. Availability
# is partly foreseeable, so the full p(1-p) would overstate it. Chosen on 2025 trades only.
AVAILABILITY_VARIANCE_SHARE = 0.35


@dataclass(frozen=True)
class PlayerOutlook:
    """What the trained model expects of one player from one week on."""

    position: str
    standard_points: float  # per game played, without reception points
    receptions: float  # per game played
    games_share: float  # share of the remaining games he is expected to play, 0 to 1
    games_left: int  # his team's games from that week through OUTCOME_LAST_WEEK
    spread: float  # standard deviation of his rest-of-season points per game

    def points_per_game(self, ppr: float) -> float:
        return self.standard_points + ppr * self.receptions


@dataclass(frozen=True)
class OutcomeEstimate:
    win_probability_a: float  # chance that the players A receives give more value than B's
    expected_a: float  # expected points above replacement from the players A receives
    expected_b: float


def replacement_per_game(
    outlooks: Mapping[str, PlayerOutlook], fmt: LeagueFormat
) -> dict[str, float]:
    """Points per game of the best free agent at each position, using v0's lineup filling."""
    return replacement_levels(
        {pid: outlook.points_per_game(fmt.ppr) for pid, outlook in outlooks.items()},
        {pid: outlook.position for pid, outlook in outlooks.items()},
        fmt,
    )


def estimate_outcome(
    receives_a: Sequence[PlayerOutlook],
    receives_b: Sequence[PlayerOutlook],
    replacement: Mapping[str, float],
    *,
    ppr: float,
    scale: float = WIN_PROBABILITY_SCALE,
) -> OutcomeEstimate:
    """The chance that A's incoming players end up worth more than B's."""
    expected_a, variance_a = _side(receives_a, replacement, ppr)
    expected_b, variance_b = _side(receives_b, replacement, ppr)
    # At least 1 point of spread: two sides of certain zeros are a coin flip, not an error.
    deviations = (expected_a - expected_b) / math.sqrt(max(variance_a + variance_b, 1.0))
    return OutcomeEstimate(
        win_probability_a=1.0 / (1.0 + math.exp(-scale * deviations)),
        expected_a=expected_a,
        expected_b=expected_b,
    )


def expected_value(
    outlook: PlayerOutlook, replacement: Mapping[str, float], *, ppr: float
) -> float:
    """One player's share of `estimate_outcome`'s expected value, so a side's players add up."""
    return _player_value(outlook, outlook.points_per_game(ppr) - replacement[outlook.position])[0]


def _side(
    outlooks: Iterable[PlayerOutlook], replacement: Mapping[str, float], ppr: float
) -> tuple[float, float]:
    """Expected value and variance of one side, treating players as independent."""
    pairs = [_player_value(o, o.points_per_game(ppr) - replacement[o.position]) for o in outlooks]
    return sum(mean for mean, _ in pairs), sum(variance for _, variance in pairs)


def _player_value(outlook: PlayerOutlook, edge: float) -> tuple[float, float]:
    """Mean and variance of max(0, points above replacement) over the rest of the season.

    `edge` is the expected points per game above replacement. The first two moments of the
    positive part of a normal distribution have closed forms, so nothing is simulated.
    """
    sd = outlook.spread
    z = edge / sd
    density = math.exp(-0.5 * z * z) / math.sqrt(2.0 * math.pi)
    above = 0.5 * math.erfc(-z / math.sqrt(2.0))
    per_game = edge * above + sd * density
    per_game_squared = (edge * edge + sd * sd) * above + edge * sd * density

    share, games = outlook.games_share, outlook.games_left
    rate_variance = (per_game_squared - per_game**2) * (share * games) ** 2
    absence_variance = per_game**2 * games**2 * share * (1.0 - share) * AVAILABILITY_VARIANCE_SHARE
    return per_game * share * games, rate_variance + absence_variance
