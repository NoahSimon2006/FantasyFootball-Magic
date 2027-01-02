import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeAnalysis } from "@/components/league/fixtures";
import {
  makeLineupImpact,
  makeRankChange,
} from "@/components/league/trade-fixtures";

import { rankStep, TeamComparison } from "./team-comparison";

const { teams } = makeAnalysis(12);

function row(label: string) {
  return screen.getByRole("row", { name: new RegExp(`\\b${label}\\b`) });
}

describe("rankStep", () => {
  it("runs from the top of the league to the bottom, neutral in the middle", () => {
    expect([1, 6, 7, 12].map((rank) => rankStep(rank, 12))).toEqual(
      [3, 0, 0, -3].map((step) => expect.closeTo(step)),
    );
    expect(rankStep(1, 1)).toBe(0);
  });
});

describe("TeamComparison", () => {
  it("lists both teams' ranks, overall and for every group", () => {
    render(<TeamComparison teams={teams} a={teams[0]} b={teams[2]} yours />);
    expect(
      screen.getByRole("columnheader", { name: /Test User 1/ }),
    ).toHaveTextContent("You");
    expect(row("Overall")).toHaveTextContent("1stOverall3rd");
    for (const label of ["QB", "RB", "WR", "TE", "Bench"]) {
      expect(within(row(label)).getAllByRole("cell")).toHaveLength(2);
    }
  });

  it("calls nobody you when the left team isn't the visitor's", () => {
    render(
      <TeamComparison teams={teams} a={teams[0]} b={teams[2]} yours={false} />,
    );
    expect(
      screen.getByRole("columnheader", { name: /Test User 1/ }),
    ).not.toHaveTextContent("You");
  });

  it("marks an overall rank two teams share as tied", () => {
    const tied = teams.map((team) =>
      team.power_rank === 2 ? { ...team, power_rank: 1 } : team,
    );
    render(<TeamComparison teams={tied} a={tied[0]} b={tied[2]} yours />);
    expect(row("Overall")).toHaveTextContent("T-1stOverall3rd");
  });

  it("shows where the trade moves a team, and leaves an unmoved rank alone", () => {
    render(
      <TeamComparison
        teams={teams}
        a={teams[0]}
        b={teams[1]}
        yours
        impactA={makeLineupImpact()}
        impactB={makeLineupImpact({
          ranks: [makeRankChange({ before: 4, after: 4 })],
        })}
      />,
    );
    const [mine, theirs] = within(row("Overall")).getAllByRole("cell");
    expect(mine).toHaveTextContent("5th → before the trade, 3rd after it");
    expect(theirs).toHaveTextContent(/^4th$/);
  });
});
