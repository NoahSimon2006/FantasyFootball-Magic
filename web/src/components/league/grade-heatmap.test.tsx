import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeAnalysis, makeGrade, makeTeam } from "./fixtures";
import { GradeHeatmap, gradeLabel } from "./grade-heatmap";
import type { Team } from "./types";

const LEAGUE_ID = "1000000000000000001";

function teamNames(): string[] {
  const [, body] = within(screen.getByRole("table")).getAllByRole("rowgroup");
  return within(body)
    .getAllByRole("link")
    .map((link) => link.textContent ?? "");
}

function header(name: string): HTMLElement {
  const button = screen.getByRole("button", { name });
  const cell = button.closest("th");
  if (!cell) throw new Error(`${name} isn't in a header cell`);
  return cell;
}

/** Three teams with hand-picked RB ranks, including a tie for 2nd. */
function tiedTeams(): Team[] {
  const rb = (rank: number, tied: boolean, score: number) => [
    makeGrade({ position: "RB", rank, tied, score, of: 3 }),
  ];
  return [
    makeTeam({
      roster_id: 1,
      power_rank: 1,
      team_name: "Alpha",
      grades: rb(2, true, 30),
    }),
    makeTeam({
      roster_id: 2,
      power_rank: 2,
      team_name: "Bravo",
      grades: rb(1, false, 41.2),
    }),
    makeTeam({
      roster_id: 3,
      power_rank: 3,
      team_name: "Charlie",
      grades: rb(2, true, 30),
    }),
  ];
}

describe("gradeLabel", () => {
  it("reads a starting group as points per week over replacement", () => {
    expect(gradeLabel(makeGrade({ rank: 2, of: 12, score: 41.2 }))).toBe(
      "RB: 41.2 pts/wk over replacement, 2nd of 12",
    );
  });

  it("says when the rank is shared", () => {
    expect(
      gradeLabel(makeGrade({ position: "QB", rank: 3, tied: true, score: 5 })),
    ).toBe("QB: 5.0 pts/wk over replacement, tied for 3rd of 12");
  });

  it("reads the bench as trade value", () => {
    expect(
      gradeLabel(makeGrade({ position: "BENCH", rank: 2, score: 64.2 })),
    ).toBe("Bench: 64.2 in trade value, 2nd of 12");
  });
});

describe("GradeHeatmap", () => {
  it("lists teams in power order with a column per group", () => {
    const { teams } = makeAnalysis(12);
    render(<GradeHeatmap teams={[...teams].reverse()} leagueId={LEAGUE_ID} />);

    expect(teamNames()).toEqual(teams.map((team) => team.team_name));
    expect(
      within(screen.getAllByRole("row")[0])
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Team", "QB", "RB", "WR", "TE", "Bench"]);
  });

  it("shows ranks as ordinals, with T- for a tie, and the score under each", () => {
    render(<GradeHeatmap teams={tiedTeams()} leagueId={LEAGUE_ID} />);

    const tied = screen.getAllByRole("cell", {
      name: "RB: 30.0 pts/wk over replacement, tied for 2nd of 3",
    });
    expect(tied).toHaveLength(2);
    expect(tied[0]).toHaveTextContent("T-2nd30.0");
    expect(
      screen.getByRole("cell", {
        name: "RB: 41.2 pts/wk over replacement, 1st of 3",
      }),
    ).toHaveTextContent("1st41.2");
  });

  it("gives each cell its meaning as a title too", () => {
    render(<GradeHeatmap teams={tiedTeams()} leagueId={LEAGUE_ID} />);

    expect(
      screen.getByTitle("RB: 41.2 pts/wk over replacement, 1st of 3"),
    ).toBeInTheDocument();
  });

  it("starts sorted by power rank", () => {
    render(<GradeHeatmap teams={tiedTeams()} leagueId={LEAGUE_ID} />);

    expect([
      header("Team").getAttribute("aria-sort"),
      header("RB").hasAttribute("aria-sort"),
    ]).toEqual(["ascending", false]);
  });

  it("sorts by a group's rank when its header is pressed, best first", () => {
    render(<GradeHeatmap teams={tiedTeams()} leagueId={LEAGUE_ID} />);

    fireEvent.click(screen.getByRole("button", { name: "RB" }));

    // Tied teams keep power order between them.
    expect(teamNames()).toEqual(["Bravo", "Alpha", "Charlie"]);
    expect([
      header("RB").getAttribute("aria-sort"),
      header("Team").hasAttribute("aria-sort"),
    ]).toEqual(["ascending", false]);
  });

  it("reverses the sort when the same header is pressed again", () => {
    render(<GradeHeatmap teams={tiedTeams()} leagueId={LEAGUE_ID} />);

    fireEvent.click(screen.getByRole("button", { name: "RB" }));
    fireEvent.click(screen.getByRole("button", { name: "RB" }));

    expect(teamNames()).toEqual(["Alpha", "Charlie", "Bravo"]);
    expect(header("RB")).toHaveAttribute("aria-sort", "descending");
  });

  it("goes back to power order from the Team header", () => {
    render(<GradeHeatmap teams={tiedTeams()} leagueId={LEAGUE_ID} />);

    fireEvent.click(screen.getByRole("button", { name: "RB" }));
    fireEvent.click(screen.getByRole("button", { name: "Team" }));

    expect(teamNames()).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("shades each cell by its z-score step", () => {
    const teams = [
      makeTeam({ grades: [makeGrade({ position: "QB", z: 1.4 })] }),
    ];
    render(<GradeHeatmap teams={teams} leagueId={LEAGUE_ID} />);

    const cell = screen.getByRole("cell", { name: /^QB:/ });
    expect([cell.dataset.heat, cell.style.backgroundColor]).toEqual([
      "3",
      "var(--color-heat-3)",
    ]);
  });

  it("marks a group the API didn't grade instead of inventing a rank", () => {
    render(
      <GradeHeatmap teams={[makeTeam({ grades: [] })]} leagueId={LEAGUE_ID} />,
    );

    expect(
      screen.getByRole("cell", { name: "TE: not graded" }),
    ).toBeInTheDocument();
  });

  it("links each row to its team page and marks the visitor's", () => {
    render(
      <GradeHeatmap
        teams={tiedTeams()}
        leagueId={LEAGUE_ID}
        ownerRosterId={2}
        owner="42"
      />,
    );

    expect(screen.getByRole("link", { name: "Bravo" })).toHaveAttribute(
      "href",
      `/leagues/${LEAGUE_ID}/teams/2?owner=42`,
    );
    const ownerRow = screen.getByRole("link", { name: "Bravo" }).closest("tr");
    expect(ownerRow).toHaveAttribute("data-owner", "true");
    expect(ownerRow).toHaveTextContent("You");
    expect(screen.getAllByText("You")).toHaveLength(1);
  });

  it("explains the ranks are out of this league's teams", () => {
    render(<GradeHeatmap teams={tiedTeams()} leagueId={LEAGUE_ID} />);

    expect(
      screen.getByText(/of 3: ranks are within this league only/),
    ).toBeVisible();
    expect(screen.getByRole("table")).toHaveAccessibleName(
      "Position group ranks within this league, of 3 teams",
    );
  });

  it("scrolls inside a focusable frame, never the page", () => {
    render(<GradeHeatmap teams={tiedTeams()} leagueId={LEAGUE_ID} />);

    const frame = screen.getByRole("region", { name: /Position group ranks/ });
    expect([frame.tabIndex, frame.className]).toEqual([
      0,
      expect.stringContaining("overflow-x-auto"),
    ]);
  });

  it("renders nothing for a league without teams", () => {
    const { container } = render(
      <GradeHeatmap teams={[]} leagueId={LEAGUE_ID} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
