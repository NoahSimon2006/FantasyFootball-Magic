"""A fake nflverse for tests: CSV files built from short rows, served through MockTransport."""

import csv
import io
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import httpx2

from app.nflverse.client import NflverseClient
from app.nflverse.models import InjuryReportRow, PlayerWeekRow, RosterRow

FIXTURES_DIR = Path(__file__).resolve().parents[1] / "fixtures" / "nflverse"
LAST_MODIFIED = "Fri, 01 Jan 2027 07:01:06 GMT"


def to_csv(columns: Sequence[str], rows: Sequence[dict[str, Any]]) -> str:
    """CSV text. A key that isn't a column raises, so a typo can't silently test nothing."""
    out = io.StringIO()
    writer = csv.DictWriter(out, columns)
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue()


def injury_row(gsis_id: str, **changes: Any) -> dict[str, Any]:
    return {
        "season": 2026,
        "season_type": "REG",
        "week": 17,
        "team": "DEN",
        "gsis_id": gsis_id,
        "full_name": f"Player {gsis_id}",
        "position": "WR",
        "practice_primary_injury": "Ankle",
        "practice_status": "Limited Participation in Practice",
        **changes,
    }


def week_row(gsis_id: str, **changes: Any) -> dict[str, Any]:
    return {
        "season": 2026,
        "season_type": "REG",
        "week": 16,
        "team": "DEN",
        "player_id": gsis_id,
        "player_display_name": f"Player {gsis_id}",
        "position": "WR",
        "attempts": 0,
        "carries": 0,
        "targets": 5,
        **changes,
    }


class FakeNflverse:
    """Serves whatever `injuries`, `roster` and `weeks` hold; edit them between two runs."""

    def __init__(
        self,
        *,
        injuries: Sequence[dict[str, Any]] = (),
        weeks: Sequence[dict[str, Any]] = (),
        roster: dict[str, str] | None = None,  # gsis id -> Sleeper id
    ) -> None:
        self.injuries = list(injuries)
        self.weeks = list(weeks)
        self.roster = dict(roster or {"g1": "1"})
        self.requested: list[str] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        name = request.url.path.rsplit("/", 1)[-1]
        self.requested.append(name)
        if name.startswith("injuries_"):
            text = to_csv(list(InjuryReportRow.model_fields), self.injuries)
        elif name.startswith("roster_"):
            text = to_csv(
                list(RosterRow.model_fields),
                [{"gsis_id": g, "sleeper_id": s} for g, s in self.roster.items()],
            )
        elif name.startswith("stats_player_week_"):
            text = to_csv(list(PlayerWeekRow.model_fields), self.weeks)
        else:
            raise AssertionError(f"unexpected nflverse request: {request.url}")
        return csv_response(text)


def csv_response(text: str) -> httpx2.Response:
    return httpx2.Response(200, content=text.encode(), headers={"Last-Modified": LAST_MODIFIED})


def make_client(handler: Any, **options: Any) -> NflverseClient:
    """A real client on a fake transport that never really sleeps."""
    return NflverseClient(
        transport=httpx2.MockTransport(handler), sleep=lambda _seconds: None, **options
    )
