"""The repo is public, so Sleeper fixtures must hold only made-up people.

Every identifying field in a saved Sleeper response has to match an anonymized pattern. A
fixture copied straight from the live API (a real username, league name, or user id) fails
here before it can be committed. Player files hold public NFL figures and are skipped.
"""

import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

FIXTURES = Path(__file__).parents[1] / "fixtures" / "sleeper"
PLAYER_FILES = {"players_subset.json", "projections_week.json"}

# field name -> pattern its string value must match (None/empty values are always fine)
ALLOWED: dict[str, re.Pattern[str]] = {
    "display_name": re.compile(r"Test User \d+"),
    "username": re.compile(r"test_user\w*"),
    "team_name": re.compile(r"Test Team \d+"),
    "user_id": re.compile(r"1000000000\d+"),
    "owner_id": re.compile(r"1000000000\d+"),
    "league_id": re.compile(r"9000000000\d+"),
    "previous_league_id": re.compile(r"9000000000\d+|0"),
}
LEAGUE_NAME = re.compile(r"Test League.*")
MUST_BE_EMPTY = {"real_name", "email", "phone", "avatar", "token"}


def _walk(node: Any, path: str = "") -> Iterator[tuple[str, str, Any]]:
    """Yield (field name, json path, value) for every key in a nested JSON document."""
    if isinstance(node, dict):
        for key, value in node.items():
            yield key, f"{path}.{key}", value
            yield from _walk(value, f"{path}.{key}")
    elif isinstance(node, list):
        for index, item in enumerate(node):
            yield from _walk(item, f"{path}[{index}]")


def _leagues(node: Any) -> Iterator[dict[str, Any]]:
    """Objects that carry both `league_id` and `name`: Sleeper league records."""
    if isinstance(node, dict):
        if "league_id" in node and "name" in node:
            yield node
        for child in node.values():
            yield from _leagues(child)
    elif isinstance(node, list):
        for child in node:
            yield from _leagues(child)


def leaks(document: Any) -> list[str]:
    """Every place in a Sleeper JSON document that isn't an anonymized value."""
    problems: list[str] = []
    for field, path, value in _walk(document):
        if field in MUST_BE_EMPTY and value:
            problems.append(f"{path} must be empty, found {value!r}")
        elif field in ALLOWED and isinstance(value, str) and value:
            if not ALLOWED[field].fullmatch(value):
                problems.append(f"{path} = {value!r} is not an anonymized {field}")
        elif field == "co_owners" and isinstance(value, list):
            problems += [
                f"{path} has a non-test id {item!r}"
                for item in value
                if not ALLOWED["user_id"].fullmatch(str(item))
            ]
    for league in _leagues(document):
        name = league["name"]
        if isinstance(name, str) and not LEAGUE_NAME.fullmatch(name):
            problems.append(f"league name {name!r} is not anonymized")
    return problems


def _fixture_files() -> list[Path]:
    return sorted(p for p in FIXTURES.glob("*.json") if p.name not in PLAYER_FILES)


@pytest.mark.parametrize("fixture", _fixture_files(), ids=lambda p: p.name)
def test_fixture_contains_only_anonymized_people(fixture: Path) -> None:
    problems = leaks(json.loads(fixture.read_text(encoding="utf-8")))

    assert not problems, f"{fixture.name} leaks non-anonymized data:\n" + "\n".join(problems)


def test_there_are_fixtures_to_check() -> None:
    # Guards the guard: a wrong path would make the parametrized test above vanish silently.
    assert len(_fixture_files()) >= 5


def test_the_check_catches_data_copied_from_the_live_api() -> None:
    live_looking = [
        {
            "league_id": "1234567890123456789",
            "name": "The Gridiron Gang",
            "owner_id": "5550001112223334445",
            "display_name": "RealPersonName",
            "co_owners": ["5550001112223334446"],
            "real_name": "Real Person",
        }
    ]

    found = " ".join(leaks(live_looking))

    for expected in (
        "league_id",
        "Gridiron",
        "owner_id",
        "RealPersonName",
        "co_owners",
        "real_name",
    ):
        assert expected in found
