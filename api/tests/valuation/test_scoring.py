"""League kind and scoring notices, from the settings shapes Sleeper actually returns."""

import pytest

from app.valuation.scoring import league_kind, scoring_notices

STANDARD_SCORING = {"pass_td": 4.0, "rec": 1.0, "pass_yd": 0.04, "bonus_rec_te": 0.0}
STANDARD_SLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "BN", "BN"]


@pytest.mark.parametrize(
    ("settings_type", "expected"),
    [(0, "redraft"), (1, "keeper"), (2, "dynasty"), (3, "unknown"), (None, "unknown")],
)
def test_league_kind_maps_sleepers_type_codes(settings_type: int | None, expected: str) -> None:
    assert league_kind(settings_type) == expected


def test_a_standard_league_has_no_notices() -> None:
    assert scoring_notices(STANDARD_SCORING, STANDARD_SLOTS) == []


def test_te_premium_gets_its_own_notice_and_not_a_second_custom_scoring_one() -> None:
    notices = scoring_notices({**STANDARD_SCORING, "bonus_rec_te": 0.5}, STANDARD_SLOTS)

    assert notices == ["TE_PREMIUM"]


def test_te_premium_plus_another_bonus_gets_both_notices() -> None:
    scoring = {**STANDARD_SCORING, "bonus_rec_te": 0.5, "bonus_rec_yd_100": 2.0}

    assert scoring_notices(scoring, STANDARD_SLOTS) == ["TE_PREMIUM", "CUSTOM_SCORING"]


@pytest.mark.parametrize("pass_td", [6.0, 5.0, 1.0])
def test_a_non_four_point_passing_touchdown_is_custom_scoring(pass_td: float) -> None:
    assert scoring_notices({**STANDARD_SCORING, "pass_td": pass_td}, STANDARD_SLOTS) == [
        "CUSTOM_SCORING"
    ]


def test_a_missing_passing_touchdown_setting_means_the_default_of_four() -> None:
    assert scoring_notices({"rec": 0.5}, STANDARD_SLOTS) == []


def test_any_positive_bonus_setting_is_custom_scoring() -> None:
    assert scoring_notices({"bonus_rec_yd_100": 2.0}, STANDARD_SLOTS) == ["CUSTOM_SCORING"]


def test_a_zero_bonus_setting_is_not_custom_scoring() -> None:
    assert scoring_notices({"bonus_rec_yd_100": 0.0, "bonus_rec_te": 0}, STANDARD_SLOTS) == []


@pytest.mark.parametrize("slot", ["K", "DEF"])
def test_kicker_and_defense_slots_are_not_valued(slot: str) -> None:
    assert scoring_notices(STANDARD_SCORING, [*STANDARD_SLOTS, slot]) == ["K_DEF_NOT_VALUED"]


@pytest.mark.parametrize("slot", ["DL", "LB", "DB", "IDP_FLEX"])
def test_idp_slots_are_not_valued(slot: str) -> None:
    assert scoring_notices(STANDARD_SCORING, [*STANDARD_SLOTS, slot]) == ["IDP_NOT_VALUED"]


@pytest.mark.parametrize(("best_ball", "expected"), [(1, True), (True, True), (0, False)])
def test_best_ball_flag_adds_a_notice(best_ball: int | bool, expected: bool) -> None:
    notices = scoring_notices(STANDARD_SCORING, STANDARD_SLOTS, best_ball)

    assert ("BEST_BALL" in notices) is expected


def test_best_ball_defaults_to_off_and_none_means_off() -> None:
    assert "BEST_BALL" not in scoring_notices(STANDARD_SCORING, STANDARD_SLOTS)
    assert "BEST_BALL" not in scoring_notices(STANDARD_SCORING, STANDARD_SLOTS, None)


def test_every_notice_at_once_comes_out_in_a_fixed_order() -> None:
    notices = scoring_notices(
        {"pass_td": 6.0, "bonus_rec_te": 1.0}, [*STANDARD_SLOTS, "K", "DEF", "LB"], best_ball=1
    )

    assert notices == [
        "TE_PREMIUM",
        "CUSTOM_SCORING",
        "K_DEF_NOT_VALUED",
        "IDP_NOT_VALUED",
        "BEST_BALL",
    ]
