"""Trade targets and waiver pickups on tiny leagues whose answers can be worked out on paper
(see `factories`), plus property checks on seeded random leagues."""

import dataclasses
import itertools
import random
from typing import Any

import pytest

from app.valuation.formats import VALUED_POSITIONS
from app.valuation.league_trade import evaluate_league_trade, lineup_impact
from app.valuation.targets import Pickup, Suggestion, free_agent_upgrades, suggest_trades
from tests.valuation.factories import TinyLeague, make_league


def targets(league: TinyLeague, me: int = 1, **options: Any) -> list[Suggestion]:
    search = suggest_trades(
        me, league.rosters, league.values, league.weekly, league.positions, league.slots, **options
    )
    return list(search.suggestions)


def trade_of(suggestion: Suggestion) -> tuple[int, tuple[str, ...], tuple[str, ...]]:
    return (suggestion.partner, suggestion.give, suggestion.get)


def pickups(league: TinyLeague, free_agents: list[str], **options: Any) -> list[Pickup]:
    return free_agent_upgrades(
        league.rosters[1],
        free_agents,
        league.values,
        league.weekly,
        league.positions,
        league.slots,
        **options,
    )


# Team 1 has four running backs and one receiver, team 2 the reverse; each starts two of each,
# so both start a hole. Team 3 is balanced. Points per week:
#   team 1: RB1 20 + RB2 19, WR1 10 + nobody = 49   (RB3 18 and RB4 17 on the bench)
#   team 2: RB5 10 + nobody, WR2 20 + WR3 19 = 49   (WR4 18 and WR5 17 on the bench)
#   team 3: RB6 15 + RB7 14, WR6 15 + WR7 14 = 58
# The swap: bench back RB3 (value 36) for WR2 (40), a 10% value gap. Team 1 gains 20 a week
# (WR2 fills its hole); team 2 gains 16 (RB3 fills its hole, WR4 steps in for WR2: 18 - 2).
PLANTED = make_league(
    {
        1: {"RB1": 20, "RB2": 19, "RB3": 18, "RB4": 17, "WR1": 10},
        2: {"RB5": 10, "WR2": 20, "WR3": 19, "WR4": 18, "WR5": 17},
        3: {"RB6": 15, "RB7": 14, "WR6": 15, "WR7": 14},
    },
    {"RB": 2, "WR": 2},
)


def test_the_complementary_swap_is_the_top_suggestion() -> None:
    top = targets(PLANTED)[0]

    assert trade_of(top) == (2, ("RB3",), ("WR2",))
    assert (top.mine.change, top.theirs.change) == (20.0, 16.0)


def test_each_player_received_appears_once_with_his_best_package() -> None:
    # RB4 for WR2 gains team 1 as much as RB3 does, but team 2 one point less (17 vs 18).
    # Team 3 gives nothing: losing a receiver costs it more than any back it gets adds.
    assert [trade_of(s) for s in targets(PLANTED)] == [
        (2, ("RB3",), ("WR2",)),
        (2, ("RB3",), ("WR3",)),
        (2, ("RB3",), ("WR4",)),
        (2, ("RB3",), ("WR5",)),
    ]


def test_the_limit_keeps_the_best_suggestions() -> None:
    assert targets(PLANTED, limit=2) == targets(PLANTED)[:2]


@pytest.mark.parametrize("seed", range(5))
def test_the_order_does_not_depend_on_the_order_rosters_arrive_in(seed: int) -> None:
    rng = random.Random(seed)
    shuffled = dataclasses.replace(
        PLANTED,
        rosters={
            rid: rng.sample(PLANTED.rosters[rid], k=len(PLANTED.rosters[rid]))
            for rid in rng.sample(sorted(PLANTED.rosters), k=len(PLANTED.rosters))
        },
    )

    def summary(league: TinyLeague) -> list[tuple[object, ...]]:
        return [(*trade_of(s), s.mine.change, s.theirs.change) for s in targets(league)]

    assert summary(shuffled) == summary(PLANTED)


def test_searched_counts_every_package_against_every_valued_player_on_other_teams() -> None:
    # Team 1 offers 5 players: 5 singles + 10 pairs. Teams 2 and 3 have 5 + 4 players.
    search = suggest_trades(
        1, PLANTED.rosters, PLANTED.values, PLANTED.weekly, PLANTED.positions, PLANTED.slots
    )

    assert search.searched == 15 * 9


# One RB and one WR seat each. WR2 is team 1's best fit (+15 a week for bench back RB2), but
# RB2's value is 25% short of his; WR3 (+13) is within 12%. 1-for-1 only, so no throw-in can
# close the gap.
LOPSIDED = make_league(
    {1: {"RB1": 20, "RB2": 18, "WR1": 5}, 2: {"RB3": 5, "WR2": 20, "WR3": 18}},
    {"RB": 1, "WR": 1},
    values={"RB1": 60, "RB2": 30, "WR1": 10, "WR2": 40, "WR3": 34},
)


@pytest.mark.parametrize(("band", "gets"), [(0.15, [("WR3",)]), (0.30, [("WR2",), ("WR3",)])])
def test_a_trade_outside_the_fairness_band_is_not_suggested(
    band: float, gets: list[tuple[str, ...]]
) -> None:
    suggestions = targets(LOPSIDED, fairness_band=band, max_give=1)

    assert [s.get for s in suggestions] == gets


# WR2 is team 1's best fit again (+10 a week for bench back RB2), but team 2 would lose half a
# point a week: RB2 adds 1.5 over RB3, WR3 is 2 short of WR2. WR3 (+8) costs team 2 nothing.
COSTLY = make_league(
    {1: {"RB1": 20, "RB2": 11.5, "WR1": 5}, 2: {"RB3": 10, "WR2": 15, "WR3": 13}},
    {"RB": 1, "WR": 1},
    values={"RB1": 50, "RB2": 30, "WR1": 10, "WR2": 32, "WR3": 28},
)


@pytest.mark.parametrize(("tolerance", "gets"), [(0.0, [("WR3",)]), (0.5, [("WR2",), ("WR3",)])])
def test_a_trade_costing_the_partner_more_than_the_tolerance_is_not_suggested(
    tolerance: float, gets: list[tuple[str, ...]]
) -> None:
    suggestions = targets(COSTLY, partner_tolerance=tolerance)

    assert [s.get for s in suggestions] == gets


# Team 2 has a star receiver and an empty WR seat; team 1 has three receivers for two seats.
#   team 1: RB1 15, WR1 14 + WR2 13 = 42   (WR3 12 on the bench)
#   team 2: RB2 10, WR4 25 + nobody = 35   (no QB seat, so QB1 and QB2 never start)
# No single receiver is within 15% of WR4's value (50). WR2 + WR3 (30 + 28 x 0.85 = 53.8) is,
# and it's team 1's best trade: +12 a week (WR4 25 + WR1 14), and team 2 loses nothing.
STAR_FOR_DEPTH = make_league(
    {
        1: {"RB1": 15, "WR1": 14, "WR2": 13, "WR3": 12},
        2: {"RB2": 10, "WR4": 25, "QB1": 9, "QB2": 8},
    },
    {"RB": 1, "WR": 2},
    values={"RB1": 34, "WR1": 32, "WR2": 30, "WR3": 28, "WR4": 50},
)


def test_a_two_for_one_is_found_when_no_single_player_closes_the_value_gap() -> None:
    assert [trade_of(s) for s in targets(STAR_FOR_DEPTH)] == [(2, ("WR2", "WR3"), ("WR4",))]


def test_a_partner_taking_two_onto_a_full_roster_cuts_one_and_the_suggestion_says_so() -> None:
    top = targets(STAR_FOR_DEPTH, roster_limit=4)[0]

    assert (top.theirs.dropped, top.mine.dropped) == (("QB2",), ())


@pytest.mark.parametrize(("league", "roster_limit"), [(PLANTED, 5), (STAR_FOR_DEPTH, 4)])
def test_a_suggestion_shows_what_evaluating_that_trade_in_the_league_shows(
    league: TinyLeague, roster_limit: int
) -> None:
    suggestions = targets(league, roster_limit=roster_limit)
    assert suggestions, "the league must produce suggestions for this test to mean anything"

    for s in suggestions:
        evaluation = evaluate_league_trade(
            league.rosters[1],
            league.rosters[s.partner],
            s.get,
            s.give,
            league.values,
            league.weekly,
            league.positions,
            league.slots,
            roster_limit,
        )
        assert (s.market, s.mine, s.theirs) == (
            evaluation.market,
            evaluation.team_a,
            evaluation.team_b,
        )


def test_a_player_the_market_values_at_zero_is_never_targeted() -> None:
    league = dataclasses.replace(PLANTED, values={**PLANTED.values, "WR2": 0.0})

    assert ("WR2",) not in [s.get for s in targets(league)]


def test_a_roster_that_is_not_in_the_league_is_rejected() -> None:
    with pytest.raises(ValueError, match="roster 9"):
        targets(PLANTED, me=9)


# --- waiver pickups -------------------------------------------------------------------------

# One RB and one WR seat, a 3-player roster limit, two weeks. WR9 beats WR1 by 4 in week 1 and
# is on bye in week 2, so he adds 2 points a week. The cut is RB2 (never starts, costs 0), not
# WR1, who still starts in WR9's bye week, even though WR1 is worth less.
FULL_ROSTER = make_league(
    {1: {"RB1": 15, "WR1": 8, "RB2": 6}},
    {"RB": 1, "WR": 1},
    free_agents={"WR9": 12},
    byes={"WR9": {2}},
    values={"RB2": 20},
)


def test_a_pickup_onto_a_full_roster_drops_the_lowest_cost_bench_player() -> None:
    assert pickups(FULL_ROSTER, ["WR9"], roster_limit=3) == [Pickup("WR9", 2.0, "RB2")]


def test_without_a_known_roster_limit_a_pickup_drops_nobody() -> None:
    assert pickups(FULL_ROSTER, ["WR9"]) == [Pickup("WR9", 2.0, None)]


# RB1 15 and WR1 8 start. WR7 and WR8 each add 4 a week (WR8 is worth more), WR6 adds 2. RB9
# wouldn't start over RB1, PK1 has no seat, and WR1 is already on the roster.
WAIVER_POOL = make_league(
    {1: {"RB1": 15, "WR1": 8}},
    {"RB": 1, "WR": 1},
    free_agents={"WR6": 10, "WR7": 12, "WR8": 12, "RB9": 14, "PK1": 20},
    positions={"PK1": "K"},
    values={"WR8": 30},
)
POOL = ["PK1", "RB9", "WR6", "WR7", "WR8", "WR1"]


def test_pickups_rank_by_gain_then_value_and_skip_players_who_would_not_start() -> None:
    assert pickups(WAIVER_POOL, POOL) == [
        Pickup("WR8", 4.0, None),
        Pickup("WR7", 4.0, None),
        Pickup("WR6", 2.0, None),
    ]


def test_the_pickup_limit_keeps_the_best() -> None:
    assert pickups(WAIVER_POOL, POOL, limit=2) == pickups(WAIVER_POOL, POOL)[:2]


# --- properties on seeded random leagues ----------------------------------------------------

POSITION_CHOICES = ["QB", "RB", "WR", "TE", "PK"]  # PK fits no seat
SLOT_CHOICES: list[dict[str, int]] = [
    {"QB": 1, "RB": 2, "WR": 2, "TE": 1, "FLEX": 1},
    {"QB": 1, "RB": 1, "WR": 1, "TE": 1, "SUPER_FLEX": 1},
    {"RB": 1, "WR": 1, "WRRB_FLEX": 1, "REC_FLEX": 1},
    {"TE": 1, "REC_FLEX": 1, "WRRB_FLEX": 1},  # non-nested flex seats
]
CASES = 300


def random_league(
    rng: random.Random, *, teams: int, sizes: tuple[int, int], free_agents: int = 0
) -> TinyLeague:
    """Whole-number points (so ties happen), random byes, some players valued at 0."""
    weeks = rng.randint(1, 4)
    serial = itertools.count(1)

    def players(count: int) -> dict[str, float]:
        return {
            f"{rng.choice(POSITION_CHOICES)}{next(serial)}": float(rng.randint(0, 20))
            for _ in range(count)
        }

    rosters = {rid: players(rng.randint(*sizes)) for rid in range(1, teams + 1)}
    pool = players(free_agents)
    everyone = [pid for roster in rosters.values() for pid in roster] + list(pool)
    return make_league(
        rosters,
        rng.choice(SLOT_CHOICES),
        free_agents=pool,
        weeks=weeks,
        byes={pid: {rng.randint(1, weeks)} for pid in everyone if rng.random() < 0.3},
        values={
            pid: 0.0 if rng.random() < 0.1 else round(rng.uniform(1.0, 60.0), 1) for pid in everyone
        },
    )


def test_random_suggestions_gain_for_me_spare_the_partner_and_stay_in_the_band() -> None:
    broken = []
    for seed in range(CASES):
        rng = random.Random(seed)
        league = random_league(rng, teams=rng.randint(2, 4), sizes=(3, 7))
        tolerance = rng.choice([0.0, 0.5])
        roster_limit = rng.choice([None, 4, 6])
        for s in targets(league, partner_tolerance=tolerance, roster_limit=roster_limit):
            if not (
                s.mine.change > 0
                and s.theirs.change >= -tolerance - 1e-9
                and s.market.margin_share <= 0.15 + 1e-9
            ):
                broken.append((seed, trade_of(s)))

    assert broken == []


def test_random_pickups_match_scoring_every_free_agent_exactly() -> None:
    mismatched = []
    for seed in range(CASES):
        rng = random.Random(seed)
        league = random_league(rng, teams=1, sizes=(2, 9), free_agents=rng.randint(3, 12))
        roster = league.rosters[1]
        free_agents = [pid for pid in league.positions if pid not in roster]
        roster_limit = rng.choice([None, len(roster), len(roster) + 1])
        limit = rng.randint(1, 4)

        scored = []
        for pid in free_agents:
            if league.positions[pid] not in VALUED_POSITIONS:
                continue
            result = lineup_impact(
                roster,
                (),
                [pid],
                league.values,
                league.weekly,
                league.positions,
                league.slots,
                roster_limit=roster_limit,
            )
            if result.change > 1e-9:
                scored.append((pid, result.change, result.dropped[0] if result.dropped else None))
        scored.sort(key=lambda p: (-round(p[1], 6), -league.values[p[0]], p[0]))
        expected = [(pid, round(gain, 6), dropped) for pid, gain, dropped in scored[:limit]]

        found = pickups(league, free_agents, roster_limit=roster_limit, limit=limit)
        if [(p.player_id, round(p.gain, 6), p.dropped) for p in found] != expected:
            mismatched.append(seed)

    assert mismatched == []
