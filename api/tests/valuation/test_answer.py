"""The trade page's one answer: the model's, or the projections verdict as a backup."""

import math

import pytest

from app.valuation.answer import backup_answer, model_answer
from app.valuation.outcome import WIN_PROBABILITY_SCALE, PlayerOutlook
from app.valuation.trade import evaluate_trade


def outlook(points: float) -> PlayerOutlook:
    """A quarterback so far above a free agent (0 points) that his floor never matters."""
    return PlayerOutlook("QB", points, 0.0, games_share=1.0, games_left=10, spread=1.0)


OUTLOOKS = {"star": outlook(25.0), "good": outlook(20.0), "twin": outlook(20.0)}
FREE_AGENT = {"QB": 10.0}


def test_the_model_answer_adds_up_points_above_a_free_agent() -> None:
    answer = model_answer(["star"], ["good"], OUTLOOKS, FREE_AGENT, ppr=1.0)

    # star: (25 - 10) x 10 games. good: (20 - 10) x 10 games.
    assert (round(answer.value_a, 2), round(answer.value_b, 2)) == (150.0, 100.0)
    assert answer.winner == "a"
    # Each side's spread is 1 point a game x 10 games, so they are 50 / sqrt(200) deviations apart.
    deviations = 50 / math.sqrt(200)
    assert answer.confidence == pytest.approx(
        1 / (1 + math.exp(-WIN_PROBABILITY_SCALE * deviations)), abs=1e-3
    )


def test_swapping_the_sides_swaps_the_winner_and_keeps_the_confidence() -> None:
    one_way = model_answer(["star"], ["good", "twin"], OUTLOOKS, FREE_AGENT, ppr=1.0)
    other = model_answer(["good", "twin"], ["star"], OUTLOOKS, FREE_AGENT, ppr=1.0)

    assert (one_way.winner, other.winner) == ("b", "a")
    assert one_way.confidence == pytest.approx(other.confidence)


def test_each_sides_players_add_up_to_its_total() -> None:
    answer = model_answer(["star"], ["good", "twin"], OUTLOOKS, FREE_AGENT, ppr=1.0)

    assert answer.player_values["good"] + answer.player_values["twin"] == pytest.approx(
        answer.value_b
    )


def test_identical_sides_have_no_winner_and_no_confidence() -> None:
    answer = model_answer(["good"], ["twin"], OUTLOOKS, FREE_AGENT, ppr=1.0)

    assert (answer.winner, answer.confidence) == (None, None)


def test_a_kicker_adds_nothing_to_his_side() -> None:
    answer = model_answer(["star", "kicker"], ["good"], OUTLOOKS, FREE_AGENT, ppr=1.0)

    assert answer.player_values["kicker"] == 0.0
    assert round(answer.value_a, 2) == 150.0


def test_the_answer_hinges_on_players_whose_loss_would_flip_it() -> None:
    # star is worth 150 and good 100, against twin's 100: 250 - 150 = 100 is a tie, not a flip.
    safe = model_answer(["star", "good"], ["twin"], OUTLOOKS, FREE_AGENT, ppr=1.0)
    thin = model_answer(["star"], ["good"], OUTLOOKS, FREE_AGENT, ppr=1.0)

    assert (safe.hinges_on, thin.hinges_on) == ((), ("star",))


def test_the_backup_revalues_the_depth_discount_when_a_player_is_lost() -> None:
    # B gets 60 + 0.85 x 50 = 102.5 against 55. Without "one", "two" counts in full at 50 and
    # loses; without "two", "one" still wins at 60.
    values = {"star": 55.0, "one": 60.0, "two": 50.0}

    answer = backup_answer(evaluate_trade(["star"], ["one", "two"], values), values)

    assert (answer.winner, answer.hinges_on) == ("b", ("one",))


def test_the_backup_names_a_side_even_when_the_verdict_says_even() -> None:
    values = {"x": 100.0, "y": 98.0}
    evaluation = evaluate_trade(["x"], ["y"], values)
    assert evaluation.verdict == "even"

    answer = backup_answer(evaluation, values)

    assert (answer.winner, answer.confidence) == ("a", None)


def test_the_backup_keeps_the_depth_discount() -> None:
    values = {"star": 100.0, "one": 52.0, "two": 52.0}

    answer = backup_answer(evaluate_trade(["star"], ["one", "two"], values), values)

    assert answer.value_b == pytest.approx(52.0 + 0.85 * 52.0)  # 96.2: less than the star
    assert answer.winner == "a"
