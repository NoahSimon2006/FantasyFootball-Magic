"""Which fantasy week it is, worked out from game dates."""

from collections.abc import Collection, Mapping
from datetime import date

# Most fantasy leagues finish their championship in NFL week 17; week 18 is usually unused.
LAST_FANTASY_WEEK = 17


def current_week(weeks: Collection[int], last_games: Mapping[int, date], today: date) -> int:
    """The first of the projected `weeks` that isn't over on `today`.

    `last_games` maps a week to the date of its last known game. A week stays current through
    that day, so Monday night still counts. Before the season that gives week 1; once every
    week is over, it stays on the last fantasy week. With no dates it is the earliest week.
    """
    playable = sorted(week for week in weeks if week <= LAST_FANTASY_WEEK) or sorted(weeks)
    finished = max((week for week, last in last_games.items() if last < today), default=0)
    return next((week for week in playable if week > finished), playable[-1])
