"""What was known about every player before each week, and what he did from that week on.

One row per player and week. Every feature comes from games before that week, last season, or
the previous week's injury report, so a row never contains its own answer. The `after_*`
columns are that answer, and only training and scoring read them.
"""

import io
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from app.nflverse.client import NflverseClient
from app.valuation.formats import VALUED_POSITIONS
from app.valuation.outcome import OUTCOME_FIRST_WEEK, OUTCOME_LAST_WEEK

POSITIONS = list(VALUED_POSITIONS)
TEAM_CODES = {"LA": "LAR", "OAK": "LV", "SD": "LAC", "STL": "LAR"}  # nflverse -> Sleeper
GAME_STATUS = {"Out": 3, "Doubtful": 2, "Questionable": 1}
UNDRAFTED = 300  # later than any real pick
RECENT_GAMES = 4
RECENCY_DECAY = 0.75  # each older game counts this much of the next one
WEEKS = 19  # array size: index 1 is week 1

# Our short name -> nflverse's column. `chances` and `yard_points` are built from several.
STATS = ["points", "rec", "chances", "yard_points", "air", "target_share"]
STATS += ["carries", "targets", "attempts"]
DECAYED = ["points", "rec", "chances"]


@dataclass(frozen=True)
class SeasonFiles:
    """One season's nflverse files, cleaned to what the features need."""

    season: int
    games: pd.DataFrame  # one row per team and week: season, week, team, kickoff (UTC)
    stats: pd.DataFrame  # one row per player and game played
    roster: pd.DataFrame  # indexed by gsis id
    injuries: dict[tuple[str, int], int]  # (gsis id, week) -> 1 (listed) to 4 (out)

    def sleeper_ids(self) -> dict[str, str]:
        """Sleeper id -> gsis id."""
        known = self.roster.sleeper_id.dropna()
        return {str(int(float(value))): str(gsis) for gsis, value in known.items()}


def load_season(client: NflverseClient, season: int) -> SeasonFiles:
    def read(path: str) -> pd.DataFrame:
        return pd.read_csv(io.StringIO(client.get_csv_text(path)), low_memory=False)

    return SeasonFiles(
        season=season,
        games=_games(read("schedules/games.csv"), season),
        stats=_stats(read(f"stats_player/stats_player_week_{season}.csv")),
        roster=_roster(read(f"rosters/roster_{season}.csv")),
        injuries=_injuries(read(f"injuries/injuries_{season}.csv")),
    )


def _games(raw: pd.DataFrame, season: int) -> pd.DataFrame:
    games = raw[(raw.game_type == "REG") & (raw.season == season)]
    local = pd.to_datetime(games.gameday + " " + games.gametime.fillna("13:00"))
    kickoff = local.dt.tz_localize("America/New_York").dt.tz_convert("UTC")
    sides = [
        pd.DataFrame({"week": games.week, "team": games[side], "kickoff": kickoff})
        for side in ("home_team", "away_team")
    ]
    both = pd.concat(sides)
    both["team"] = both.team.replace(TEAM_CODES)
    return both


def _stats(raw: pd.DataFrame) -> pd.DataFrame:
    kept = raw[(raw.season_type == "REG") & raw.position.isin(POSITIONS)]
    number = kept.select_dtypes("number").fillna(0)
    return pd.DataFrame(
        {
            "player": kept.player_id,
            "week": kept.week,
            "position": kept.position,
            "team": kept.team.replace(TEAM_CODES),
            "points": number.fantasy_points,
            "rec": number.receptions,
            # A target is worth more than a carry, and a carry more than a pass attempt.
            "chances": number.attempts * 0.25 + number.carries * 0.6 + number.targets * 1.5,
            "yard_points": number.rushing_yards * 0.1
            + number.receiving_yards * 0.1
            + number.passing_yards * 0.04,
            "air": number.receiving_air_yards,
            "target_share": number.target_share,
            "carries": number.carries,
            "targets": number.targets,
            "attempts": number.attempts,
        }
    ).drop_duplicates(["player", "week"])


def _roster(raw: pd.DataFrame) -> pd.DataFrame:
    kept = raw[raw.gsis_id.notna() & raw.position.isin(POSITIONS)].copy()
    kept["team"] = kept.team.replace(TEAM_CODES)
    return kept.drop_duplicates("gsis_id").set_index("gsis_id")


def _injuries(raw: pd.DataFrame) -> dict[tuple[str, int], int]:
    if "game_type" in raw:  # older files call the column this
        raw = raw[raw.game_type == "REG"]
    elif "season_type" in raw:
        raw = raw[raw.season_type == "REG"]
    reason = raw.report_primary_injury.fillna(raw.practice_primary_injury)
    hurt = raw[reason.notna() & ~reason.fillna("").str.startswith("Not injury")]
    severity = hurt.report_status.map(GAME_STATUS).fillna(0).astype(int) + 1
    return {
        (str(player), int(week)): int(level)
        for player, week, level in zip(hurt.gsis_id, hurt.week, severity, strict=True)
    }


def season_table(current: SeasonFiles, previous: SeasonFiles) -> pd.DataFrame:
    """The feature table for one season. Weeks nobody has reached yet are left out."""
    stats, roster = current.stats, current.roster
    last_season = previous.stats.groupby("player").agg(
        last_points=("points", "mean"),
        last_rec=("rec", "mean"),
        last_chances=("chances", "mean"),
        last_games=("week", "size"),
    )
    players = sorted(set(stats.player) | (set(last_season.index) & set(roster.index)))
    index = {player: i for i, player in enumerate(players)}
    row, week = stats.player.map(index).to_numpy(), stats.week.to_numpy()
    by_week = {name: np.zeros((len(players), WEEKS)) for name in STATS}
    for name in STATS:
        by_week[name][row, week] = stats[name]
    played = np.zeros((len(players), WEEKS), dtype=bool)
    played[row, week] = True
    team_in = np.full((len(players), WEEKS), "", dtype=object)
    team_in[row, week] = stats.team
    team_weeks = {team: set(games.week) for team, games in current.games.groupby("team")}
    position_of = stats.groupby("player").position.first()

    rows: list[dict[str, Any]] = []
    last_week = min(OUTCOME_LAST_WEEK, int(stats.week.max()) + 1)
    for start in range(OUTCOME_FIRST_WEEK, last_week + 1):
        for player, i in index.items():
            before = np.where(played[i, 1:start])[0] + 1
            listed = roster.loc[player] if player in roster.index else {}
            # The team he last played for; before his first game, the one on the roster file.
            team = team_in[i, before[-1]] if len(before) else listed.get("team")
            if team not in team_weeks:
                continue
            schedule = team_weeks[team]
            ahead = [w for w in range(start, OUTCOME_LAST_WEEK + 1) if w in schedule]
            behind = [w for w in range(1, start) if w in schedule]
            # A traded player can play in a week his old team had off, so count by his games.
            after = [w for w in range(start, OUTCOME_LAST_WEEK + 1) if played[i, w]]
            position = position_of.get(player) or listed.get("position")
            draft_pick = listed.get("draft_number", np.nan)
            features: dict[str, Any] = {
                "player": player,
                "season": current.season,
                "week": start,
                "position": position,
                "team": team,
                "games": len(before),
                "missed_in_a_row": _missed_in_a_row(behind, played[i]),
                "games_left": len(ahead),
                "injury": current.injuries.get((player, start - 1), 0),
                "played_share": len(before) / max(1, len(behind)),
                "experience": listed.get("years_exp", np.nan),
                "draft_pick": draft_pick if pd.notna(draft_pick) else UNDRAFTED,
            }
            features |= _form(before, {name: by_week[name][i] for name in STATS})
            features |= (
                last_season.loc[player].to_dict()
                if player in last_season.index
                else {"last_points": np.nan, "last_rec": np.nan, "last_chances": np.nan}
                | {"last_games": 0}
            )
            features |= {
                "after_games": len(after),
                "after_points": by_week["points"][i, after].sum(),
                "after_rec": by_week["rec"][i, after].sum(),
            }
            rows.append(features)
    return pd.DataFrame(rows)


def _missed_in_a_row(team_weeks: list[int], played: Any) -> int:
    missed = 0
    for week in reversed(team_weeks):
        if played[week]:
            break
        missed += 1
    return missed


def _form(weeks: Any, by_week: dict[str, Any]) -> dict[str, float]:
    """Season, last-four and recency-weighted averages over the games he played."""
    if len(weeks) == 0:
        return (
            {f"mean_{name}": np.nan for name in STATS}
            | {f"recent_{name}": np.nan for name in STATS}
            | {f"decayed_{name}": np.nan for name in DECAYED}
        )
    weight = RECENCY_DECAY ** np.arange(len(weeks))[::-1]
    return (
        {f"mean_{name}": by_week[name][weeks].mean() for name in STATS}
        | {f"recent_{name}": by_week[name][weeks[-RECENT_GAMES:]].mean() for name in STATS}
        | {f"decayed_{name}": np.average(by_week[name][weeks], weights=weight) for name in DECAYED}
    )
