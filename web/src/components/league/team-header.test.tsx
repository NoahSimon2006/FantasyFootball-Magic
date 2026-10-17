import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeAnalysis, makeTeam } from "./fixtures";
import { formatRecord, powerRankLabel, TeamHeader } from "./team-header";

/** The stats list as "label: value" pairs, in order. */
function stats(): string[] {
  return screen
    .getAllByRole("term")
    .map(
      (term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`,
    );
}

describe("TeamHeader", () => {
  it("names the team, its manager and the league", () => {
    const analysis = makeAnalysis(12);
    render(<TeamHeader analysis={analysis} team={analysis.teams[2]} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Test Team 3" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Test User 3")).toBeInTheDocument();
    expect(screen.getByText(/Test League 1/)).toBeInTheDocument();
  });

  it("falls back to the manager's name when the team has no name", () => {
    const team = makeTeam({ team_name: null, manager: "Test User 9" });
    render(
      <TeamHeader analysis={makeAnalysis(1, { teams: [team] })} team={team} />,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Test User 9" }),
    ).toBeInTheDocument();
  });

  it("shows power rank, record, lineup points per week and value-weighted age", () => {
    const analysis = makeAnalysis(12);
    const team = { ...analysis.teams[2], value_weighted_age: 25.64 };
    render(<TeamHeader analysis={analysis} team={team} />);

    expect(stats()).toEqual([
      "Power rank: 3rd of 12",
      "Record: 5–1",
      "Lineup pts/wk: 120.6",
      "Value-weighted age: 25.6",
    ]);
  });

  it("shows a dash when no valued player has an age", () => {
    const team = makeTeam({ value_weighted_age: null });
    render(
      <TeamHeader analysis={makeAnalysis(1, { teams: [team] })} team={team} />,
    );

    expect(stats()).toContain("Value-weighted age: —");
  });

  it("links back to the league page and credits Sleeper with the values date", () => {
    const analysis = makeAnalysis(12);
    render(<TeamHeader analysis={analysis} team={analysis.teams[0]} />);

    expect(
      screen.getByRole("link", { name: "Back to league" }),
    ).toHaveAttribute("href", "/leagues/1000000000000000001");
    expect(screen.getByRole("link", { name: "Sleeper" })).toHaveAttribute(
      "href",
      "https://sleeper.com",
    );
    expect(screen.getByText(/Values as of/)).toHaveTextContent(
      "Values as of Oct 20, 2026 · projections for weeks 7–17 · Data from Sleeper",
    );
  });
});

describe("powerRankLabel", () => {
  it("marks a rank another team shares as tied", () => {
    const teams = [
      makeTeam({ roster_id: 1, power_rank: 1 }),
      makeTeam({ roster_id: 2, power_rank: 2 }),
      makeTeam({ roster_id: 3, power_rank: 2 }),
    ];

    expect(powerRankLabel(teams[0], teams)).toBe("1st of 3");
    expect(powerRankLabel(teams[1], teams)).toBe("T-2nd of 3");
  });
});

describe("formatRecord", () => {
  it("adds ties only when there are some", () => {
    expect(formatRecord({ wins: 4, losses: 2, ties: 0 })).toBe("4–2");
    expect(formatRecord({ wins: 4, losses: 1, ties: 1 })).toBe("4–1–1");
  });
});
