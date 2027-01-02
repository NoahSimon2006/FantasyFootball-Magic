from collections.abc import Sequence
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.deps import DbSession
from app.errors import error_responses
from app.schemas.players import PlayerRef, PlayerSearchResponse
from app.schemas.trades import PlayerId
from app.services.players import search_players

router = APIRouter(tags=["players"], responses=error_responses(422))


@router.get("/players", response_model=PlayerSearchResponse)
def find_players(
    db: DbSession,
    q: Annotated[str, Query(min_length=2, max_length=50, description="Part of a player's name")],
    position: Literal["QB", "RB", "WR", "TE"] | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    prefer: Annotated[
        Sequence[PlayerId],
        Query(max_length=60, description="Players to list first when they match, e.g. a roster"),
    ] = (),
) -> PlayerSearchResponse:
    """Find players by name, for pickers such as the trade calculator."""
    return PlayerSearchResponse(
        players=[
            PlayerRef(
                player_id=player.player_id,
                name=player.full_name,
                position=player.position or "",
                team=player.team,
            )
            for player in search_players(db, q, position=position, limit=limit, prefer=prefer)
        ]
    )
