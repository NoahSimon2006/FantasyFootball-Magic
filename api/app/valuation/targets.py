"""Trade targets and waiver pickups: moves that make one team's weekly lineup better.

A trade target is a trade with another team in the league where three things hold at once:
my lineup gains, the partner's lineup doesn't lose (beyond `partner_tolerance`), and the
market calls it fair (the value gap is within `fairness_band` of the larger side). Asking for
all three is what makes a suggestion worth sending: a trade only I gain from gets declined.

Scoring every candidate with exact week-by-week lineups is too slow (thousands of trades, two
teams each, a dozen weeks), so the search runs in two stages:

1. **Prune** with one season-long lineup per roster: each player's projected points averaged
   over the remaining weeks and a single optimization, instead of one per week. Averaging
   (rather than summing) keeps stage 1 in points per week, the unit of `partner_tolerance`
   and of stage 2. Every 1-for-1 and 2-for-1 (I give two) trade with every other team is
   covered.
2. **Rescore** the most promising `rescore` trades with the exact weekly lineups both teams
   would field, including any cut the trade forces on a full roster. That is
   `league_trade.lineup_impact`, so a suggestion shows the same numbers the in-league trade
   evaluator shows for that trade.

Stage 1 is a heuristic (a season-long lineup ignores byes), but within its own metric the
pruning is exact, because points are never negative:

- Fairness is checked first: it is arithmetic, no lineup needed.
- A player can only help me if he would start for me. Whatever I give, my gain from getting
  him is at most what my lineup gains from simply adding him, since giving players away never
  raises a lineup. When that is zero, no trade for him is tried at all.
- Giving more never helps me more: my lineup without two players is no better than without
  either one. So a pair is only tried when each of its players, given alone, still leaves me
  better off.

Ranking is by my lineup gain, then the partner's, then player ids, so the order never depends
on the order rosters arrive in. At most one suggestion per player I would get (the best
package for him), so one star can't fill the list with throw-in variants of the same trade.
"""

from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from itertools import combinations

from app.valuation.formats import VALUED_POSITIONS
from app.valuation.league_trade import LineupImpact, lineup_impact
from app.valuation.lineup import SeasonLineup, optimal_lineup, season_lineup
from app.valuation.trade import TradeEvaluation, evaluate_trade

# A suggestion's value gap may be at most this share of the larger side. Wider than the
# calculator's 5% "even" call: the lineup gain is the point of these trades, and a partner
# who gains lineup points can accept giving up a little value.
FAIRNESS_BAND = 0.15
# How many points per week the partner's lineup may lose. 0: never suggest a trade that
# makes the other team worse, since they would just decline it.
PARTNER_TOLERANCE = 0.0
MAX_GIVE = 2
# Trades rescored exactly in stage 2, and at most this many of them per target player so
# one star's throw-in variants can't crowd every other target out of the rescoring.
RESCORE_LIMIT = 60
VARIANTS_PER_TARGET = 3

# Gains this small are float noise, not a reason to make a move.
_EPSILON = 1e-9
_TIE_DECIMALS = 6


@dataclass(frozen=True)
class Suggestion:
    """One trade with one partner, framed from my side: `market.side_a` is what I receive.

    `give` is ordered most valuable first. `mine` and `theirs` are the exact weekly lineup
    changes (after any forced cut), in points per week.
    """

    partner: int
    give: tuple[str, ...]
    get: tuple[str, ...]
    market: TradeEvaluation
    mine: LineupImpact
    theirs: LineupImpact

    @property
    def value_gap(self) -> float:
        """Market value I receive minus what I give, after the depth discount."""
        return self.market.side_a.adjusted_total - self.market.side_b.adjusted_total


@dataclass(frozen=True)
class TargetSearch:
    """`searched` counts every trade the search covered: each 1-for-1 and 2-for-1 between my
    offerable players and another team's valued players. Each one was either scored or
    ruled out by one of the exact bounds above."""

    searched: int
    suggestions: tuple[Suggestion, ...]


@dataclass(frozen=True)
class Pickup:
    """A free agent worth adding: `gain` is lineup points per week after the cut (`dropped`)
    that makes room on a full roster."""

    player_id: str
    gain: float
    dropped: str | None


@dataclass(frozen=True)
class _Candidate:
    """A trade that passed stage 1, with its estimated lineup changes in points per week
    (lineups over average weekly points, no cuts; stage 2 rescores them exactly)."""

    partner: int
    give: tuple[str, ...]  # sorted by id
    target: str
    my_change: float
    partner_change: float

    def rank(self) -> tuple[float, float, tuple[str, ...], str, int]:
        return (
            -round(self.my_change, _TIE_DECIMALS),
            -round(self.partner_change, _TIE_DECIMALS),
            self.give,
            self.target,
            self.partner,
        )


def suggest_trades(
    me: int,
    rosters: Mapping[int, Sequence[str]],
    values: Mapping[str, float],
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
    *,
    roster_limit: int | None = None,
    baselines: Mapping[int, SeasonLineup] | None = None,
    fairness_band: float = FAIRNESS_BAND,
    partner_tolerance: float = PARTNER_TOLERANCE,
    max_give: int = MAX_GIVE,
    limit: int = 10,
    rescore: int = RESCORE_LIMIT,
) -> TargetSearch:
    """The best trades for roster `me` with any other roster in `rosters`, best first.

    `rosters` holds each team's players who count against the roster limit (no injured
    reserve). Only players with a positive market value are offered or targeted: a player
    the market values at 0 can't balance a trade. `baselines` (roster id -> its own
    `season_lineup`) saves recomputing lineups the caller already has. See the module
    docstring for the two stages and why the pruning is safe.
    """
    if me not in rosters:
        raise ValueError(f"roster {me} is not one of the rosters")
    if max_give < 1:
        raise ValueError(f"max_give must be at least 1, got {max_give}")
    mine = list(dict.fromkeys(rosters[me]))
    owned = set(mine)
    average = _average_points(weekly)

    def average_week(players: Iterable[str]) -> float:
        points = {pid: average[pid] for pid in players if pid in average}
        return optimal_lineup(points, positions, slots).total

    offers = sorted(pid for pid in mine if values.get(pid, 0.0) > 0)
    packages = [combo for size in range(1, max_give + 1) for combo in combinations(offers, size)]
    my_base = average_week(mine)

    searched = 0
    candidates: list[_Candidate] = []
    for partner in sorted(rosters):
        if partner == me:
            continue
        theirs = list(dict.fromkeys(rosters[partner]))
        targets = sorted(pid for pid in theirs if values.get(pid, 0.0) > 0 and pid not in owned)
        searched += len(targets) * len(packages)
        partner_base = average_week(theirs)
        for target in targets:
            if average_week([*mine, target]) - my_base <= _EPSILON:
                continue  # he wouldn't start for me, so no trade for him can help
            alone = {
                give: average_week([*(pid for pid in mine if pid != give), target]) - my_base
                for give in offers
            }
            useful = [give for give in offers if alone[give] > _EPSILON]
            for size in range(1, max_give + 1):
                for give_set in combinations(useful, size):
                    market = evaluate_trade([target], give_set, values)
                    if market.margin_share > fairness_band + _EPSILON:
                        continue
                    my_change = (
                        alone[give_set[0]]
                        if size == 1
                        else average_week([*(p for p in mine if p not in give_set), target])
                        - my_base
                    )
                    if my_change <= _EPSILON:
                        continue
                    partner_change = (
                        average_week([*(p for p in theirs if p != target), *give_set])
                        - partner_base
                    )
                    if partner_change < -partner_tolerance - _EPSILON:
                        continue
                    candidates.append(
                        _Candidate(partner, give_set, target, my_change, partner_change)
                    )

    candidates.sort(key=_Candidate.rank)
    shortlist: list[_Candidate] = []
    per_target: Counter[str] = Counter()
    for candidate in candidates:
        if len(shortlist) == rescore:
            break
        if per_target[candidate.target] < VARIANTS_PER_TARGET:
            per_target[candidate.target] += 1
            shortlist.append(candidate)

    lineups = dict(baselines or {})

    def baseline(roster_id: int) -> SeasonLineup:
        if roster_id not in lineups:
            lineups[roster_id] = season_lineup(rosters[roster_id], weekly, positions, slots)
        return lineups[roster_id]

    scored: list[Suggestion] = []
    for candidate in shortlist:
        my_impact = lineup_impact(
            mine,
            candidate.give,
            [candidate.target],
            values,
            weekly,
            positions,
            slots,
            roster_limit=roster_limit,
            baseline=baseline(me),
        )
        if my_impact.change <= _EPSILON:
            continue
        their_impact = lineup_impact(
            rosters[candidate.partner],
            [candidate.target],
            candidate.give,
            values,
            weekly,
            positions,
            slots,
            roster_limit=roster_limit,
            baseline=baseline(candidate.partner),
        )
        if their_impact.change < -partner_tolerance - _EPSILON:
            continue
        give = tuple(sorted(candidate.give, key=lambda pid: (-values[pid], pid)))
        get = (candidate.target,)
        scored.append(
            Suggestion(
                partner=candidate.partner,
                give=give,
                get=get,
                # Recomputed in the order shown, so it equals the in-league evaluator's verdict
                # for the same trade down to the order of the players listed.
                market=evaluate_trade(get, give, values),
                mine=my_impact,
                theirs=their_impact,
            )
        )

    scored.sort(
        key=lambda s: (
            -round(s.mine.change, _TIE_DECIMALS),
            -round(s.theirs.change, _TIE_DECIMALS),
            tuple(sorted(s.give)),
            s.get,
            s.partner,
        )
    )
    picked: list[Suggestion] = []
    seen: set[tuple[str, ...]] = set()
    for suggestion in scored:
        if len(picked) == limit:
            break
        if suggestion.get not in seen:
            seen.add(suggestion.get)
            picked.append(suggestion)
    return TargetSearch(searched=searched, suggestions=tuple(picked))


def free_agent_upgrades(
    roster: Sequence[str],
    free_agents: Iterable[str],
    values: Mapping[str, float],
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
    *,
    roster_limit: int | None = None,
    baseline: SeasonLineup | None = None,
    limit: int = 10,
) -> list[Pickup]:
    """The free agents that add the most weekly lineup points to `roster`, best first.

    Each pickup is scored exactly: the roster's best weekly lineups with him, minus without,
    after cutting the player the new lineup misses least when the roster is full (the same
    cut rule as a trade, see `league_trade.lineup_impact`). Ties go to the higher market value,
    then the lower id. Only gains above zero are returned.

    Scoring hundreds of free agents exactly is slow, so they are visited in order of an upper
    bound on their gain and the search stops once the bound can't reach the current top
    `limit` (branch and bound; nothing that could make the list is skipped). The bound, per
    week: a new player adds at most his own points (take him back out and what remains is a
    legal lineup without him). When every seat is already filled he adds at most his points
    minus the lowest starter's. The sets of players that can be seated together form a
    matroid, so the new best lineup is the old one with him in and at most one starter out,
    and whoever goes out scores no less than the lowest starter. A cut only lowers the gain,
    so it stays a bound.
    """
    mine = list(dict.fromkeys(roster))
    base = baseline or season_lineup(mine, weekly, positions, slots)
    seats = sum(slots.values())
    if base.weeks == 0 or seats == 0 or limit < 1:
        return []
    floors: dict[int, float | None] = {}  # week -> lowest starter's points; None: a seat is empty
    for week, lineup in base.lineups.items():
        starters = [pid for group in lineup.starters.values() for pid in group]
        floors[week] = None if len(starters) < seats else min(weekly[week][pid] for pid in starters)

    def ceiling(pid: str) -> float:
        total = 0.0
        for week, floor in floors.items():
            points = weekly[week].get(pid)
            if points is not None:
                total += points if floor is None else max(0.0, points - floor)
        return total / base.weeks

    owned = set(mine)
    pool = sorted(
        (
            (ceiling(pid), pid)
            for pid in dict.fromkeys(free_agents)
            if pid not in owned and positions.get(pid) in VALUED_POSITIONS
        ),
        key=lambda item: (-item[0], item[1]),
    )
    margin = 10.0**-_TIE_DECIMALS  # the bound must clear the cut-off even after rounding
    found: list[Pickup] = []
    for bound, pid in pool:
        if bound <= _EPSILON:
            break
        if len(found) == limit and bound < round(found[-1].gain, _TIE_DECIMALS) - margin:
            break
        impact = lineup_impact(
            mine,
            (),
            [pid],
            values,
            weekly,
            positions,
            slots,
            roster_limit=roster_limit,
            baseline=base,
        )
        if impact.change <= _EPSILON:
            continue
        found.append(Pickup(pid, impact.change, impact.dropped[0] if impact.dropped else None))
        found.sort(
            key=lambda p: (
                -round(p.gain, _TIE_DECIMALS),
                -values.get(p.player_id, 0.0),
                p.player_id,
            )
        )
        del found[limit:]
    return found


def _average_points(weekly: Mapping[int, Mapping[str, float]]) -> dict[str, float]:
    """Each player's projected points per week, averaged over every week in `weekly`. A week
    he isn't projected for (a bye) counts as 0, as it does for the team that rosters him."""
    totals: dict[str, float] = {}
    for week in sorted(weekly):
        for pid, points in weekly[week].items():
            totals[pid] = totals.get(pid, 0.0) + points
    return {pid: total / len(weekly) for pid, total in totals.items()}
