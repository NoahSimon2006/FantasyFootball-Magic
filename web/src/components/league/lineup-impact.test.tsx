import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { impactScale, LineupImpact, positionChanges } from "./lineup-impact";
import { makeLineupImpact, makePlayerRef } from "./trade-fixtures";

describe("LineupImpact", () => {
  it("shows before and after per week with the signed change", () => {
    render(<LineupImpact impact={makeLineupImpact()} teamName="Test Team 1" />);

    expect(
      screen.getByRole("region", { name: "Test Team 1 lineup" }),
    ).toHaveTextContent("118.4 → 121.5pts/wk+3.1");
  });

  it("draws each position's bar on the side of its sign, scaled to the largest", () => {
    render(
      <LineupImpact
        impact={makeLineupImpact({ by_position: { RB: -2.5, WR: 5 } })}
        teamName="Test Team 1"
      />,
    );

    expect(screen.getByTestId("bar-WR")).toHaveClass("left-1/2", "bg-rise");
    expect(screen.getByTestId("bar-WR").style.width).toBe("50%");
    expect(screen.getByTestId("bar-RB")).toHaveClass("right-1/2", "bg-fall");
    expect(screen.getByTestId("bar-RB").style.width).toBe("25%");
  });

  it("prints each position's change with its sign", () => {
    render(
      <LineupImpact
        impact={makeLineupImpact({ by_position: { RB: -2.4 } })}
        teamName="Test Team 1"
      />,
    );

    expect(screen.getByRole("row", { name: /RB/ })).toHaveTextContent("−2.4");
  });

  it("names every forced drop", () => {
    render(
      <LineupImpact
        impact={makeLineupImpact({
          dropped: [
            makePlayerRef({
              player_id: "1",
              name: "Test Player A",
              position: "WR",
            }),
            makePlayerRef({
              player_id: "2",
              name: "Test Player B",
              position: "TE",
            }),
          ],
        })}
        teamName="Test Team 1"
      />,
    );

    expect(screen.getByText(/Must drop/).closest("p")).toHaveTextContent(
      "Must drop Test Player A (WR), Test Player B (TE) to make room.",
    );
  });
});

describe("positionChanges", () => {
  it("orders QB, RB, WR, TE, then other slots", () => {
    expect(
      positionChanges({ FLEX: 1, TE: 2, QB: 3, WR: 4 }).map(([p]) => p),
    ).toEqual(["QB", "WR", "TE", "FLEX"]);
  });
});

describe("impactScale", () => {
  it("is the largest change of either team", () => {
    expect(
      impactScale(
        makeLineupImpact({ by_position: { RB: -2 } }),
        makeLineupImpact({ by_position: { WR: -6.5 } }),
      ),
    ).toBe(6.5);
  });
});
