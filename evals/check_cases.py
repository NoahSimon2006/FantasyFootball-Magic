"""Re-derive every expected verdict in cases.jsonl from the committed fixture, without a database.

Run from `api/`:  uv run python ../evals/check_cases.py

This checks the test data, not the advisor. It fails if the value model changes, if the
fixture changes, or if a verdict sits so close to the 5% line that rounding could flip it.
"""

import csv
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "api"))

from app.services.values import league_format  # noqa: E402
from app.valuation.calendar import LAST_FANTASY_WEEK  # noqa: E402
from app.valuation.projection_values import (  # noqa: E402
    WeeklyProjection,
    player_values,
    ros_points,
)
from app.valuation.trade import EVEN_THRESHOLD, evaluate_trade  # noqa: E402

SNAPSHOT = "2026-12-31"
FROM_WEEK = 10
TOOLS = {"search_players", "get_values", "evaluate_trade", "get_trending"}
MIN_DISTANCE_FROM_THRESHOLD = 0.02


def read_csv(name: str) -> list[dict[str, str]]:
    with open(HERE / "fixtures" / f"{name}_{SNAPSHOT}.csv", encoding="utf-8", newline="") as file:
        return list(csv.DictReader(file))


def main() -> int:
    positions = {row["player_id"]: row["position"] for row in read_csv("players")}
    projections = [
        WeeklyProjection(
            player_id=row["player_id"],
            week=int(row["week"]),
            pts_ppr=float(row["pts_ppr"]),
            pts_half_ppr=float(row["pts_half_ppr"]),
            pts_std=float(row["pts_std"]),
        )
        for row in read_csv("projections")
    ]
    lines = (HERE / "cases.jsonl").read_text(encoding="utf-8").splitlines()
    cases = [json.loads(line) for line in lines]
    problems: list[str] = []
    if len({case["id"] for case in cases}) != len(cases):
        problems.append("duplicate case ids")

    verdicts = 0
    for case in cases:
        if unknown := set(case["expected_tools"]) - TOOLS:
            problems.append(f"{case['id']}: unknown tools {unknown}")
        if case["expected"]["behavior"] != "verdict":
            continue
        verdicts += 1
        trade = case["trade"]
        fmt = league_format(**trade["format"])
        totals = ros_points(
            projections, ppr=fmt.ppr, from_week=FROM_WEEK, through_week=LAST_FANTASY_WEEK
        )
        ranked = player_values(totals, positions, fmt)
        ids = [*trade["receives_a"], *trade["receives_b"]]
        missing = [pid for pid in ids if pid not in positions]
        if missing:
            problems.append(f"{case['id']}: ids not in the fixture: {missing}")
            continue
        # Same rule as players_for_trade: a known player with no projection counts as 0.
        values = {pid: ranked[pid].value if pid in ranked else 0.0 for pid in ids}
        result = evaluate_trade(trade["receives_a"], trade["receives_b"], values)
        reference = {
            "adjusted_a": round(result.side_a.adjusted_total, 2),
            "adjusted_b": round(result.side_b.adjusted_total, 2),
            "raw_a": round(result.side_a.raw_total, 2),
            "raw_b": round(result.side_b.raw_total, 2),
            "margin_share": round(result.margin_share, 4),
        }
        if result.verdict != case["expected"]["verdict"]:
            problems.append(f"{case['id']}: got {result.verdict}, expected {case['expected']}")
        if reference != case["reference"]:
            problems.append(f"{case['id']}: got {reference}, stored {case['reference']}")
        if abs(result.margin_share - EVEN_THRESHOLD) < MIN_DISTANCE_FROM_THRESHOLD:
            problems.append(f"{case['id']}: margin {result.margin_share:.1%} is too near 5%")

    for problem in problems:
        print("FAIL", problem)
    print(f"{len(cases)} cases, {verdicts} verdicts recomputed, {len(problems)} problems")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
