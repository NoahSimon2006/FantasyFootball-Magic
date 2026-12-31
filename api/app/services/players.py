import re
import unicodedata
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Player
from app.valuation.formats import VALUED_POSITIONS

MIN_QUERY_LENGTH = 2


def normalize_name(text: str) -> str:
    """Lowercase, accents folded, and only ASCII letters and digits kept.

    Applied to both the query and the stored name, so nobody has to know that Sleeper
    writes "Ja'Marr", "Amon-Ra" or "A.J.".
    """
    # NFKD splits an accented letter into the plain letter plus a mark; the filter drops the mark.
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", text).lower())


def match_rank(full_name: str, needle: str) -> int | None:
    """How well a normalized query matches a name; lower is better, None is no match.

    0: the name starts with it. 1: a later word does ("Jefferson", "St. Brown"). 2: mid-word.
    """
    if needle not in normalize_name(full_name):
        return None
    # Hyphens separate words too, so "Njigba" is a word start in "Smith-Njigba".
    words = [normalize_name(word) for word in re.split(r"[\s-]+", full_name)]
    for start in range(len(words)):
        if "".join(words[start:]).startswith(needle):
            return min(start, 1)
    return 2


def search_players(
    session: Session,
    query: str,
    *,
    position: Literal["QB", "RB", "WR", "TE"] | None = None,
    limit: int = 20,
) -> list[Player]:
    """Players whose name contains `query`, best matches first (see `match_rank`).

    Case, accents, spaces and punctuation are ignored on both sides. A query with fewer than
    two letters or digits finds nobody, rather than nearly everybody.

    Only QB/RB/WR/TE on an NFL team are searchable: those are the players the value model
    covers, and the dump from Sleeper also holds retired players with no team.
    """
    needle = normalize_name(query)
    if len(needle) < MIN_QUERY_LENGTH:
        return []
    # Matching in Python keeps one definition of "normalized" for names and queries. Only ids
    # and names are read for all ~900 searchable players; full rows are loaded for the winners.
    candidates = session.execute(
        select(Player.player_id, Player.full_name)
        .where(
            Player.position.in_([position] if position else VALUED_POSITIONS),
            Player.team.is_not(None),
        )
        .order_by(Player.full_name, Player.player_id)
    )
    ranked = [
        (rank, player_id)
        for player_id, full_name in candidates
        if (rank := match_rank(full_name, needle)) is not None
    ]
    ranked.sort(key=lambda match: match[0])  # stable: ties keep the name, then id order
    best_ids = [player_id for _, player_id in ranked[:limit]]
    players = {
        player.player_id: player
        for player in session.scalars(select(Player).where(Player.player_id.in_(best_ids)))
    }
    return [players[player_id] for player_id in best_ids]
