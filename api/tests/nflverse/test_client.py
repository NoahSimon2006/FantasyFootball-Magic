"""NflverseClient: parsing trimmed real files, loud failures, retries and the disk cache."""

from datetime import UTC, datetime
from pathlib import Path

import httpx2
import pytest

from app.nflverse.client import NflverseError, NflverseFormatError, NflverseUnavailableError
from app.nflverse.models import InjuryReportRow, PracticeStatus
from tests.nflverse.fake_nflverse import FIXTURES_DIR, csv_response, injury_row, make_client


def real_file(request: httpx2.Request) -> httpx2.Response:
    name = request.url.path.rsplit("/", 1)[-1]
    return csv_response((FIXTURES_DIR / name).read_text(encoding="utf-8"))


def test_reads_a_real_injury_file() -> None:
    with make_client(real_file) as client:
        file = client.get_injuries(2026)

    assert len(file.rows) == 4
    assert file.updated_at == datetime(2027, 1, 1, 7, 1, 6, tzinfo=UTC)
    assert {row.practice_status for row in file.rows} >= {None, PracticeStatus.DID_NOT_PARTICIPATE}


def test_reads_real_roster_and_weekly_files() -> None:
    with make_client(real_file) as client:
        roster, weeks = client.get_roster(2026), client.get_player_weeks(2026)

    assert any(row.gsis_id is None for row in roster.rows)  # some real rows have no id
    assert weeks.rows[0].attempts > 0


def test_rams_get_sleepers_team_code() -> None:
    with make_client(real_file) as client:
        teams = {row.team for row in client.get_injuries(2026).rows}

    assert "LAR" in teams
    assert "LA" not in teams


@pytest.mark.parametrize(
    ("reasons", "expected"),
    [
        ({"report_primary_injury": "Knee", "practice_primary_injury": "Ankle"}, ("Knee", None)),
        ({"report_primary_injury": ""}, ("Ankle", None)),  # falls back to the practice report
        ({"practice_secondary_injury": "Hip"}, ("Ankle, Hip", None)),
        (
            {"practice_primary_injury": "Not injury related - resting player"},
            (None, "resting player"),
        ),
        (
            {
                "practice_primary_injury": "Not injury related - resting player",
                "practice_secondary_injury": "Knee",
            },
            ("Knee", None),
        ),
        ({"practice_primary_injury": ""}, (None, None)),
    ],
)
def test_rest_is_never_read_as_an_injury(
    reasons: dict[str, str], expected: tuple[str | None, str | None]
) -> None:
    blank = {name: "" for name in InjuryReportRow.model_fields}
    row = InjuryReportRow.model_validate({**blank, **injury_row("g1", **reasons)})

    assert (row.injury, row.non_injury_reason) == expected


def test_a_missing_column_fails_and_is_named() -> None:
    def renamed(request: httpx2.Request) -> httpx2.Response:
        text = (FIXTURES_DIR / "injuries_2026.csv").read_text(encoding="utf-8")
        return csv_response(text.replace("practice_status", "practice_state", 1))

    with (
        make_client(renamed) as client,
        pytest.raises(NflverseFormatError, match="missing column.*practice_status"),
    ):
        client.get_injuries(2026)


def test_an_unknown_practice_wording_fails_the_file() -> None:
    def reworded(request: httpx2.Request) -> httpx2.Response:
        text = (FIXTURES_DIR / "injuries_2026.csv").read_text(encoding="utf-8")
        return csv_response(text.replace("Did Not Participate In Practice", "Absent"))

    with (
        make_client(reworded) as client,
        pytest.raises(NflverseFormatError, match="practice_status"),
    ):
        client.get_injuries(2026)


def test_retries_a_server_error_then_succeeds() -> None:
    answers = [httpx2.Response(503), httpx2.Response(503)]

    def flaky(request: httpx2.Request) -> httpx2.Response:
        return answers.pop() if answers else real_file(request)

    with make_client(flaky) as client:
        assert client.get_injuries(2026).rows


def test_gives_up_after_the_last_attempt() -> None:
    def timeout(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ReadTimeout("slow", request=request)

    with (
        make_client(timeout) as client,
        pytest.raises(NflverseUnavailableError, match="after 3 attempts"),
    ):
        client.get_injuries(2026)


def test_a_missing_season_fails_at_once_without_the_signed_url() -> None:
    requests: list[str] = []

    def redirect_then_404(request: httpx2.Request) -> httpx2.Response:
        requests.append(str(request.url))
        if "sig=" in str(request.url):
            return httpx2.Response(404)
        return httpx2.Response(302, headers={"Location": "https://files.example/x?sig=secret"})

    with make_client(redirect_then_404) as client, pytest.raises(NflverseError) as caught:
        client.get_injuries(1950)

    assert len(requests) == 2  # the redirect was followed, nothing was retried
    assert str(caught.value) == "nflverse injuries/injuries_1950.csv returned HTTP 404"


def test_second_read_comes_from_the_disk_cache(tmp_path: Path) -> None:
    requests: list[str] = []

    def counted(request: httpx2.Request) -> httpx2.Response:
        requests.append(request.url.path)
        return real_file(request)

    with make_client(counted, cache_dir=tmp_path) as client:
        first, second = client.get_injuries(2026), client.get_injuries(2026)

    assert (first, len(requests)) == (second, 1)
