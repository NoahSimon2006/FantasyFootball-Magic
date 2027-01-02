"""player_context: the facts shown next to a verdict, for each position and each gap in the data."""

import pytest
from sqlalchemy.orm import Session

from app.schemas.player_context import PlayerContextOut
from app.services.player_context import player_context
from tests.seed import SEASON, add_injury, add_player, add_usage

WEEKS = (11, 12, 13, 14, 15, 16)


def context_of(session: Session, player_id: str, season: int = SEASON) -> PlayerContextOut:
    (result,) = player_context(session, [player_id], season=season)
    return result


def cast_of(session: Session, player_id: str) -> list[tuple[str, str, int]]:
    return [
        (mate.role, mate.player_id, mate.amount)
        for mate in context_of(session, player_id).supporting_cast
    ]


@pytest.fixture
def denver(db_session: Session) -> Session:
    """A full offense: 30 passes, 20 carries and 20 targets a game for six games."""
    add_player(db_session, "qb1", "QB", depth_chart_position="QB", depth_chart_order=1)
    add_player(db_session, "qb2", "QB", depth_chart_position="QB", depth_chart_order=2)
    for player_id, position in [("rb1", "RB"), ("rb2", "RB"), ("wr1", "WR"), ("wr2", "WR")]:
        add_player(db_session, player_id, position)
    add_player(db_session, "te1", "TE")
    add_usage(db_session, "qb1", WEEKS, pass_attempts=30)
    add_usage(db_session, "rb1", WEEKS, carries=15, targets=4)
    add_usage(db_session, "rb2", WEEKS, carries=5, targets=1)
    add_usage(db_session, "wr1", WEEKS, targets=8)
    add_usage(db_session, "wr2", WEEKS, targets=5)
    add_usage(db_session, "te1", WEEKS, targets=2)
    return db_session


# --- Supporting cast and usage, by position -----------------------------------------------


def test_receiver_gets_the_quarterback_and_the_other_top_targets(denver: Session) -> None:
    assert cast_of(denver, "wr1") == [
        ("starting_qb", "qb1", 180),
        ("target_leader", "wr2", 30),
        ("target_leader", "rb1", 24),
    ]


def test_running_back_gets_the_next_rusher_and_the_quarterback(denver: Session) -> None:
    assert cast_of(denver, "rb1") == [("next_rusher", "rb2", 30), ("starting_qb", "qb1", 180)]


def test_a_replayed_week_leaves_out_what_sleeper_only_knows_today(denver: Session) -> None:
    add_player(denver, "wr3", "WR", injury_status="Out")
    (hurt_now,) = player_context(denver, ["wr3"], season=SEASON, before_week=13)
    assert hurt_now.availability.sleeper_status is None
    (then,) = player_context(denver, ["wr1"], season=SEASON, before_week=13)
    # Two of the six games count. Today's depth chart can't say who started back then, so the
    # quarterback is the one who had thrown the most.
    assert [(mate.role, mate.player_id, mate.amount) for mate in then.supporting_cast] == [
        ("most_pass_attempts", "qb1", 60),
        ("target_leader", "wr2", 10),
        ("target_leader", "rb1", 8),
    ]
    assert then.availability.sleeper_as_of is None


def test_quarterback_gets_his_three_top_targets(denver: Session) -> None:
    assert [pid for _, pid, _ in cast_of(denver, "qb1")] == ["wr1", "wr2", "rb1"]


def test_receiver_usage_is_his_share_of_team_targets(denver: Session) -> None:
    usage = context_of(denver, "wr1").usage

    assert usage is not None
    assert (usage.games, usage.targets, usage.target_share) == (6, 48, 0.4)
    assert usage.carry_share is None


def test_running_back_usage_adds_his_share_of_carries(denver: Session) -> None:
    usage = context_of(denver, "rb1").usage

    assert usage is not None
    assert (usage.carry_share, usage.target_share) == (0.75, 0.2)


def test_recent_share_covers_the_last_four_games_he_played(denver: Session) -> None:
    add_usage(denver, "wr2", (17,), targets=15)
    add_usage(denver, "te1", (17,), targets=5)

    usage = context_of(denver, "wr2").usage

    # Weeks 14-16 are 5 of 20 targets each, week 17 is 15 of 20: 30 of 80.
    assert usage is not None
    assert usage.target_share_last_4 == 0.375


def test_targets_to_a_player_sleeper_lacks_still_count_toward_the_team(denver: Session) -> None:
    add_usage(denver, None, WEEKS, targets=20)

    usage = context_of(denver, "wr1").usage

    assert usage is not None
    assert usage.target_share == 0.2


def test_kicker_has_availability_but_no_usage_or_cast(denver: Session) -> None:
    add_player(denver, "k1", "K")
    add_injury(denver, "k1", injury="Groin")

    facts = context_of(denver, "k1")

    assert facts.availability.report.injury == "Groin"
    assert (facts.usage, facts.supporting_cast) == (None, [])


def test_team_defense_and_unknown_ids_are_left_out(denver: Session) -> None:
    add_player(denver, "DEN", "DEF")

    assert player_context(denver, ["DEN", "nobody"], season=SEASON) == []


# --- Quarterback changes and trades -------------------------------------------------------


def test_hurt_starter_who_slid_down_the_chart_is_still_shown(db_session: Session) -> None:
    add_player(db_session, "wr1", "WR")
    add_player(db_session, "backup", "QB", depth_chart_position="QB", depth_chart_order=1)
    add_player(db_session, "star", "QB", injury_status="IR", depth_chart_order=4)
    add_usage(db_session, "star", WEEKS, pass_attempts=35)
    add_usage(db_session, "backup", (17,), pass_attempts=20)

    facts = context_of(db_session, "wr1")

    assert [(m.role, m.player_id, m.amount) for m in facts.supporting_cast] == [
        ("starting_qb", "backup", 20),
        ("most_pass_attempts", "star", 210),
    ]
    assert facts.supporting_cast[1].availability.sleeper_status == "IR"


def test_quarterback_on_the_injury_report_shows_his_practice_status(denver: Session) -> None:
    add_injury(denver, "qb1", injury="Ankle", practice_status="limited")

    quarterback = context_of(denver, "wr1").supporting_cast[0]

    assert quarterback.availability.report.practice_status == "limited"


def test_traded_players_share_uses_the_team_he_played_for_each_week(denver: Session) -> None:
    add_player(denver, "moved", "WR")
    add_usage(denver, "moved", (9, 10), team="NYJ", targets=10)
    add_usage(denver, "other", (9, 10), team="NYJ", targets=10)
    add_usage(denver, "moved", (16,), targets=5)

    usage = context_of(denver, "moved").usage

    # 10 of 20 twice for NYJ, then 5 of 25 for DEN: 25 of 65.
    assert usage is not None
    assert (usage.teams, usage.target_share) == (["NYJ", "DEN"], round(25 / 65, 4))


def test_a_receiver_who_left_the_team_is_not_supporting_cast(denver: Session) -> None:
    add_player(denver, "gone", "WR", team="NYJ")
    add_usage(denver, "gone", WEEKS, targets=12)

    assert "gone" not in [pid for _, pid, _ in cast_of(denver, "qb1")]


# --- Injury report states -----------------------------------------------------------------


def test_listed_player_carries_the_report_details(denver: Session) -> None:
    add_injury(
        denver,
        "wr1",
        injury="Hamstring",
        practice_status="did_not_participate",
        game_status="Out",
    )

    report = context_of(denver, "wr1").availability.report

    assert (report.state, report.week, report.injury) == ("listed", 17, "Hamstring")
    assert (report.practice_status, report.game_status) == ("did_not_participate", "Out")


def test_player_missing_from_his_teams_report_is_not_listed(denver: Session) -> None:
    add_injury(denver, "wr2")

    assert context_of(denver, "wr1").availability.report.state == "not_listed"


def test_team_without_a_report_this_week_is_its_own_state(denver: Session) -> None:
    add_injury(denver, "wr1", week=16, injury="Knee")
    add_injury(denver, "elsewhere", team="NYJ")

    report = context_of(denver, "wr1").availability.report

    # Last week's knee must not be shown as this week's news.
    assert (report.state, report.week, report.injury) == ("no_report", 17, None)


def test_free_agent_has_no_team_to_report_on_him(denver: Session) -> None:
    add_injury(denver, "wr2")
    add_player(denver, "fa", "WR", team=None)

    facts = context_of(denver, "fa")

    assert (facts.availability.report.state, facts.supporting_cast) == ("no_team", [])


def test_player_on_ir_keeps_sleepers_status_when_the_report_omits_him(denver: Session) -> None:
    add_injury(denver, "wr2")
    add_player(denver, "ir", "WR", injury_status="IR", injury_body_part="Knee - MCL")

    availability = context_of(denver, "ir").availability

    assert (availability.sleeper_status, availability.sleeper_body_part) == ("IR", "Knee - MCL")
    assert availability.report.state == "not_listed"


@pytest.mark.parametrize(
    ("source", "shown"), [("resting player", "rest"), ("personal matter", "other")]
)
def test_listed_without_an_injury_never_reads_as_one(
    denver: Session, source: str, shown: str
) -> None:
    add_injury(denver, "wr1", non_injury_reason=source)

    report = context_of(denver, "wr1").availability.report

    assert (report.injury, report.non_injury_reason) == (None, shown)


def test_no_data_at_all_still_returns_sleepers_facts(db_session: Session) -> None:
    add_player(db_session, "wr1", "WR", injury_status="Questionable")

    facts = context_of(db_session, "wr1")

    assert facts.availability.sleeper_status == "Questionable"
    assert facts.availability.report.state == "no_data"
    assert (facts.usage, facts.supporting_cast) == (None, [])


def test_week_one_does_not_repeat_last_seasons_report_or_usage(db_session: Session) -> None:
    add_player(db_session, "wr1", "WR", team="DEN", injury_status="Questionable")
    add_injury(db_session, "wr1")
    add_usage(db_session, "wr1", (17,), targets=9)

    facts = context_of(db_session, "wr1", season=SEASON + 1)

    assert facts.availability.report.state == "no_data"
    assert facts.availability.report.practice_status is None
    assert facts.usage is None
    assert facts.availability.sleeper_status == "Questionable"  # Sleeper's status is current
