"""Trade targets, waiver pickups and trades between two teams of one league."""

from collections.abc import Mapping, Sequence
from typing import Literal

from sqlalchemy.orm import Session

from app.db.models import Player
from app.schemas.answer import TradeAnswerOut
from app.schemas.leagues import (
    LeagueTradeRequest,
    LeagueTradeResponse,
    LineupImpactOut,
    LineupPlayerOut,
    LineupSeatOut,
    RankChangeOut,
    TradeSuggestionOut,
    TradeTargetsResponse,
    WaiverPickupOut,
    WaiverResponse,
)
from app.schemas.player_context import PlayerContextOut
from app.schemas.players import PlayerRef
from app.schemas.trades import DriverOut, TradeEvaluationResponse, TradeSideOut
from app.schemas.values import LeagueFormatOut
from app.services.answer import trade_answer
from app.services.explain import build_drivers, lineup_change_driver, roster_drop_driver
from app.services.leagues.loading import (
    LoadedLeague,
    Squad,
    load_league,
    player_out,
    release_connection,
)
from app.services.leagues.lookup import PlayerNotOnRosterError
from app.services.player_context import player_context
from app.sleeper.cached import CachedSleeperReader
from app.sleeper.models import SleeperLeagueUser, SleeperRoster
from app.valuation.league_trade import LineupImpact, evaluate_league_trade
from app.valuation.lineup import SeasonLineup, paired_seats, typical_lineup
from app.valuation.targets import Suggestion, free_agent_upgrades, suggest_trades
from app.valuation.team_strength import grade_league, group_scores
from app.valuation.trade import SideValue, TradeEvaluation


def _player_ref(player_id: str, players: Mapping[str, Player]) -> PlayerRef:
    row = players.get(player_id)
    if row is None:
        return PlayerRef(
            player_id=player_id, name=f"Unknown player {player_id}", position="UNK", team=None
        )
    return PlayerRef(
        player_id=player_id, name=row.full_name, position=row.position or "UNK", team=row.team
    )


def _manager(roster: SleeperRoster, users: Sequence[SleeperLeagueUser]) -> str:
    """The manager's display name, or "Team N" for an orphaned or unnamed roster."""
    for user in users:
        if user.user_id == roster.owner_id and user.display_name:
            return user.display_name
    return f"Team {roster.roster_id}"


_RANKED: tuple[Literal["OVERALL", "QB", "RB", "WR", "TE", "BENCH"], ...] = (
    "OVERALL",
    "QB",
    "RB",
    "WR",
    "TE",
    "BENCH",
)


def _rank_changes(
    loaded: LoadedLeague, traded: Mapping[int, tuple[SeasonLineup, Sequence[str]]]
) -> dict[int, list[RankChangeOut]]:
    """Where each trading team ranks in the league before and after the trade.

    `traded` is roster id -> (best lineups, everyone rostered) after the trade. The whole
    league is graded twice with the league page's own scores, so "before" always matches that
    page, and both trading teams move in "after" together.
    """

    def scores(season: SeasonLineup, roster: Sequence[str]) -> dict[str, float]:
        return {
            "OVERALL": season.total / season.weeks,
            **group_scores(season, roster, loaded.value_of, loaded.replacement),
        }

    before = {squad.roster_id: scores(squad.lineup, squad.everyone) for squad in loaded.squads}
    after = {**before, **{team: scores(*changed) for team, changed in traded.items()}}
    graded_before, graded_after = grade_league(before), grade_league(after)
    return {
        team: [
            RankChangeOut(
                position=group,
                before=graded_before[team][group].rank,
                before_tied=graded_before[team][group].tied,
                after=graded_after[team][group].rank,
                after_tied=graded_after[team][group].tied,
                of=len(before),
            )
            for group in _RANKED
        ]
        for team in traded
    }


def _everyone_after(
    squad: Squad, impact: LineupImpact, sent: Sequence[str], received: Sequence[str]
) -> list[str]:
    """The roster after the trade, with the injured reserve that `impact.roster` leaves out."""
    gone = {*sent, *impact.dropped}
    return [*(pid for pid in squad.everyone if pid not in gone), *received]


def _seats(squad: Squad, impact: LineupImpact, loaded: LoadedLeague) -> list[LineupSeatOut]:
    """Who starts where in a normal week, before and after the trade."""
    slots = loaded.fmt.slots
    before, points = typical_lineup(squad.active, loaded.weekly, loaded.positions, slots)
    after, points_after = typical_lineup(impact.roster, loaded.weekly, loaded.positions, slots)
    points |= points_after

    def player(pid: str | None) -> LineupPlayerOut | None:
        if pid is None:
            return None
        ref = _player_ref(pid, loaded.players)
        return LineupPlayerOut(**ref.model_dump(), points=round(points[pid], 2))

    return [
        LineupSeatOut(slot=slot, before=player(old), after=player(new))
        for slot, old, new in paired_seats(before, after, slots)
    ]


def _impact_out(
    squad: Squad, impact: LineupImpact, loaded: LoadedLeague, ranks: list[RankChangeOut]
) -> LineupImpactOut:
    return LineupImpactOut(
        roster_id=squad.roster_id,
        before=round(impact.before, 2),
        after=round(impact.after, 2),
        change=round(impact.change, 2),
        by_position={group: round(c, 2) for group, c in impact.by_position.items()},
        dropped=[_player_ref(pid, loaded.players) for pid in impact.dropped],
        ranks=ranks,
        seats=_seats(squad, impact, loaded),
    )


def _lineup_drivers(
    side: Literal["a", "b"], impact: LineupImpact, loaded: LoadedLeague
) -> list[DriverOut]:
    """The lineup change, then one driver per player cut to make room."""
    drivers = [lineup_change_driver(side, impact.change)]
    drivers += [
        roster_drop_driver(side, _player_ref(pid, loaded.players), loaded.value_of.get(pid, 0.0))
        for pid in impact.dropped
    ]
    return drivers


def _market_out(
    evaluation: TradeEvaluation,
    loaded: LoadedLeague,
    *,
    extra_drivers: Sequence[DriverOut],
    context: list[PlayerContextOut],
    answer: TradeAnswerOut | None,
) -> TradeEvaluationResponse:
    """The calculator's response for a trade, rounded the way `/trades/evaluate` rounds, with
    `extra_drivers` after the market's own."""

    def side_out(side: SideValue) -> TradeSideOut:
        return TradeSideOut(
            players=[player_out(pid, loaded.players, loaded.values) for pid in side.player_ids],
            raw_total=round(side.raw_total, 2),
            adjusted_total=round(side.adjusted_total, 2),
        )

    fmt = loaded.fmt
    return TradeEvaluationResponse(
        side_a=side_out(evaluation.side_a),
        side_b=side_out(evaluation.side_b),
        verdict=evaluation.verdict,
        answer=answer,
        margin=round(evaluation.margin, 2),
        margin_share=round(evaluation.margin_share, 4),
        drivers=[*build_drivers(evaluation), *extra_drivers],
        player_context=context,
        method="projections_and_results_v1",
        snapshot_date=loaded.values.snapshot_date,
        league_format=LeagueFormatOut(teams=fmt.teams, ppr=fmt.ppr, superflex=fmt.is_superflex),
    )


def _suggestion_out(
    suggestion: Suggestion,
    partner: SleeperRoster,
    users: Sequence[SleeperLeagueUser],
    loaded: LoadedLeague,
) -> TradeSuggestionOut:
    return TradeSuggestionOut(
        partner_roster_id=partner.roster_id,
        partner_manager=_manager(partner, users),
        give=[_player_ref(pid, loaded.players) for pid in suggestion.give],
        get=[_player_ref(pid, loaded.players) for pid in suggestion.get],
        my_lineup_change=round(suggestion.mine.change, 2),
        partner_lineup_change=round(suggestion.theirs.change, 2),
        value_gap=round(suggestion.value_gap, 2),
        drivers=[
            *_lineup_drivers("a", suggestion.mine, loaded),
            *_lineup_drivers("b", suggestion.theirs, loaded),
        ],
    )


def team_targets(
    session: Session, reader: CachedSleeperReader, league_id: str, roster_id: int, *, limit: int
) -> TradeTargetsResponse:
    """Trades with the other teams that raise this team's best weekly lineup without lowering
    the partner's, at a price inside the fairness band (see `suggest_trades`).

    Three Sleeper requests cold (league, rosters, users), none warm; the users only name each
    partner. Raises `RosterNotFoundError` for a roster id the league doesn't have.
    """
    loaded = load_league(session, reader, league_id)
    loaded.squad(roster_id)  # refuse an unknown roster before spending a request on users
    release_connection(session)
    users = reader.get_league_users(league_id)
    search = suggest_trades(
        roster_id,
        {squad.roster_id: squad.active for squad in loaded.squads},
        loaded.value_of,
        loaded.weekly,
        loaded.positions,
        loaded.fmt.slots,
        roster_limit=loaded.roster_limit,
        baselines={squad.roster_id: squad.lineup for squad in loaded.squads},
        limit=limit,
    )
    partners = {squad.roster_id: squad.roster for squad in loaded.squads}
    return TradeTargetsResponse(
        roster_id=roster_id,
        snapshot_date=loaded.values.snapshot_date,
        searched=search.searched,
        suggestions=[
            _suggestion_out(suggestion, partners[suggestion.partner], users, loaded)
            for suggestion in search.suggestions
        ],
    )


def team_waivers(
    session: Session, reader: CachedSleeperReader, league_id: str, roster_id: int, *, limit: int
) -> WaiverResponse:
    """The free agents that add the most to this team's best weekly lineup, each with the
    player to drop when the roster is full (see `free_agent_upgrades`).

    A free agent is any player we value whom no roster in the league holds. They come from our
    projections snapshot, so this costs two Sleeper requests cold (league, rosters) and none
    warm. Raises `RosterNotFoundError` for a roster id the league doesn't have.
    """
    loaded = load_league(session, reader, league_id, free_agents=True)
    squad = loaded.squad(roster_id)
    pickups = free_agent_upgrades(
        squad.active,
        loaded.free_agents,
        loaded.value_of,
        loaded.weekly,
        loaded.positions,
        loaded.fmt.slots,
        roster_limit=loaded.roster_limit,
        baseline=squad.lineup,
        limit=limit,
    )
    return WaiverResponse(
        roster_id=roster_id,
        snapshot_date=loaded.values.snapshot_date,
        pickups=[
            WaiverPickupOut(
                player=player_out(pickup.player_id, loaded.players, loaded.values),
                lineup_gain=round(pickup.gain, 2),
                drop=_player_ref(pickup.dropped, loaded.players) if pickup.dropped else None,
            )
            for pickup in pickups
        ],
    )


def evaluate_in_league(
    session: Session, reader: CachedSleeperReader, league_id: str, body: LeagueTradeRequest
) -> LeagueTradeResponse:
    """A trade between two rosters of one league: the calculator's market verdict plus how each
    team's best weekly lineup changes, after any cut the roster limit forces.

    Two Sleeper requests cold (league, rosters), none warm. Raises `RosterNotFoundError` for a
    roster the league doesn't have and `PlayerNotOnRosterError` for a player the sending team
    doesn't hold. Players we don't value (kickers, defenses, IDP) trade at 0: they are real
    players on a real roster, not the typos `PLAYER_NOT_FOUND` guards against.
    """
    loaded = load_league(session, reader, league_id)
    team_a, team_b = loaded.squad(body.roster_a), loaded.squad(body.roster_b)
    for sender, sent in ((team_b, body.receives_a), (team_a, body.receives_b)):
        absent = [pid for pid in sent if pid not in sender.everyone]
        if absent:
            raise PlayerNotOnRosterError(
                f"Roster {sender.roster_id} doesn't have player(s) {', '.join(absent)}."
            )
    traded = [*body.receives_a, *body.receives_b]
    values = {**dict.fromkeys(traded, 0.0), **loaded.value_of}
    evaluation = evaluate_league_trade(
        team_a.active,
        team_b.active,
        body.receives_a,
        body.receives_b,
        values,
        loaded.weekly,
        loaded.positions,
        loaded.fmt.slots,
        loaded.roster_limit,
        baseline_a=team_a.lineup,
        baseline_b=team_b.lineup,
    )
    lineup_drivers = [
        *_lineup_drivers("a", evaluation.team_a, loaded),
        *_lineup_drivers("b", evaluation.team_b, loaded),
    ]
    sent_a, sent_b = body.receives_b, body.receives_a
    everyone_a = _everyone_after(team_a, evaluation.team_a, sent_a, sent_b)
    everyone_b = _everyone_after(team_b, evaluation.team_b, sent_b, sent_a)
    ranks = _rank_changes(
        loaded,
        {
            team_a.roster_id: (evaluation.team_a.lineup, everyone_a),
            team_b.roster_id: (evaluation.team_b.lineup, everyone_b),
        },
    )
    return LeagueTradeResponse(
        market=_market_out(
            evaluation.market,
            loaded,
            extra_drivers=lineup_drivers,
            context=player_context(session, traded, season=loaded.values.season),
            answer=trade_answer(session, loaded.values, evaluation.market, values),
        ),
        lineup_a=_impact_out(team_a, evaluation.team_a, loaded, ranks[team_a.roster_id]),
        lineup_b=_impact_out(team_b, evaluation.team_b, loaded, ranks[team_b.roster_id]),
    )
