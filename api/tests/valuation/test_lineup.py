"""Lineup optimization on small rosters whose answers can be worked out on paper.

Player ids start with their position ("RB2", "WR1"), so a position map is just the prefix.
The property tests at the bottom compare the exact algorithm with a brute force over every
legal assignment on thousands of seeded random rosters.
"""

import random
from collections.abc import Mapping

import pytest

from app.valuation.formats import SLOT_ELIGIBILITY
from app.valuation.lineup import (
    Lineup,
    lineup_cost,
    optimal_lineup,
    paired_seats,
    season_lineup,
    typical_lineup,
)


def positions_of(ids: Mapping[str, float]) -> dict[str, str]:
    return {pid: pid[:2] for pid in ids}


def best(points: dict[str, float], slots: dict[str, int]) -> Lineup:
    return optimal_lineup(points, positions_of(points), slots)


STANDARD = {"QB": 1, "RB": 2, "WR": 2, "TE": 1, "FLEX": 1}


def test_standard_1qb_lineup_fills_dedicated_slots_then_flex() -> None:
    points = {
        "QB1": 20.0, "QB2": 15.0,
        "RB1": 18.0, "RB2": 12.0, "RB3": 11.0, "RB4": 5.0,
        "WR1": 16.0, "WR2": 14.0, "WR3": 13.0,
        "TE1": 9.0, "TE2": 7.0,
    }  # fmt: skip

    lineup = best(points, STANDARD)

    assert lineup.starters == {
        "QB": ("QB1",),
        "RB": ("RB1", "RB2"),
        "WR": ("WR1", "WR2"),
        "TE": ("TE1",),
        "FLEX": ("WR3",),  # 13 beats RB3's 11 and TE2's 7
    }
    assert lineup.total == 20 + 18 + 12 + 16 + 14 + 9 + 13  # 102
    assert lineup.bench == ("QB2", "RB3", "TE2", "RB4")  # a QB can't fill FLEX


def test_superflex_slot_takes_the_second_quarterback() -> None:
    slots = {**STANDARD, "SUPER_FLEX": 1}
    points = {
        "QB1": 20.0, "QB2": 15.0, "RB1": 18.0, "RB2": 12.0, "RB3": 11.0,
        "WR1": 16.0, "WR2": 14.0, "WR3": 13.0, "TE1": 9.0,
    }  # fmt: skip

    lineup = best(points, slots)

    assert lineup.starters["SUPER_FLEX"] == ("QB2",)
    assert lineup.starters["FLEX"] == ("WR3",)
    assert lineup.total == 89 + 15 + 13  # dedicated 20+18+12+16+14+9, then the two flex seats


def test_wrrb_flex_takes_the_better_of_a_running_back_or_receiver_only() -> None:
    points = {"RB1": 10.0, "RB2": 9.0, "WR1": 8.0, "TE1": 20.0}

    lineup = best(points, {"RB": 1, "WRRB_FLEX": 1})

    assert lineup.starters == {"RB": ("RB1",), "WRRB_FLEX": ("RB2",)}
    assert lineup.total == 19.0
    assert lineup.bench == ("TE1", "WR1")  # no slot accepts a TE here


def test_rec_flex_takes_a_tight_end_over_a_worse_receiver() -> None:
    points = {"WR1": 10.0, "WR2": 7.0, "TE1": 8.0}

    lineup = best(points, {"WR": 1, "REC_FLEX": 1})

    assert lineup.starters == {"WR": ("WR1",), "REC_FLEX": ("TE1",)}
    assert lineup.total == 18.0


def greedy_total(points: dict[str, float], flex_slots: list[str]) -> float:
    """The obvious wrong algorithm: fill flex slots in the given order with the best eligible."""
    taken: set[str] = set()
    total = 0.0
    for slot in flex_slots:
        eligible = [pid for pid in points if pid not in taken and pid[:2] in SLOT_ELIGIBILITY[slot]]
        if eligible:
            pick = max(eligible, key=lambda pid: points[pid])
            taken.add(pick)
            total += points[pick]
    return total


def test_non_nested_flex_sets_beat_greedy_filling() -> None:
    # REC_FLEX accepts WR/TE and WRRB_FLEX accepts RB/WR: neither contains the other.
    points = {"WR1": 10.0, "TE1": 8.0, "RB1": 1.0}
    slots = {"REC_FLEX": 1, "WRRB_FLEX": 1}

    lineup = best(points, slots)

    assert greedy_total(points, ["REC_FLEX", "WRRB_FLEX"]) == 11.0  # WR to REC_FLEX, RB left
    assert lineup.total == 18.0
    assert lineup.starters == {"REC_FLEX": ("TE1",), "WRRB_FLEX": ("WR1",)}


def test_fewer_players_than_slots_leaves_seats_empty() -> None:
    lineup = best({"RB1": 5.0}, {"QB": 1, "RB": 2, "WR": 2, "FLEX": 1})

    assert lineup.starters == {"QB": (), "RB": ("RB1",), "WR": (), "FLEX": ()}
    assert lineup.total == 5.0
    assert lineup.bench == ()


def test_empty_roster_scores_zero() -> None:
    lineup = best({}, STANDARD)

    assert lineup.total == 0.0
    assert lineup.bench == ()
    assert all(group == () for group in lineup.starters.values())


def test_no_slots_puts_everyone_on_the_bench() -> None:
    lineup = best({"QB1": 3.0, "RB1": 4.0}, {})

    assert lineup.starters == {}
    assert lineup.total == 0.0
    assert lineup.bench == ("RB1", "QB1")


def test_player_with_unknown_position_can_only_sit() -> None:
    points = {"RB1": 5.0, "K1": 50.0, "X1": 40.0}

    lineup = optimal_lineup(points, {"RB1": "RB", "K1": "K"}, {"RB": 1, "FLEX": 1})

    assert lineup.starters == {"RB": ("RB1",), "FLEX": ()}
    assert lineup.bench == ("K1", "X1")


def test_equal_points_break_ties_by_player_id_regardless_of_input_order() -> None:
    forward = {"RB1": 10.0, "RB2": 10.0, "RB3": 10.0}
    backward = dict(reversed(list(forward.items())))

    assert best(forward, {"RB": 1, "FLEX": 1}) == best(backward, {"RB": 1, "FLEX": 1})
    lineup = best(forward, {"RB": 1, "FLEX": 1})
    assert lineup.starters == {"RB": ("RB1",), "FLEX": ("RB2",)}
    assert lineup.bench == ("RB3",)


def test_equal_points_across_positions_break_ties_by_player_id() -> None:
    lineup = best({"WR1": 10.0, "RB1": 10.0}, {"FLEX": 1})

    assert lineup.starters == {"FLEX": ("RB1",)}


def test_unknown_slot_code_is_rejected() -> None:
    with pytest.raises(ValueError, match="unknown slot code"):
        best({"RB1": 1.0}, {"K": 1})


def test_negative_slot_count_is_rejected() -> None:
    with pytest.raises(ValueError, match="negative"):
        best({"RB1": 1.0}, {"RB": -1})


# --- season_lineup -----------------------------------------------------------------------

SLOTS_RB_WR = {"RB": 1, "WR": 1}
WEEKLY = {
    1: {"RB1": 10.0, "RB2": 6.0, "WR1": 5.0},
    2: {"RB2": 6.0, "WR1": 4.0},  # RB1 is on bye: no row
}
SEASON_POSITIONS = {"RB1": "RB", "RB2": "RB", "WR1": "WR"}


def test_season_lineup_optimizes_each_week_and_covers_byes() -> None:
    season = season_lineup(["RB1", "RB2", "WR1"], WEEKLY, SEASON_POSITIONS, SLOTS_RB_WR)

    assert season.per_week == {1: 15.0, 2: 10.0}
    assert season.total == 25.0
    assert season.weeks == 2
    assert season.starts == {"RB1": 1, "RB2": 1, "WR1": 2}


def test_season_lineup_reports_points_and_starts_by_position() -> None:
    season = season_lineup(["RB1", "RB2", "WR1"], WEEKLY, SEASON_POSITIONS, SLOTS_RB_WR)

    assert season.points_by_position == {"QB": 0.0, "RB": 16.0, "WR": 9.0, "TE": 0.0}
    assert season.starts_by_position == {"QB": 0, "RB": 2, "WR": 2, "TE": 0}


def test_flex_starters_count_under_their_own_position() -> None:
    weekly = {1: {"RB1": 10.0, "RB2": 8.0}}

    season = season_lineup(["RB1", "RB2"], weekly, {"RB1": "RB", "RB2": "RB"}, {"RB": 1, "FLEX": 1})

    assert season.points_by_position["RB"] == 18.0
    assert season.points_by_position["WR"] == 0.0


def test_a_player_with_no_row_never_counts_as_a_start() -> None:
    weekly = {1: {"RB1": 10.0}, 2: {}}

    season = season_lineup(["RB1"], weekly, {"RB1": "RB"}, {"RB": 1})

    assert season.per_week == {1: 10.0, 2: 0.0}
    assert season.starts == {"RB1": 1}


def test_season_lineup_with_no_weeks_or_no_players_is_zero() -> None:
    assert season_lineup(["RB1"], {}, {"RB1": "RB"}, {"RB": 1}).total == 0.0
    assert season_lineup([], WEEKLY, SEASON_POSITIONS, SLOTS_RB_WR).total == 0.0


def test_duplicate_roster_entries_are_one_player() -> None:
    season = season_lineup(["RB1", "RB1"], {1: {"RB1": 10.0}}, {"RB1": "RB"}, {"RB": 1, "FLEX": 1})

    assert season.total == 10.0


# --- lineup_cost -------------------------------------------------------------------------


def test_lineup_cost_is_points_per_week_lost_without_the_player() -> None:
    roster = ["RB1", "RB2", "WR1"]

    # Without RB1: week 1 RB2 6 + WR 5 = 11 (was 15), week 2 unchanged at 10: lose 4 over 2 weeks.
    assert lineup_cost(roster, "RB1", WEEKLY, SEASON_POSITIONS, SLOTS_RB_WR) == 2.0
    # Without WR1 the WR slot is empty: week 1 loses 5, week 2 loses 4.
    assert lineup_cost(roster, "WR1", WEEKLY, SEASON_POSITIONS, SLOTS_RB_WR) == 4.5


def test_lineup_cost_of_a_bench_player_is_zero_when_nobody_needs_covering() -> None:
    weekly = {1: {"RB1": 10.0, "RB2": 1.0}, 2: {"RB1": 10.0, "RB2": 1.0}}

    cost = lineup_cost(["RB1", "RB2"], "RB2", weekly, {"RB1": "RB", "RB2": "RB"}, {"RB": 1})

    assert cost == 0.0


def test_lineup_cost_of_a_stranger_or_with_no_weeks_is_zero() -> None:
    assert lineup_cost(["RB1"], "RB9", WEEKLY, SEASON_POSITIONS, SLOTS_RB_WR) == 0.0
    assert lineup_cost(["RB1"], "RB1", {}, SEASON_POSITIONS, SLOTS_RB_WR) == 0.0


def test_lineup_cost_accepts_a_precomputed_baseline() -> None:
    roster = ["RB1", "RB2", "WR1"]
    baseline = season_lineup(roster, WEEKLY, SEASON_POSITIONS, SLOTS_RB_WR)

    assert (
        lineup_cost(roster, "RB1", WEEKLY, SEASON_POSITIONS, SLOTS_RB_WR, baseline=baseline) == 2.0
    )


# --- property tests against brute force --------------------------------------------------

SLOT_CONFIGS: list[dict[str, int]] = [
    {"QB": 1, "RB": 1, "WR": 1, "TE": 1, "FLEX": 1},
    {"QB": 1, "RB": 2, "WR": 1, "SUPER_FLEX": 1},
    {"RB": 1, "WRRB_FLEX": 1, "REC_FLEX": 1},
    {"WR": 1, "WRRB_FLEX": 1, "REC_FLEX": 1, "FLEX": 1},
    {"FLEX": 2, "SUPER_FLEX": 1, "REC_FLEX": 1, "WRRB_FLEX": 1},
    {"QB": 1, "TE": 1, "FLEX": 2},
    {"RB": 2, "WR": 2},
]
POSITION_CHOICES = ["QB", "RB", "WR", "TE", "K"]  # K fits no slot
CASES = 2000


def random_roster(rng: random.Random) -> dict[str, float]:
    """Up to 10 players. Points are multiples of 0.5 so every sum is exact in floating point."""
    size = rng.randint(0, 10)
    return {f"{rng.choice(POSITION_CHOICES)}{i}": rng.randint(0, 60) / 2 for i in range(size)}


def brute_force_total(points: Mapping[str, float], slots: Mapping[str, int]) -> float:
    """Best total over EVERY legal assignment (any seat may stay empty), with no cleverness."""
    seats = [slot for slot, count in slots.items() for _ in range(count)]
    players = list(points)

    def go(seat: int, used: frozenset[str]) -> float:
        if seat == len(seats):
            return 0.0
        result = go(seat + 1, used)  # leave the seat empty
        for pid in players:
            if pid not in used and pid[:2] in SLOT_ELIGIBILITY[seats[seat]]:
                result = max(result, points[pid] + go(seat + 1, used | {pid}))
        return result

    return go(0, frozenset())


def test_exact_lineup_equals_brute_force_on_random_rosters() -> None:
    rng = random.Random(2026)
    for case in range(CASES):
        points = random_roster(rng)
        slots = rng.choice(SLOT_CONFIGS)

        lineup = best(points, slots)

        assert lineup.total == brute_force_total(points, slots), (case, points, slots)


def test_a_league_with_a_dozen_flex_seats_is_solved_without_trying_every_lineup() -> None:
    # Trying every assignment here takes hours, so this test hangs if the search comes back.
    # 15 each of RB/WR/TE score 1..45, and 12 FLEX seats take anyone: 45 + 44 + ... + 34 = 474.
    points = {f"{('RB', 'WR', 'TE')[i % 3]}{i}": float(i) for i in range(1, 46)}

    assert best(points, {"FLEX": 12}).total == 474.0


def test_random_lineups_are_legal_and_account_for_every_player() -> None:
    rng = random.Random(7)
    for case in range(CASES):
        points = random_roster(rng)
        slots = rng.choice(SLOT_CONFIGS)

        lineup = best(points, slots)

        started = [pid for group in lineup.starters.values() for pid in group]
        assert len(started) == len(set(started)), (case, points, slots)
        assert sorted(started + list(lineup.bench)) == sorted(points), (case, points, slots)
        for slot, group in lineup.starters.items():
            assert len(group) <= slots[slot], (case, points, slots)
            assert all(pid[:2] in SLOT_ELIGIBILITY[slot] for pid in group), (case, points, slots)
        assert lineup.total == sum(points[pid] for pid in started), (case, points, slots)


def test_adding_a_player_never_lowers_the_total() -> None:
    rng = random.Random(11)
    for case in range(CASES):
        points = random_roster(rng)
        slots = rng.choice(SLOT_CONFIGS)
        extra_id = rng.choice(["QB99", "RB99", "WR99", "TE99"])
        extra_points = rng.randint(0, 60) / 2

        before = best(points, slots).total
        after = best({**points, extra_id: extra_points}, slots).total

        assert after >= before, (case, points, slots, extra_id, extra_points)


def test_removing_a_player_never_raises_the_total() -> None:
    rng = random.Random(13)
    checked = 0
    for case in range(CASES):
        points = random_roster(rng)
        if not points:
            continue
        slots = rng.choice(SLOT_CONFIGS)
        removed = rng.choice(sorted(points))

        before = best(points, slots).total
        after = best({pid: pts for pid, pts in points.items() if pid != removed}, slots).total

        assert after <= before, (case, points, slots, removed)
        checked += 1
    assert checked > CASES * 0.9  # empty rosters are rare, so this checks the loop did its job


def test_a_bye_does_not_lower_a_player_in_the_typical_lineup() -> None:
    weekly = {1: {"RB1": 20.0, "RB2": 12.0}, 2: {"RB2": 14.0}}  # RB1 has week 2 off

    lineup, points = typical_lineup(
        ["RB1", "RB2", "RB9"], weekly, positions_of(weekly[1]), {"RB": 1}
    )

    assert lineup.starters == {"RB": ("RB1",)}
    assert points == {"RB1": 20.0, "RB2": 13.0}  # RB9 has no projection at all


def test_paired_seats_keep_a_player_in_his_row_and_leave_gaps_as_none() -> None:
    slots = {"WR": 2, "TE": 1, "FLEX": 1}
    before = best({"WR1": 16.0, "WR2": 14.0, "WR3": 9.0, "TE1": 8.0}, slots)
    after = best({"WR2": 14.0, "WR4": 20.0, "WR3": 9.0}, slots)  # WR1 and TE1 for WR4

    assert paired_seats(before, after, slots) == [
        ("WR", "WR1", "WR4"),
        ("WR", "WR2", "WR2"),
        ("TE", "TE1", None),
        ("FLEX", "WR3", "WR3"),
    ]
