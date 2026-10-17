"""user_leagues: Sleeper's league list turned into summaries, with kind and support mapped."""

import pytest

from app.schemas.leagues import LeagueSummaryOut
from app.services.leagues import SleeperUserNotFoundError, kind_of, user_leagues
from tests.api.fake_sleeper_league import (
    TEST_USER_ID,
    TEST_USERNAME,
    make_reader,
    user_leagues_path,
    user_path,
    user_with_leagues,
)


def mixed_leagues() -> list[LeagueSummaryOut]:
    reader, _ = make_reader(user_with_leagues())
    return user_leagues(reader, TEST_USERNAME, None).leagues


def named(leagues: list[LeagueSummaryOut], name: str) -> LeagueSummaryOut:
    return next(item for item in leagues if item.name == f"Test League {name}")


@pytest.mark.parametrize(
    ("settings_type", "kind"),
    [
        (0, "redraft"),
        (1, "keeper"),
        (2, "dynasty"),
        (3, "unknown"),
        (99, "unknown"),
        (None, "unknown"),
    ],
)
def test_settings_type_maps_to_a_league_kind(settings_type: int | None, kind: str) -> None:
    assert kind_of(settings_type) == kind


@pytest.mark.parametrize(
    ("name", "kind", "supported"),
    [
        ("Zeta Redraft", "redraft", True),
        ("Keeper Cup", "keeper", True),
        ("Dynasty Dynasty", "dynasty", False),
        ("Mystery Type", "unknown", False),
        ("Best Ball Bash", "redraft", True),
        ("IDP Madness", "redraft", True),
    ],
)
def test_only_redraft_and_keeper_leagues_are_supported(
    name: str, kind: str, supported: bool
) -> None:
    found = named(mixed_leagues(), name)

    assert (found.kind, found.supported) == (kind, supported)


def test_a_dynasty_league_says_why_it_is_refused() -> None:
    dynasty = named(mixed_leagues(), "Dynasty Dynasty")

    assert dynasty.unsupported_reason == (
        "Dynasty leagues aren't supported: values are rest-of-season only."
    )


def test_every_refused_league_has_a_reason_and_no_supported_league_does() -> None:
    leagues = mixed_leagues()

    assert all(bool(item.unsupported_reason) != item.supported for item in leagues)


def test_supported_leagues_come_first_then_by_name() -> None:
    names = [item.name.removeprefix("Test League ") for item in mixed_leagues()]

    assert names == [
        "Alpha Superflex",
        "Best Ball Bash",
        "IDP Madness",
        "Keeper Cup",
        "Zeta Redraft",
        "Dynasty Dynasty",
        "Mystery Type",
    ]


def test_a_superflex_league_reports_its_teams_scoring_and_superflex() -> None:
    fmt = named(mixed_leagues(), "Alpha Superflex").league_format

    assert (fmt.teams, fmt.ppr, fmt.superflex) == (10, 0.5, True)


def test_a_standard_league_is_not_superflex() -> None:
    assert named(mixed_leagues(), "Zeta Redraft").league_format.superflex is False


def test_an_idp_league_is_described_by_its_offensive_slots_only() -> None:
    fmt = named(mixed_leagues(), "IDP Madness").league_format

    assert (fmt.teams, fmt.ppr, fmt.superflex) == (10, 0.0, False)


def test_the_season_defaults_to_the_nfl_states_season() -> None:
    reader, _ = make_reader(user_with_leagues())

    assert user_leagues(reader, TEST_USERNAME, None).season == 2026  # nfl_state.json


def test_an_explicit_season_skips_the_nfl_state_call() -> None:
    fake = user_with_leagues(season=2025)
    reader, _ = make_reader(fake)

    response = user_leagues(reader, TEST_USERNAME, 2025)

    assert response.season == 2025
    assert "/v1/state/nfl" not in fake.requested


def test_the_response_carries_the_users_id() -> None:
    reader, _ = make_reader(user_with_leagues())

    assert user_leagues(reader, TEST_USERNAME, None).user_id == TEST_USER_ID


def test_an_unknown_user_raises() -> None:
    fake = user_with_leagues()
    fake.routes[user_path("nobody")] = None
    reader, _ = make_reader(fake)

    with pytest.raises(SleeperUserNotFoundError):
        user_leagues(reader, "nobody", None)


def test_a_user_with_no_leagues_gets_an_empty_list() -> None:
    reader, _ = make_reader(user_with_leagues([]))

    assert user_leagues(reader, TEST_USERNAME, None).leagues == []


def test_a_null_league_list_counts_as_no_leagues() -> None:
    fake = user_with_leagues()
    fake.routes[user_leagues_path(TEST_USER_ID, 2026)] = None
    reader, _ = make_reader(fake)

    assert user_leagues(reader, TEST_USERNAME, None).leagues == []
