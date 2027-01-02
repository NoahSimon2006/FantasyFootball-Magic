"""Best legal lineups: who a team should start, and what that is worth.

A team's strength in redraft is the points its best legal lineup scores, not the sum of its
roster's trade values. "Legal" means each starting slot holds a player whose position the slot
accepts (see SLOT_ELIGIBILITY) and nobody starts twice. This module is pure: points in,
lineups out.

Points are assumed to be non-negative (projections are). That is what makes "fill every slot
you can" optimal and "adding a player never lowers the total" true.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from app.valuation.formats import SLOT_ELIGIBILITY, VALUED_POSITIONS


@dataclass(frozen=True)
class Lineup:
    """One week's best lineup.

    `starters` has an entry for every configured slot (an empty tuple when the roster ran out
    of eligible players); a slot with several seats lists them best-first. `bench` is everyone
    else, best-first, including players whose position no slot accepts (K, DEF, unknown).
    """

    starters: dict[str, tuple[str, ...]]
    total: float
    bench: tuple[str, ...]


@dataclass(frozen=True)
class SeasonLineup:
    """A roster's best lineup, optimized separately for each remaining week.

    `starts` counts only weeks a player had a projection row and started: a bye-week player
    has no row, so he neither scores nor "starts". Flex starters are counted under their own
    position in `points_by_position` and `starts_by_position`, which always hold all four
    valued positions so callers never need a default.
    """

    total: float
    per_week: dict[int, float]
    starts: dict[str, int]
    points_by_position: dict[str, float]
    starts_by_position: dict[str, int]
    weeks: int
    lineups: dict[int, Lineup]


def _validate_slots(slots: Mapping[str, int]) -> None:
    for slot, count in slots.items():
        if slot not in SLOT_ELIGIBILITY:
            raise ValueError(f"unknown slot code: {slot!r}")
        if count < 0:
            raise ValueError(f"slot {slot!r} has a negative count: {count}")


def _ranked(player_ids: Sequence[str], points: Mapping[str, float]) -> list[str]:
    """Best first; equal points break by player id so results never depend on input order."""
    return sorted(player_ids, key=lambda player_id: (-points[player_id], player_id))


def optimal_lineup(
    points: Mapping[str, float], positions: Mapping[str, str], slots: Mapping[str, int]
) -> Lineup:
    """The maximum-points legal lineup for one week. Exact, not greedy.

    Why not greedy: when flex slots accept different position sets that aren't nested,
    filling them in any fixed order can be beaten. With REC_FLEX (WR/TE) and WRRB_FLEX (RB/WR)
    and only WR 10, TE 8, RB 1, taking the best player for REC_FLEX first (the WR) leaves
    WRRB_FLEX with the RB: 11 points. Putting the TE in REC_FLEX and the WR in WRRB_FLEX
    scores 18.

    Step 1, dedicated slots (QB/RB/WR/TE) take the top-k players at their position. Exchange
    argument: if an optimal lineup starts a worse same-position player in a dedicated slot,
    swap in the better one. If the better one sat on the bench the total rises. If he sat in
    a flex slot, the two trade places, which keeps the total and stays legal because the flex
    slot accepts that position too.

    Step 2, the remaining flex-type slots (FLEX, SUPER_FLEX, WRRB_FLEX, REC_FLEX) go to the
    remaining players best first. Each one is seated if the players already seated can be
    shuffled to make room, and skipped otherwise. The sets of players that can be seated
    together form a transversal matroid, and on a matroid taking the best first is optimal.
    The work grows with the cube of the seat count at worst, where trying every assignment
    grows exponentially: leagues with a dozen flex seats exist, and one of them would hang.

    Ties break deterministically: players rank by (points desc, id).
    """
    _validate_slots(slots)
    by_position: dict[str, list[str]] = {position: [] for position in VALUED_POSITIONS}
    for player_id in _ranked(list(points), points):
        position = positions.get(player_id)
        if position is not None and position in by_position:
            by_position[position].append(player_id)

    starters: dict[str, tuple[str, ...]] = {}
    flex_slots: list[str] = []
    for slot in sorted(slots, key=lambda code: (len(SLOT_ELIGIBILITY[code]), code)):
        count = slots[slot]
        if count == 0:
            continue
        eligible = SLOT_ELIGIBILITY[slot]
        if len(eligible) == 1:
            pool = by_position[eligible[0]]
            starters[slot] = tuple(pool[:count])
            by_position[eligible[0]] = pool[count:]
        else:
            flex_slots.extend([slot] * count)

    chosen = _best_flex_assignment(flex_slots, by_position, points)
    for slot in dict.fromkeys(flex_slots):
        seats = [
            pid for seat_slot, pid in zip(flex_slots, chosen, strict=True) if seat_slot == slot
        ]
        filled = [pid for pid in seats if pid is not None]
        starters[slot] = tuple(_ranked(filled, points))

    started = {pid for group in starters.values() for pid in group}
    bench = _ranked([pid for pid in points if pid not in started], points)
    total = sum(points[pid] for group in starters.values() for pid in group)
    return Lineup(starters=starters, total=total, bench=tuple(bench))


def _best_flex_assignment(
    flex_slots: Sequence[str], by_position: Mapping[str, Sequence[str]], points: Mapping[str, float]
) -> list[str | None]:
    """One player (or None for an empty seat) per flex seat, maximizing total points."""
    seats = len(flex_slots)
    eligible_positions = {pos for slot in flex_slots for pos in SLOT_ELIGIBILITY[slot]}
    # m seats use at most m players, so nobody below his position's top m is ever needed.
    position_of = {pid: pos for pos in eligible_positions for pid in by_position[pos][:seats]}
    seated: list[str | None] = [None] * seats

    def seat(player_id: str, visited: set[int]) -> bool:
        """Seat the player, moving others to another seat they can fill if that's needed."""
        options = [
            i
            for i, slot in enumerate(flex_slots)
            if i not in visited and position_of[player_id] in SLOT_ELIGIBILITY[slot]
        ]
        for i in options:
            if seated[i] is None:
                seated[i] = player_id
                return True
        for i in options:
            if i in visited:  # a deeper call already found this seat can't be freed
                continue
            visited.add(i)
            occupant = seated[i]
            if occupant is not None and seat(occupant, visited):
                seated[i] = player_id
                return True
        return False

    full: set[str] = set()
    for player_id in _ranked(list(position_of), points):
        # Once one player at a position can't be seated, no later one at it can be either.
        if position_of[player_id] not in full and not seat(player_id, set()):
            full.add(position_of[player_id])
    return seated


def season_lineup(
    roster: Sequence[str],
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
) -> SeasonLineup:
    """Best lineup for each remaining week, optimized independently, then summed.

    `weekly` maps week -> player id -> projected points. A rostered player with no row that
    week (bye, injury, not projected) can't score, so he sits out that week's optimization
    entirely. That is how depth earns credit: a good backup starts in the starter's bye week
    and the team's total shows it. A fresh optimum per week is also the realistic model,
    since managers re-set their lineups weekly.
    """
    unique = list(dict.fromkeys(roster))
    starts: dict[str, int] = {}
    points_by_position = dict.fromkeys(VALUED_POSITIONS, 0.0)
    starts_by_position = dict.fromkeys(VALUED_POSITIONS, 0)
    per_week: dict[int, float] = {}
    lineups: dict[int, Lineup] = {}
    for week in sorted(weekly):
        row = weekly[week]
        lineup = optimal_lineup({pid: row[pid] for pid in unique if pid in row}, positions, slots)
        lineups[week] = lineup
        per_week[week] = lineup.total
        for group in lineup.starters.values():
            for pid in group:
                starts[pid] = starts.get(pid, 0) + 1
                position = positions[pid]
                points_by_position[position] += row[pid]
                starts_by_position[position] += 1
    return SeasonLineup(
        total=sum(per_week.values()),
        per_week=per_week,
        starts=starts,
        points_by_position=points_by_position,
        starts_by_position=starts_by_position,
        weeks=len(per_week),
        lineups=lineups,
    )


def typical_lineup(
    roster: Sequence[str],
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
) -> tuple[Lineup, dict[str, float]]:
    """The lineup a team starts in a normal week, and each rostered player's points in it.

    "Normal" means everyone is playing: a player's points are his average over the weeks he has
    a projection, so a bye doesn't count against him. `season_lineup` is the number to judge a
    trade by, since byes are real; this is the one to read, because a manager thinks of a
    lineup as names in slots and not as seventeen of them. A player with no projected week left
    is absent from both results.
    """
    points: dict[str, float] = {}
    for pid in dict.fromkeys(roster):
        played = [row[pid] for row in weekly.values() if pid in row]
        if played:
            points[pid] = sum(played) / len(played)
    return optimal_lineup(points, positions, slots), points


def paired_seats(
    before: Lineup, after: Lineup, slots: Mapping[str, int]
) -> list[tuple[str, str | None, str | None]]:
    """Two lineups seat by seat: (slot, who had it, who has it now), dedicated slots first.

    Someone who keeps his slot is paired with himself, so a row where the two differ always
    means a real change and never two receivers listed in the other order.
    """
    rows: list[tuple[str, str | None, str | None]] = []
    order = [
        *VALUED_POSITIONS,
        *(code for code in SLOT_ELIGIBILITY if code not in VALUED_POSITIONS),
    ]
    for slot in order:
        count = slots.get(slot, 0)
        old, new = before.starters.get(slot, ()), after.starters.get(slot, ())
        arrived: list[str | None] = [pid for pid in new if pid not in old]
        arrived += [None] * (count - len(new))
        for pid in [*old, *[None] * (count - len(old))]:
            rows.append((slot, pid, pid if pid is not None and pid in new else arrived.pop(0)))
    return rows


def lineup_cost(
    roster: Sequence[str],
    player_id: str,
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
    *,
    baseline: SeasonLineup | None = None,
) -> float:
    """Projected points per week the team loses if `player_id` leaves its roster.

    It is the whole-lineup difference (best lineup with him minus best lineup without him),
    so it already accounts for who steps in: a star with a near-equal backup costs little, a
    lone TE costs a lot, and a bench player costs only the bye weeks he covers. A player not on
    the roster, or no weeks left to play, costs 0. Pass `baseline` (the roster's own
    `season_lineup`) to avoid recomputing it for every player on a roster.
    """
    if player_id not in roster:
        return 0.0
    with_player = baseline or season_lineup(roster, weekly, positions, slots)
    if with_player.weeks == 0:
        return 0.0
    without = season_lineup([pid for pid in roster if pid != player_id], weekly, positions, slots)
    return (with_player.total - without.total) / with_player.weeks
