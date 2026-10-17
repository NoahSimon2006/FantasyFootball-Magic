import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeAnalysis, makeGrade, makeTeam } from "./fixtures";
import { PositionStrip, rankLabel, stripRow } from "./position-strip";
import type { Team } from "./types";

/** Three teams whose RB scores are 0, 5 and 10 (median 5); team 2 is "this team". */
function threeTeams(): Team[] {
  return [0, 5, 10].map((score, i) =>
    makeTeam({
      roster_id: i + 1,
      manager: `Test User ${i + 1}`,
      grades: [
        makeGrade({
          position: "RB",
          score,
          rank: 3 - i,
          of: 3,
          league_median: 5,
        }),
      ],
    }),
  );
}

/** The <li> of one position's strip. */
function stripFor(position: string): HTMLElement {
  const row = screen
    .getAllByRole("listitem")
    .find((item) => item.textContent?.startsWith(position));
  if (!row) throw new Error(`no ${position} strip`);
  return row;
}

describe("stripRow", () => {
  it("places every team on a scale from the league's lowest score to its highest", () => {
    const row = stripRow(threeTeams(), 2, "RB");

    expect(row?.others.map((dot) => [dot.rosterId, dot.x])).toEqual([
      [1, 0],
      [3, 100],
    ]);
    expect(row?.team.x).toBe(50);
    expect(row?.medianX).toBe(50);
  });

  it("is undefined when the team has no grade for the group", () => {
    expect(stripRow(threeTeams(), 2, "QB")).toBeUndefined();
  });

  it("centres every dot when the whole league ties", () => {
    const teams = threeTeams().map((team) => ({
      ...team,
      grades: [makeGrade({ position: "RB", score: 4, league_median: 4 })],
    }));

    const row = stripRow(teams, 1, "RB");
    expect([row?.team.x, ...(row?.others.map((dot) => dot.x) ?? [])]).toEqual([
      50, 50, 50,
    ]);
  });
});

describe("PositionStrip", () => {
  it("draws one strip per starting group with its rank as text", () => {
    const { teams } = makeAnalysis(12);
    render(<PositionStrip teams={teams} rosterId={1} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    const team = teams[0];
    for (const [index, position] of ["QB", "RB", "WR", "TE"].entries()) {
      const grade = team.grades.find((g) => g.position === position);
      expect(rows[index]).toHaveTextContent(
        `${position}${grade ? rankLabel(grade) : ""}`,
      );
    }
  });

  it("scales the dots and highlights this team with its value", () => {
    render(<PositionStrip teams={threeTeams()} rosterId={2} />);

    const strip = stripFor("RB");
    const others = within(strip).getAllByTestId("team-dot");
    expect(others.map((dot) => dot.getAttribute("cx"))).toEqual(["0%", "100%"]);
    expect(others.map((dot) => dot.getAttribute("r"))).toEqual(["3", "3"]);

    const mine = within(strip).getByTestId("this-team-dot");
    expect(mine.getAttribute("cx")).toBe("50%");
    expect(mine.getAttribute("r")).toBe("5");
    // The first text in the strip is this team's value, printed over its dot.
    const value = strip.querySelector("svg > text");
    expect([value?.getAttribute("x"), value?.textContent]).toEqual([
      "50%",
      "5.0",
    ]);
  });

  it("marks the league median with a tick", () => {
    render(<PositionStrip teams={threeTeams()} rosterId={2} />);

    const tick = within(stripFor("RB")).getByTestId("median-tick");
    expect(tick.getAttribute("x1")).toBe("50%");
    expect(tick).toHaveTextContent("League median: 5.0");
  });

  it("names each team's manager in its dot's title", () => {
    render(<PositionStrip teams={threeTeams()} rosterId={2} />);

    const titles = Array.from(
      stripFor("RB").querySelectorAll("circle > title"),
      (title) => title.textContent,
    );
    expect(titles).toEqual([
      "Test User 1: 0.0",
      "Test User 3: 10.0",
      "Test User 2: 5.0",
    ]);
  });

  it("describes each strip in words for screen readers", () => {
    render(<PositionStrip teams={threeTeams()} rosterId={2} />);

    expect(
      screen.getByRole("img", {
        name: "RB: Test User 2 5.0 pts/wk over replacement, 2nd of 3. League median 5.0; league range 0.0 to 10.0.",
      }),
    ).toBeInTheDocument();
  });

  it("shows the bench as a trade-value line, not a strip", () => {
    const teams = threeTeams().map((team) => ({
      ...team,
      grades: [
        ...team.grades,
        makeGrade({
          position: "BENCH",
          score: 58.3,
          rank: 4,
          of: 12,
          league_median: 52,
        }),
      ],
    }));
    render(<PositionStrip teams={teams} rosterId={2} />);

    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText(/trade value,/)).toHaveTextContent(
      "Bench 58.3 trade value, 4th of 12 (league median 52.0)",
    );
  });

  it("says so when the team has no position grades", () => {
    const team = makeTeam({ grades: [] });
    render(<PositionStrip teams={[team]} rosterId={team.roster_id} />);

    expect(
      screen.getByText("No position grades for this team yet."),
    ).toBeInTheDocument();
  });
});
