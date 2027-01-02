from collections.abc import Iterator
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db.models import Player
from app.deps import get_db
from app.main import app
from tests.seed import add_players, add_snapshot


@pytest.fixture
def client(db_session: Session) -> Iterator[TestClient]:
    app.dependency_overrides[get_db] = lambda: db_session
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def seeded(db_session: Session) -> Session:
    add_players(
        db_session,
        {
            "jefferson": "WR",  # "Player jefferson": matches at the start of a word
            "q_jeff": "QB",
            "rb_jeff": "RB",
            "kicker": "K",
            "te_one": "TE",
        },
    )
    # Names with a controlled shape, a free agent, and a retired player (no team).
    db_session.add_all(
        [
            Player(
                player_id="a1",
                full_name="Jeff Starts",
                position="WR",
                team="MIN",
                updated_at=datetime(2026, 10, 15, tzinfo=UTC),
            ),
            Player(
                player_id="a2",
                full_name="Zeke Jeffries",
                position="RB",
                team="DAL",
                updated_at=datetime(2026, 10, 15, tzinfo=UTC),
            ),
            Player(
                player_id="a3",
                full_name="Retired Jeff",
                position="WR",
                team=None,
                updated_at=datetime(2026, 10, 15, tzinfo=UTC),
            ),
            Player(
                player_id="a4",
                full_name="Pat 50%_Off",
                position="TE",
                team="NE",
                updated_at=datetime(2026, 10, 15, tzinfo=UTC),
            ),
        ]
    )
    db_session.flush()
    return db_session


def names(client: TestClient, **params: str | int | list[str]) -> list[str]:
    response = client.get("/api/v1/players", params=params)
    assert response.status_code == 200, response.text
    return [player["name"] for player in response.json()["players"]]


def test_search_is_case_insensitive_and_ranks_prefix_matches_first(
    client: TestClient, seeded: Session
) -> None:
    result = names(client, q="JEFF")

    assert result[0] == "Jeff Starts"  # starts with the query
    assert "Zeke Jeffries" in result  # the last name starts with it
    assert result.index("Jeff Starts") < result.index("Zeke Jeffries")


def test_players_without_a_team_and_kickers_are_not_searchable(
    client: TestClient, seeded: Session
) -> None:
    result = names(client, q="jeff")

    assert "Retired Jeff" not in result  # no NFL team
    assert not any("kicker" in name for name in result)


def test_position_filter_and_limit(client: TestClient, seeded: Session) -> None:
    # "Jeffries" starts a word; in "rb_jeff" the match is mid-word, so it ranks second.
    assert names(client, q="jeff", position="RB") == ["Zeke Jeffries", "Player rb_jeff"]
    assert len(names(client, q="jeff", limit=1)) == 1


def test_like_wildcards_in_the_query_never_match_everything(
    client: TestClient, seeded: Session
) -> None:
    assert names(client, q="50%_") == ["Pat 50%_Off"]
    assert names(client, q="%%") == []
    assert names(client, q="j%f") == []  # as a wildcard, this would match every "jeff"


def add_named(session: Session, *full_names: str) -> None:
    for number, full_name in enumerate(full_names):
        session.add(
            Player(
                player_id=f"n{number}",
                full_name=full_name,
                position="WR",
                team="DEN",
                updated_at=datetime(2026, 10, 15, tzinfo=UTC),
            )
        )
    session.flush()


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("Jamarr Chase", "Ja'Marr Chase"),
        ("Ja\u2019Marr", "Ja'Marr Chase"),  # curly apostrophe, as phones type it
        ("Amon Ra", "Amon-Ra St. Brown"),
        ("St Brown", "Amon-Ra St. Brown"),
        ("AJ Brown", "A.J. Brown"),
        ("Pena", "Trebor Pe\u00f1a"),
        ("Pe\u00f1a", "Trebor Pe\u00f1a"),
        ("Pen\u0303a", "Trebor Pe\u00f1a"),  # n + combining tilde
    ],
)
def test_punctuation_spacing_and_accents_do_not_matter(
    client: TestClient, db_session: Session, query: str, expected: str
) -> None:
    add_named(
        db_session, "Ja'Marr Chase", "Amon-Ra St. Brown", "A.J. Brown", "Trebor Pe\u00f1a", "Al Oak"
    )

    assert names(client, q=query) == [expected]


def test_ranking_is_name_start_then_word_start_then_mid_word(
    client: TestClient, db_session: Session
) -> None:
    add_named(db_session, "Al Mcallen", "Bo Smith-Allen", "Cy Allen", "Zed Oak", "Allen Zed")

    assert names(client, q="allen") == ["Allen Zed", "Bo Smith-Allen", "Cy Allen", "Al Mcallen"]


def test_equal_names_are_ordered_by_player_id(client: TestClient, db_session: Session) -> None:
    add_named(db_session, "Same Name", "Same Name", "Same Name")

    response = client.get("/api/v1/players", params={"q": "same"})

    assert [p["player_id"] for p in response.json()["players"]] == ["n0", "n1", "n2"]


@pytest.mark.parametrize("query", ["  ", "a ", "a.", "--", "\u00f1'", "\x00\x00"])
def test_fewer_than_two_searchable_characters_finds_nobody(
    client: TestClient, db_session: Session, query: str
) -> None:
    add_named(db_session, "Ana A. Pe\u00f1a")

    assert names(client, q=query) == []


def test_a_nul_character_in_the_query_is_ignored(client: TestClient, db_session: Session) -> None:
    add_named(db_session, "Abe Oak", "Zed Oak")

    assert names(client, q="ab\x00") == ["Abe Oak"]


def test_response_has_the_display_fields(client: TestClient, seeded: Session) -> None:
    player = client.get("/api/v1/players", params={"q": "Jeff Starts"}).json()["players"][0]

    assert player == {"player_id": "a1", "name": "Jeff Starts", "position": "WR", "team": "MIN"}


@pytest.mark.parametrize("params", [{}, {"q": "j"}, {"q": "x" * 51}, {"q": "ab", "limit": 0}])
def test_bad_parameters_get_the_standard_422(
    client: TestClient, params: dict[str, str | int]
) -> None:
    response = client.get("/api/v1/players", params=params)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_more_valuable_players_come_first(client: TestClient, db_session: Session) -> None:
    # Ids follow this order: n0, n1, ...
    add_named(db_session, "Al Willard", "Willard Backup", "Zed Willard", "Mo Swillard")
    add_snapshot(db_session, date(2026, 10, 15), {"n0": 1, "n1": 2, "n2": 20, "n3": 30}, (7, 8))

    # A first-name match is no better than a last-name one; a mid-word match still goes last.
    assert names(client, q="willard") == [
        "Zed Willard",
        "Willard Backup",
        "Al Willard",
        "Mo Swillard",
    ]


def test_preferred_players_come_first_even_past_the_limit(
    client: TestClient, db_session: Session
) -> None:
    add_named(db_session, "Al Willard", "Bo Willard", "Cy Willard", "Di Oak")
    add_snapshot(db_session, date(2026, 10, 15), {"n0": 30, "n1": 20, "n2": 1}, (7, 8))

    assert names(client, q="willard", limit=2, prefer=["n2", "n3"]) == ["Cy Willard", "Al Willard"]


def test_a_malformed_preferred_id_is_refused(client: TestClient) -> None:
    response = client.get("/api/v1/players", params={"q": "ab", "prefer": "x" * 100})

    assert response.status_code == 422
