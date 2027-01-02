"""analyze_league on the three-team league of tests/api/fake_sleeper_league.py.

Every expected number below can be worked out from the player table in that module:
lineups are one QB, one RB, one WR and one TE, each team starts its best player at each
position, and projections are flat across weeks 6 and 7.
"""

import pytest
from sqlalchemy.orm import Session

from app.schemas.leagues import GradeOut, LeagueAnalysisResponse, RosterPlayerOut, TeamOut
from app.services.leagues import (
    LeagueNotDraftedError,
    LeagueNotFoundError,
    LeagueNotSupportedError,
    LeagueSeasonNotCurrentError,
    analyze_league,
)
from app.services.values import ValuesUnavailableError
from tests.api.fake_sleeper_league import (
    ANALYSIS_DAY,
    ANALYSIS_LEAGUE_ID,
    FakeSleeperLeague,
    league_json,
    league_sleeper,
    make_reader,
    roster_json,
    seed_analysis_projections,
    three_team_sleeper,
    users_json,
)
from tests.seed import add_players, add_snapshot


def analyze(session: Session, fake: FakeSleeperLeague) -> LeagueAnalysisResponse:
    reader, _ = make_reader(fake)
    return analyze_league(session, reader, ANALYSIS_LEAGUE_ID)


def team(response: LeagueAnalysisResponse, roster_id: int) -> TeamOut:
    return next(item for item in response.teams if item.roster_id == roster_id)


def grade(item: TeamOut, position: str) -> GradeOut:
    return next(g for g in item.grades if g.position == position)


def player(item: TeamOut, player_id: str) -> RosterPlayerOut:
    return next(p for p in item.players if p.player.player_id == player_id)


@pytest.fixture
def seeded(db_session: Session) -> Session:
    seed_analysis_projections(db_session)
    return db_session


# --- power score and order -----------------------------------------------------------------


def test_power_score_is_the_best_lineups_points_per_week(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    assert [(t.roster_id, t.lineup_points_per_week) for t in response.teams] == [
        (1, 52.0),
        (2, 50.0),
        (3, 38.0),
    ]


def test_teams_come_back_in_power_rank_order(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    assert [t.power_rank for t in response.teams] == [1, 2, 3]


def test_the_response_names_the_snapshot_and_the_remaining_weeks(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    assert (response.snapshot_date, response.from_week, response.method) == (
        ANALYSIS_DAY,
        6,
        "projections_and_results_v1",
    )


# --- grades are ranks ----------------------------------------------------------------------


def test_the_rb_heavy_team_ranks_first_at_running_back(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    rb = grade(team(response, 1), "RB")

    assert (rb.rank, rb.of, rb.tied) == (1, 3, False)


def test_a_group_score_is_points_per_week_over_replacement(seeded: Session) -> None:
    # Team 1 starts r1 (18/wk). The best RB no team starts is r4 (9/wk), so 18 - 9.
    response = analyze(seeded, three_team_sleeper())

    assert grade(team(response, 1), "RB").score == 9.0


def test_the_league_median_is_the_median_score_of_all_teams(seeded: Session) -> None:
    # RB scores are 9, 1 and 0 per week.
    response = analyze(seeded, three_team_sleeper())

    assert grade(team(response, 3), "RB").league_median == 1.0


def test_teams_with_equal_scores_share_a_rank_and_are_marked_tied(seeded: Session) -> None:
    # Teams 1 and 2 both start a 20 point QB; team 3 starts a 14 point one.
    response = analyze(seeded, three_team_sleeper())

    qb = {t.roster_id: grade(t, "QB") for t in response.teams}

    assert [(qb[i].rank, qb[i].tied) for i in (1, 2, 3)] == [(1, True), (1, True), (3, False)]


def test_a_group_where_every_team_is_equal_ties_everyone_at_first(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    te = [grade(t, "TE") for t in response.teams]

    assert all((g.rank, g.tied, g.z) == (1, True, 0.0) for g in te)


def test_every_team_has_the_five_groups_in_display_order(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    assert all(
        [g.position for g in t.grades] == ["QB", "RB", "WR", "TE", "BENCH"] for t in response.teams
    )


def test_bench_is_the_trade_value_of_players_outside_the_lineup(seeded: Session) -> None:
    # Team 1 benches r2 (30 - 18 points over replacement); team 2 benches w3 (24 - 16).
    response = analyze(seeded, three_team_sleeper())

    bench = {t.roster_id: grade(t, "BENCH") for t in response.teams}

    assert [(bench[i].score, bench[i].rank) for i in (1, 2, 3)] == [
        (12.0, 1),
        (8.0, 2),
        (0.0, 3),
    ]


def test_rank_of_follows_the_leagues_real_team_count(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    assert {g.of for t in response.teams for g in t.grades} == {3}


# --- lineups and roster players ------------------------------------------------------------


def test_a_better_backup_does_not_start_when_there_is_no_slot_for_him(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    roles = {p.player.player_id: p.role for p in team(response, 1).players}

    assert roles == {
        "q1": "starter",
        "r1": "starter",
        "r2": "bench",
        "w1": "starter",
        "t1": "starter",
    }


def test_lineup_cost_is_the_points_per_week_lost_without_the_player(seeded: Session) -> None:
    # Without r1 team 1 starts r2 (15) instead of r1 (18).
    response = analyze(seeded, three_team_sleeper())

    assert player(team(response, 1), "r1").lineup_cost == 3.0


def test_a_bench_player_with_no_bye_to_cover_costs_nothing(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    assert player(team(response, 1), "r2").lineup_cost == 0.0


def test_start_share_is_the_share_of_remaining_weeks_started(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    starter, backup = player(team(response, 1), "r1"), player(team(response, 1), "r2")

    assert (starter.start_share, backup.start_share) == (1.0, 0.0)


def test_a_backup_starts_in_the_week_the_starter_is_on_bye(db_session: Session) -> None:
    # w1 has no week 7 row (bye); w2 (7 pts) covers him. Team 1's WR slot: 10 then 7.
    players = {"q1": ("QB", 20.0), "w1": ("WR", 10.0), "w2": ("WR", 7.0)}
    add_players(db_session, {pid: pos for pid, (pos, _) in players.items()})
    add_snapshot(db_session, ANALYSIS_DAY, {"q1": 20.0, "w2": 7.0}, (6, 7))
    add_snapshot(db_session, ANALYSIS_DAY, {"w1": 10.0}, (6,))
    fake = league_sleeper(
        league_json(total_rosters=1, roster_positions=["QB", "WR"]),
        [roster_json(1, ["q1", "w1", "w2"])],
        users_json(1),
    )

    response = analyze(db_session, fake)

    shares = {p.player.player_id: p.start_share for p in response.teams[0].players}
    assert (shares["w1"], shares["w2"]) == (0.5, 0.5)
    assert response.teams[0].lineup_points_per_week == (20 + 10 + 20 + 7) / 2


def test_a_superflex_slot_starts_a_second_quarterback(db_session: Session) -> None:
    roster_positions = ["QB", "SUPER_FLEX"]
    players = {"qa": ("QB", 20.0), "qb": ("QB", 18.0), "qc": ("QB", 14.0), "ra": ("RB", 10.0)}
    seed_analysis_projections(db_session, players)
    fake = league_sleeper(
        league_json(total_rosters=2, roster_positions=roster_positions),
        [roster_json(1, ["qa", "qb", "ra"]), roster_json(2, ["qc"])],
        users_json(1, 2),
    )

    response = analyze(db_session, fake)

    first = team(response, 1)
    assert player(first, "qb").role == "starter"
    assert first.lineup_points_per_week == 38.0
    assert response.league.league_format.superflex is True


def test_without_a_superflex_slot_the_second_quarterback_sits(db_session: Session) -> None:
    players = {"qa": ("QB", 20.0), "qb": ("QB", 18.0), "qc": ("QB", 14.0), "ra": ("RB", 10.0)}
    seed_analysis_projections(db_session, players)
    fake = league_sleeper(
        league_json(total_rosters=2, roster_positions=["QB", "RB"]),
        [roster_json(1, ["qa", "qb", "ra"]), roster_json(2, ["qc"])],
        users_json(1, 2),
    )

    response = analyze(db_session, fake)

    first = team(response, 1)
    assert player(first, "qb").role == "bench"
    assert first.lineup_points_per_week == 30.0


def test_a_player_on_injured_reserve_is_reserve_and_never_starts(seeded: Session) -> None:
    rosters = [roster_json(1, ["q1", "r1", "r2", "w1", "t1"], reserve=["r1"])]
    fake = league_sleeper(league_json(total_rosters=1), rosters, users_json(1))

    response = analyze(seeded, fake)

    first = response.teams[0]
    assert (player(first, "r1").role, player(first, "r2").role) == ("reserve", "starter")
    assert first.lineup_points_per_week == 20 + 15 + 8 + 6


# --- who owns the team ---------------------------------------------------------------------


def test_managers_are_shown_by_display_name(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    assert team(response, 1).manager == "Test User 1"


def test_a_roster_with_no_owner_is_named_team_n(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper())

    assert (team(response, 3).manager, team(response, 3).owner_id) == ("Team 3", None)


def test_an_owner_missing_from_the_users_list_is_named_team_n(seeded: Session) -> None:
    fake = league_sleeper(league_json(), users=users_json(2))

    response = analyze(seeded, fake)

    assert team(response, 1).manager == "Team 1"


def test_a_user_with_no_display_name_is_named_team_n(seeded: Session) -> None:
    users = users_json(1, 2)
    users[0]["display_name"] = None
    fake = league_sleeper(league_json(), users=users)

    assert team(analyze(seeded, fake), 1).manager == "Team 1"


def test_the_team_name_and_record_come_from_sleeper(seeded: Session) -> None:
    settings = {"wins": 2, "losses": 1, "fpts": 650, "fpts_decimal": 80, "ppts": 704}
    rosters = [roster_json(1, ["q1", "r1", "w1", "t1"], settings=settings)]
    fake = league_sleeper(league_json(total_rosters=1), rosters, users_json(1))

    first = analyze(seeded, fake).teams[0]

    assert (first.team_name, first.wins, first.losses, first.ties) == ("Test Team 1", 2, 1, 0)
    assert (first.points_for, first.max_points_for) == (650.8, 704.0)


# --- players we can't value ----------------------------------------------------------------


def unvalued_fake() -> FakeSleeperLeague:
    # "k1" is a kicker we know but don't project; "9999999" is an id we have never heard of.
    rosters = [
        roster_json(1, ["q1", "r1", "w1", "t1", "k1", "9999999"]),
        roster_json(2, ["q2", "r3", "w2", "t2"]),
    ]
    return league_sleeper(league_json(total_rosters=2), rosters, users_json(1, 2))


def test_unknown_and_unprojected_players_are_not_valued_and_not_an_error(
    seeded: Session,
) -> None:
    add_players(seeded, {"k1": "K"})

    first = team(analyze(seeded, unvalued_fake()), 1)

    assert [(p.player.player_id, p.valued) for p in first.players if not p.valued] == [
        ("9999999", False),
        ("k1", False),
    ]


def test_an_unvalued_player_has_zero_value_and_no_rank(seeded: Session) -> None:
    add_players(seeded, {"k1": "K"})

    unknown = player(team(analyze(seeded, unvalued_fake()), 1), "9999999")

    assert (unknown.player.value, unknown.player.overall_rank, unknown.player.position) == (
        0.0,
        None,
        "UNK",
    )
    assert unknown.player.name == "Unknown player 9999999"


def test_unvalued_players_are_counted_in_a_notice(seeded: Session) -> None:
    add_players(seeded, {"k1": "K"})

    notices = {n.code: n.message for n in analyze(seeded, unvalued_fake()).notices}

    assert notices["UNVALUED_PLAYERS"] == (
        "2 rostered players aren't valued (kickers, defenses, IDP, or no projection) and "
        "don't count toward lineups or grades."
    )


def test_a_single_unvalued_player_gets_a_singular_notice(seeded: Session) -> None:
    rosters = [
        roster_json(1, ["q1", "r1", "w1", "t1", "9999999"]),
        roster_json(2, ["q2", "r3", "w2", "t2"]),
    ]
    fake = league_sleeper(league_json(total_rosters=2), rosters, users_json(1, 2))

    notices = {n.code: n.message for n in analyze(seeded, fake).notices}

    assert notices["UNVALUED_PLAYERS"] == (
        "1 rostered player isn't valued (kickers, defenses, IDP, or no projection) and "
        "doesn't count toward lineups or grades."
    )


def test_a_league_of_valued_players_has_no_unvalued_notice(seeded: Session) -> None:
    assert analyze(seeded, three_team_sleeper()).notices == []


# --- notices -------------------------------------------------------------------------------


def codes(response: LeagueAnalysisResponse) -> list[str]:
    return [notice.code for notice in response.notices]


def test_a_keeper_league_is_analyzed_with_a_notice(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper(league_type=1))

    assert (response.league.kind, codes(response)) == ("keeper", ["KEEPER_LEAGUE"])


def test_scoring_and_slot_differences_become_notices(seeded: Session) -> None:
    league = league_json(
        roster_positions=[*league_json()["roster_positions"], "K", "DEF"],
        scoring_settings={"rec": 1.0, "pass_td": 6.0, "bonus_rec_te": 0.5},
        best_ball=1,
    )

    response = analyze(seeded, league_sleeper(league))

    assert codes(response) == ["TE_PREMIUM", "CUSTOM_SCORING", "K_DEF_NOT_VALUED", "BEST_BALL"]


def test_a_null_scoring_value_does_not_crash_the_notices(seeded: Session) -> None:
    league = league_json(scoring_settings={"rec": 1.0, "bonus_rec_te": None, "pass_td": None})

    assert isinstance(analyze(seeded, league_sleeper(league)), LeagueAnalysisResponse)


def test_a_completed_season_is_flagged(seeded: Session) -> None:
    response = analyze(seeded, three_team_sleeper(status="complete"))

    assert codes(response) == ["SEASON_COMPLETE"]


# --- refusals ------------------------------------------------------------------------------


def test_an_unknown_league_raises_not_found(seeded: Session) -> None:
    with pytest.raises(LeagueNotFoundError):
        analyze(seeded, league_sleeper(None))


@pytest.mark.parametrize("league_type", [2, 3])
def test_dynasty_and_unknown_types_are_not_supported(seeded: Session, league_type: int) -> None:
    with pytest.raises(LeagueNotSupportedError):
        analyze(seeded, three_team_sleeper(league_type=league_type))


def test_a_refused_league_type_costs_one_sleeper_request(seeded: Session) -> None:
    fake = three_team_sleeper(league_type=2)

    with pytest.raises(LeagueNotSupportedError):
        analyze(seeded, fake)

    assert len(fake.requested) == 1


def test_a_league_from_another_season_is_not_current(seeded: Session) -> None:
    with pytest.raises(LeagueSeasonNotCurrentError):
        analyze(seeded, three_team_sleeper(season=2025))


@pytest.mark.parametrize("status", ["pre_draft", "drafting"])
def test_a_league_that_has_not_drafted_is_refused(seeded: Session, status: str) -> None:
    with pytest.raises(LeagueNotDraftedError):
        analyze(seeded, three_team_sleeper(status=status))


def test_a_league_whose_rosters_are_all_empty_is_not_drafted(seeded: Session) -> None:
    rosters = [roster_json(1, []), roster_json(2, [])]
    fake = league_sleeper(league_json(total_rosters=2), rosters, users_json(1, 2))

    with pytest.raises(LeagueNotDraftedError):
        analyze(seeded, fake)


def test_no_projections_raises_values_unavailable(db_session: Session) -> None:
    with pytest.raises(ValuesUnavailableError):
        analyze(db_session, three_team_sleeper())


def test_a_dynasty_league_is_refused_before_projections_are_even_needed(
    db_session: Session,
) -> None:
    with pytest.raises(LeagueNotSupportedError):
        analyze(db_session, three_team_sleeper(league_type=2))


# --- cost ----------------------------------------------------------------------------------


def test_a_cold_analysis_makes_three_sleeper_requests_and_a_warm_one_none(
    seeded: Session,
) -> None:
    fake = three_team_sleeper()
    reader, client = make_reader(fake)

    analyze_league(seeded, reader, ANALYSIS_LEAGUE_ID)
    cold = client.requests_made
    analyze_league(seeded, reader, ANALYSIS_LEAGUE_ID)

    assert (cold, client.requests_made) == (3, 3)
    assert sorted(fake.requested) == sorted(
        f"/v1/league/{ANALYSIS_LEAGUE_ID}{suffix}" for suffix in ("", "/rosters", "/users")
    )
