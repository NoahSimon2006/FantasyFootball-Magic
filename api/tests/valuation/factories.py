"""Tiny leagues for the lineup-aware trade tests, small enough to work out on paper.

Player ids start with their position ("RB3", "WR2"), and each player scores a flat number of
points every week except his bye weeks, so a lineup's points per week can be read straight off
the roster. Market values default to 2 value points per weekly point.
"""

from collections.abc import Collection, Mapping
from dataclasses import dataclass

VALUE_PER_POINT = 2.0


@dataclass(frozen=True)
class TinyLeague:
    rosters: dict[int, list[str]]
    weekly: dict[int, dict[str, float]]
    positions: dict[str, str]
    values: dict[str, float]
    slots: dict[str, int]


def make_league(
    rosters: Mapping[int, Mapping[str, float]],
    slots: Mapping[str, int],
    *,
    free_agents: Mapping[str, float] | None = None,
    weeks: int = 2,
    byes: Mapping[str, Collection[int]] | None = None,
    values: Mapping[str, float] | None = None,
    positions: Mapping[str, str] | None = None,
) -> TinyLeague:
    """`rosters` maps roster id -> player id -> weekly points; `free_agents` are players on no
    roster. `byes` lists the weeks (1 to `weeks`) a player has no projection, `values` and
    `positions` override the defaults for the players they name."""
    points = {pid: pts for roster in rosters.values() for pid, pts in roster.items()}
    points.update(free_agents or {})
    off = byes or {}
    return TinyLeague(
        rosters={rid: list(roster) for rid, roster in rosters.items()},
        weekly={
            week: {pid: pts for pid, pts in points.items() if week not in off.get(pid, ())}
            for week in range(1, weeks + 1)
        },
        positions={pid: pid[:2] for pid in points} | dict(positions or {}),
        values={pid: pts * VALUE_PER_POINT for pid, pts in points.items()} | dict(values or {}),
        slots=dict(slots),
    )
