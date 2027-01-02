"""Team strength: power scores, position-group ranks, bench trade value, needs and surplus.

Everything here turns lineup results (see `lineup.py`) into numbers a league page can show.
Grades are ranks within the league, never letters: a rank means something ("3rd of 12") with
no cutoffs to defend, and it scales with the league's real team count. Pure functions only.
"""

import statistics
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass

from app.valuation.formats import SLOT_ELIGIBILITY, VALUED_POSITIONS
from app.valuation.lineup import SeasonLineup, lineup_cost, season_lineup

# Scores equal after rounding to this many decimals count as tied, so 0.1 + 0.2 and 0.3 (which
# differ by float noise, not by any real amount of football) share a rank.
_TIE_DECIMALS = 6

# How many surplus players to name, and how heavily a player's lineup cost weighs against his
# market value. Cost is converted to season points first (cost x weeks) so both sides are in
# the same unit: rest-of-season points. Weight 1 reads "what the market pays minus what he
# earns my lineup".
SURPLUS_LIMIT = 3
SURPLUS_COST_WEIGHT = 1.0

# Gains smaller than this are float noise, not a need.
_NEED_EPSILON = 1e-9


@dataclass(frozen=True)
class Grade:
    """A team's standing in one group: 1 = best, `of` = number of teams in the league.

    Tied teams share the best rank of the tie ("T-3rd"); the next rank skips. `z` is the
    league-relative z-score, for shading a heatmap only.
    """

    rank: int
    tied: bool
    of: int
    z: float


@dataclass(frozen=True)
class TeamNeeds:
    """`needs`: positions where a league-median starter would help most, best first.
    `need_gains`: that gain in lineup points per week, for every valued position.
    `surplus`: player ids the team can best afford to trade away, best first."""

    needs: tuple[str, ...]
    need_gains: dict[str, float]
    surplus: tuple[str, ...]


def _competition_ranks(scores: Mapping[int, float]) -> dict[int, tuple[int, bool]]:
    """team -> (rank, tied) with 1 = highest score; ties share the best rank, next rank skips."""
    rounded = {team: round(score, _TIE_DECIMALS) for team, score in scores.items()}
    result: dict[int, tuple[int, bool]] = {}
    for team, score in rounded.items():
        better = sum(1 for other in rounded.values() if other > score)
        equal = sum(1 for other in rounded.values() if other == score)
        result[team] = (better + 1, equal > 1)
    return result


def group_points_over_replacement(
    season: SeasonLineup, replacement_ros: Mapping[str, float], weeks: int
) -> dict[str, float]:
    """Per position, starting points above what a free replacement would score, per week.

    For each week a position's starter was in the lineup, compare his points with the
    replacement player's weekly share: `replacement_ros[position] / weeks`, i.e. the
    rest-of-season replacement level spread evenly (a stated approximation: replacement
    doesn't actually score evenly). Summing over those starts and dividing by `weeks` gives
    points per week over replacement. A week the group fielded no starter adds nothing, since
    the team could have started the replacement for exactly the replacement score.
    """
    if weeks < 1:
        raise ValueError(f"weeks must be at least 1, got {weeks}")
    result: dict[str, float] = {}
    for position in VALUED_POSITIONS:
        weekly_replacement = replacement_ros.get(position, 0.0) / weeks
        surplus = (
            season.points_by_position.get(position, 0.0)
            - season.starts_by_position.get(position, 0) * weekly_replacement
        )
        result[position] = surplus / weeks
    return result


def grade_league(scores: Mapping[int, Mapping[str, float]]) -> dict[int, dict[str, Grade]]:
    """Rank every team in every group. `scores` is team id -> group -> score (higher = better).

    The z-score uses the population standard deviation (the league is the whole population,
    not a sample of some larger one). A group with no spread has nothing to rank: every z is 0
    and every team ties at rank 1, which the UI shows as an honest "T-1st" instead of an
    arbitrary order. Scores are rounded to 6 decimals first, so float noise can't break a tie.
    All teams must have the same groups.
    """
    if not scores:
        return {}
    groups = list(next(iter(scores.values())))
    for team, team_scores in scores.items():
        if set(team_scores) != set(groups):
            raise ValueError(f"team {team} has different groups than the rest of the league")
    teams = len(scores)
    grades: dict[int, dict[str, Grade]] = {team: {} for team in scores}
    for group in groups:
        rounded = {team: round(scores[team][group], _TIE_DECIMALS) for team in scores}
        mean = sum(rounded.values()) / teams
        sigma = statistics.pstdev(rounded.values())
        ranks = _competition_ranks(rounded)
        flat = len(set(rounded.values())) == 1
        for team in scores:
            rank, tied = ranks[team]
            z = 0.0 if flat or sigma == 0 else (rounded[team] - mean) / sigma
            grades[team][group] = Grade(rank=rank, tied=tied, of=teams, z=z)
    return grades


def power_ranks(lineup_points: Mapping[int, float]) -> dict[int, int]:
    """Overall rank by projected lineup points per week; 1 = best. Ties share a rank.

    The same competition ranking as the group grades, so "3rd" means the same thing on every
    column. Callers that need a total order break ties by team id.
    """
    return {team: rank for team, (rank, _) in _competition_ranks(lineup_points).items()}


def bench_value(
    values: Mapping[str, float], roster: Sequence[str], current_week_starters: Collection[str]
) -> float:
    """Trade value sitting on the bench: what the team could sell without touching its lineup.

    Players without a value (K, DEF, unknown ids) count 0 rather than failing, because a
    roster full of players we don't value is normal. Depth's *lineup* value is not counted
    here; it already shows up in the power score through bye-week coverage.
    """
    starters = set(current_week_starters)
    return sum(values.get(pid, 0.0) for pid in dict.fromkeys(roster) if pid not in starters)


def group_scores(
    season: SeasonLineup,
    roster: Sequence[str],
    values: Mapping[str, float],
    replacement_ros: Mapping[str, float],
) -> dict[str, float]:
    """One team's score in every graded group (QB, RB, WR, TE, BENCH), ready for `grade_league`.

    Bench is trade value outside the lineup. A star on bye this week is missing from this
    week's lineup but is no bench asset, so "outside the lineup" means a player who starts in
    fewer than half of the remaining weeks.
    """
    regulars = [pid for pid, starts in season.starts.items() if starts * 2 >= season.weeks]
    return {
        **group_points_over_replacement(season, replacement_ros, season.weeks),
        "BENCH": bench_value(values, roster, regulars),
    }


def value_weighted_age(
    values: Mapping[str, float], ages: Mapping[str, float | None]
) -> float | None:
    """Average age of a team's valued players, weighted by trade value.

    Weighting by value means a 33-year-old kicker-level backup barely moves it while an aging
    star does. Players with no age or no positive value are skipped; None when nothing is left
    to average.
    """
    weighted = 0.0
    weight = 0.0
    for player_id, value in values.items():
        age = ages.get(player_id)
        if age is None or value <= 0:
            continue
        weighted += value * age
        weight += value
    return weighted / weight if weight > 0 else None


def league_median_starters(
    season_lineups: Mapping[int, SeasonLineup],
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
) -> dict[str, dict[int, float]]:
    """For each position and week, the median points among everyone the league started.

    This is the yardstick for "what would a typical starter here give me?". Building it from
    players who actually started (not the whole player pool) keeps it at starter quality
    instead of replacement quality. Positions nobody started in a week are left out.
    """
    collected: dict[str, dict[int, list[float]]] = {}
    for season in season_lineups.values():
        for week, lineup in season.lineups.items():
            for group in lineup.starters.values():
                for pid in group:
                    by_week = collected.setdefault(positions[pid], {})
                    by_week.setdefault(week, []).append(weekly[week][pid])
    return {
        position: {week: statistics.median(points) for week, points in by_week.items()}
        for position, by_week in collected.items()
    }


def surplus_and_needs(
    roster: Sequence[str],
    weekly: Mapping[int, Mapping[str, float]],
    positions: Mapping[str, str],
    slots: Mapping[str, int],
    values: Mapping[str, float],
    median_starters: Mapping[str, Mapping[int, float]],
    *,
    baseline: SeasonLineup | None = None,
    surplus_limit: int = SURPLUS_LIMIT,
    cost_weight: float = SURPLUS_COST_WEIGHT,
) -> TeamNeeds:
    """Where this team is thin and what it can spare.

    Need: add a pretend player to the roster who scores `median_starters[position]` each week,
    one position at a time, and measure how much the team's lineup improves per week. Positions
    with a real gain are needs, biggest first (ties by position name). A team already deeper
    than the league's typical starter gains nothing and has no need there.

    Surplus: market value minus what he earns this lineup, `value - cost_weight * cost * weeks`
    (both in rest-of-season points), keeping only positive scores. Players who start fewer than
    half the weeks come first, since selling a bench player leaves the lineup alone; within
    each group, highest score first, ties by id. The first `surplus_limit` are returned.
    """
    base = baseline or season_lineup(roster, weekly, positions, slots)
    usable = {position for slot in slots if slots[slot] > 0 for position in SLOT_ELIGIBILITY[slot]}

    need_gains: dict[str, float] = {}
    for position in VALUED_POSITIONS:
        profile = median_starters.get(position)
        if profile is None or position not in usable or base.weeks == 0:
            need_gains[position] = 0.0
            continue
        pretend = f"__median_{position}__"
        # A week the profile skips just has no row for the pretend player, like a bye.
        with_pretend = {
            week: {**row, pretend: profile[week]} if week in profile else row
            for week, row in weekly.items()
        }
        augmented = season_lineup(
            [*roster, pretend], with_pretend, {**positions, pretend: position}, slots
        )
        need_gains[position] = (augmented.total - base.total) / base.weeks
    needs = tuple(
        sorted(
            (pos for pos, gain in need_gains.items() if gain > _NEED_EPSILON),
            key=lambda pos: (-need_gains[pos], pos),
        )
    )

    scored: list[tuple[bool, float, str]] = []
    for player_id in dict.fromkeys(roster):
        value = values.get(player_id)
        if value is None or value <= 0:
            continue
        cost = lineup_cost(roster, player_id, weekly, positions, slots, baseline=base)
        score = value - cost_weight * cost * base.weeks
        if score <= 0:
            continue
        regular_starter = base.starts.get(player_id, 0) * 2 >= base.weeks
        scored.append((regular_starter, score, player_id))
    scored.sort(key=lambda row: (row[0], -row[1], row[2]))
    surplus = tuple(player_id for _, _, player_id in scored[:surplus_limit])
    return TeamNeeds(needs=needs, need_gains=need_gains, surplus=surplus)
