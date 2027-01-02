"""Mix what a player has actually scored into what he is projected to score.

Projections alone ignore evidence we can see; results alone are noisy, because a few games
say little. So every remaining week's projection is averaged with the player's real points per
game, weighted by how many games stand behind each. In week 1 there are no games yet and last
season fills in; as games are played, this season takes over. Nothing here knows the date.
"""

from dataclasses import dataclass

from app.valuation.projection_values import WeeklyProjection

# How many games of real results one projection is worth. Chosen on the 2025 and 2026 seasons:
# at 20, rest-of-season error was no worse than projections alone in every test and lower for
# players projected under 5 points. At 10 or less, without last season, it was worse.
PROJECTION_GAMES = 20.0
# Last season counts as at most this many games: enough to steady week 1, soon outweighed.
MAX_LAST_SEASON_GAMES = 4.0


@dataclass(frozen=True)
class SeasonPoints:
    """A player's actual fantasy points over the games he played in one season."""

    season: int
    games: int
    pts_ppr: float
    pts_half_ppr: float
    pts_std: float

    def per_game(self, ppr: float) -> float:
        """Points per game played, at any points-per-reception setting."""
        return (self.pts_std + ppr * (self.pts_ppr - self.pts_std)) / self.games


def blend(
    projection: WeeklyProjection, this_season: SeasonPoints | None, last_season: SeasonPoints | None
) -> WeeklyProjection:
    """One week's projection pulled toward the player's real points per game.

    A player with no games in either season (a rookie in week 1) keeps his projection exactly.
    Only projected weeks are ever passed in, so a bye or a season-ending injury still adds 0.
    """
    evidence = [
        (season, weight)
        for season, weight in (
            (this_season, float(this_season.games) if this_season else 0.0),
            (last_season, min(last_season.games, MAX_LAST_SEASON_GAMES) if last_season else 0.0),
        )
        if season is not None and weight > 0
    ]
    if not evidence:
        return projection
    total = PROJECTION_GAMES + sum(weight for _, weight in evidence)

    def mixed(projected: float, actual: list[float]) -> float:
        real = sum(
            points / season.games * weight
            for points, (season, weight) in zip(actual, evidence, strict=True)
        )
        return (PROJECTION_GAMES * projected + real) / total

    return WeeklyProjection(
        player_id=projection.player_id,
        week=projection.week,
        pts_ppr=mixed(projection.pts_ppr, [s.pts_ppr for s, _ in evidence]),
        pts_half_ppr=mixed(projection.pts_half_ppr, [s.pts_half_ppr for s, _ in evidence]),
        pts_std=mixed(projection.pts_std, [s.pts_std for s, _ in evidence]),
    )
