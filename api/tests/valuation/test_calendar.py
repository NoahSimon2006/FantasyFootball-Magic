"""The current week comes from game dates, in any part of any season."""

from datetime import date, timedelta

import pytest

from app.valuation.calendar import current_week

OPENING_MONDAY = date(2027, 9, 13)
SEASON = {week: OPENING_MONDAY + timedelta(weeks=week - 1) for week in range(1, 19)}


@pytest.mark.parametrize(
    ("today", "expected"),
    [
        (date(2027, 8, 1), 1),  # preseason
        (date(2027, 9, 9), 1),  # opening Thursday
        (date(2027, 9, 13), 1),  # Monday night still belongs to week 1
        (date(2027, 9, 14), 2),  # the day after
        (date(2027, 9, 17), 2),  # the morning after week 2's Thursday game
        (date(2027, 12, 31), 17),
        (date(2028, 3, 1), 17),  # the season is over: stay on the last fantasy week
    ],
)
def test_current_week_follows_the_schedule(today: date, expected: int) -> None:
    assert current_week(SEASON.keys(), SEASON, today) == expected


def test_without_dates_it_is_the_first_projected_week() -> None:
    assert current_week([8, 6, 7], {}, date(2027, 12, 1)) == 6


def test_a_week_missing_its_date_is_over_once_a_later_week_is() -> None:
    dates = {1: SEASON[1], 3: SEASON[3]}

    assert current_week([1, 2, 3, 4], dates, SEASON[3] + timedelta(days=1)) == 4
