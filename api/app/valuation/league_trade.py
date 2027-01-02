"""Trades inside one league: the market verdict plus what each team's lineup gains or loses.

The calculator answers "who gets more value?". Inside a real league the question that matters
is "does this make my team better?", and the two can disagree: two good players for one star
can win on value and still lose lineup points, because the pair competes for the slots one star
fills and the team receiving more players has to cut someone to make room. So a league trade
reports both: `evaluate_trade` for the market, and each team's best weekly lineup (see
`lineup.py`) before and after, including any forced cut.

A roster here means the players who count against the roster limit: injured reserve is left
out. A player a team sends away from its injured reserve leaves without freeing a spot, and
every player received counts on the active roster until his new manager moves him. Pure
functions only.
"""

from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass

from app.valuation.formats import VALUED_POSITIONS
from app.valuation.lineup import SeasonLineup, optimal_lineup, season_lineup
from app.valuation.trade import TradeEvaluation, evaluate_trade

# Lineup costs equal after rounding to this many decimals are a tie. Without it, float noise
# from summing in a different order could decide which of two equally useless players is cut.
_TIE_DECIMALS = 6

# Who may be cut, in order: players we value (QB/RB/WR/TE) first, then anyone else on the
# roster (kickers, defenses, IDP: their lineup cost reads 0 only because we don't project
# them, so cutting one would be advice we can't back up), and a player the team just received
# only if nothing else is left. Trading for a player in order to cut him makes no sense.
_VALUED, _UNVALUED, _INCOMING = 0, 1, 2


@dataclass(frozen=True)
class LineupImpact:
    """One team's best weekly lineup before and after a trade, in projected points per week.

    `by_position` splits `change` by the position of the starters who score it (flex starters
    count under their own position), so "+6 WR, -2 RB" explains a +4 change. `dropped` lists
    the players cut to get back under the roster limit, in the order they were cut; `after`
    already goes without them. `roster` is the roster after the trade and the cuts, and
    `lineup` its best lineups.
    """

    before: float
    after: float
    change: float
    by_position: dict[str, float]
    dropped: tuple[str, ...]
    roster: tuple[str, ...]
    lineup: SeasonLineup


@dataclass(frozen=True)
class LeagueTradeEvaluation:
    """`market` is the calculator's verdict (`side_a` = what team A receives); `team_a` and
    `team_b` are each team's lineup change."""

    market: TradeEvaluation
    team_a: LineupImpact
    team_b: LineupImpact


def evaluate_league_trade(
    roster_a: Sequence[str],
    roster_b: Sequence[str],
    receives_a: Sequence[str],
    receives_b: Sequence[str],
    values: Mapping[str, float],
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
    roster_limit: int | None,
    *,
    baseline_a: SeasonLineup | None = None,
    baseline_b: SeasonLineup | None = None,
) -> LeagueTradeEvaluation:
    """The market verdict and both teams' lineup change for a trade between two rosters.

    Team A sends `receives_b` and takes in `receives_a`; team B the reverse. The market side
    reuses `evaluate_trade` unchanged, so the verdict matches the calculator for the same
    players and values (`values` must hold every traded player; an unvalued one is 0). Each
    lineup side is `lineup_impact`, which makes and reports any cut the roster limit forces.
    Pass each roster's own `season_lineup` as `baseline_a`/`baseline_b` to skip recomputing it.
    """
    market = evaluate_trade(receives_a, receives_b, values)
    team_a = lineup_impact(
        roster_a,
        receives_b,
        receives_a,
        values,
        weekly,
        positions,
        slots,
        roster_limit=roster_limit,
        baseline=baseline_a,
    )
    team_b = lineup_impact(
        roster_b,
        receives_a,
        receives_b,
        values,
        weekly,
        positions,
        slots,
        roster_limit=roster_limit,
        baseline=baseline_b,
    )
    return LeagueTradeEvaluation(market=market, team_a=team_a, team_b=team_b)


def lineup_impact(
    roster: Sequence[str],
    outgoing: Collection[str],
    incoming: Sequence[str],
    values: Mapping[str, float],
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
    *,
    roster_limit: int | None,
    baseline: SeasonLineup | None = None,
) -> LineupImpact:
    """How one roster's best weekly lineup changes when it sends `outgoing` away and takes
    `incoming` in, after any cut the roster limit forces.

    The cut: when the new roster is over `roster_limit`, the team has to release players
    before the trade can go through, and what they lose is part of the trade's cost. So the
    cut is made here and reported, never silently. Each cut is the player the new lineup
    misses least (lowest lineup cost; ties go to the lower market value, then the lower id),
    chosen one at a time and recomputed after each cut, never one of the players just
    received. A roster already over the limit (a league that shrank its bench mid-season) is
    only cut back to its old size: the trade can't be blamed for an overflow it found.
    `roster_limit=None` means the limit is unknown, so nobody is cut.

    Points per week divide by the number of remaining weeks (0 when none are left).
    """
    before = baseline or season_lineup(roster, weekly, positions, slots)
    leaving = set(outgoing)
    kept = [pid for pid in dict.fromkeys(roster) if pid not in leaving]
    arriving = [pid for pid in dict.fromkeys(incoming) if pid not in kept]
    over = 0
    if roster_limit is not None:
        over = len(kept) + len(arriving) - max(roster_limit, len(set(roster)))
    after_roster, dropped, after = _forced_drops(
        [*kept, *arriving], set(arriving), over, values, weekly, positions, slots
    )
    weeks = before.weeks

    def per_week(points: float) -> float:
        return points / weeks if weeks else 0.0

    return LineupImpact(
        before=per_week(before.total),
        after=per_week(after.total),
        change=per_week(after.total - before.total),
        by_position={
            position: per_week(
                after.points_by_position[position] - before.points_by_position[position]
            )
            for position in VALUED_POSITIONS
        },
        dropped=tuple(dropped),
        roster=tuple(after_roster),
        lineup=after,
    )


def _forced_drops(
    roster: list[str],
    protected: Collection[str],
    count: int,
    values: Mapping[str, float],
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
) -> tuple[list[str], list[str], SeasonLineup]:
    """Cut `count` players one at a time; return the roster left, the cuts and its lineup.

    One at a time, recomputing in between, because two backups can each look free to cut
    while each one covers the other's bye weeks: after the first goes, the second is no
    longer free.
    """
    lineup = season_lineup(roster, weekly, positions, slots)
    dropped: list[str] = []
    for _ in range(count):
        pick = _cheapest_cut(roster, protected, lineup, values, weekly, positions, slots)
        if pick is None:
            break
        roster = [pid for pid in roster if pid != pick]
        dropped.append(pick)
        lineup = season_lineup(roster, weekly, positions, slots)
    return roster, dropped, lineup


def _cheapest_cut(
    roster: Sequence[str],
    protected: Collection[str],
    lineup: SeasonLineup,
    values: Mapping[str, float],
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
) -> str | None:
    """The player to cut: smallest (group, lineup cost, market value, id).

    Lineup cost is computed lazily, because cutting usually happens inside a search that does
    it hundreds of times. Two facts make that exact rather than approximate:

    - Removing a player changes a week's best lineup only if he starts that week (the old
      lineup is still legal and still best without a bench player), so his cost needs only
      the weeks he starts. A player who never starts costs exactly 0.
    - Costs are never negative, so (group, 0, value, id) is a floor on a player's key.
      Visiting players in floor order, the search stops at the first floor that can't beat
      the best key found. On a typical roster with a never-used backup that is after a few
      players, not all of them.
    """
    weeks = lineup.weeks
    started_in: dict[str, list[int]] = {}
    for week, week_lineup in lineup.lineups.items():
        for group in week_lineup.starters.values():
            for pid in group:
                started_in.setdefault(pid, []).append(week)

    def group_of(pid: str) -> int:
        if pid in protected:
            return _INCOMING
        return _VALUED if positions.get(pid) in VALUED_POSITIONS else _UNVALUED

    def cost(pid: str) -> float:
        lost = 0.0
        for week in started_in.get(pid, ()):
            row = weekly[week]
            points = {other: row[other] for other in roster if other != pid and other in row}
            lost += lineup.lineups[week].total - optimal_lineup(points, positions, slots).total
        return round(lost / weeks, _TIE_DECIMALS) if weeks else 0.0

    best: tuple[int, float, float, str] | None = None
    for pid in sorted(roster, key=lambda p: (group_of(p), values.get(p, 0.0), p)):
        floor = (group_of(pid), 0.0, values.get(pid, 0.0), pid)
        if best is not None and floor >= best:
            break
        key = (group_of(pid), cost(pid), values.get(pid, 0.0), pid)
        if best is None or key < best:
            best = key
    return None if best is None else best[3]
