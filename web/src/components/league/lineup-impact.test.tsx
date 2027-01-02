import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  impactScale,
  LineupImpact,
  lineupMoves,
  positionChanges,
} from "./lineup-impact";
import { makeLineupImpact, makePlayerRef, makeSeat } from "./trade-fixtures";

describe("LineupImpact", () => {
  it("shows before and after per week with the signed change", () => {
    render(
      <LineupImpact
        impact={makeLineupImpact()}
        teamName="Test Team 1’s lineup"
      />,
    );

    expect(
      screen.getByRole("region", { name: "Test Team 1’s lineup" }),
    ).toHaveTextContent("118.4 → 121.5pts/wk+3.1");
  });

  it("draws each position's bar on the side of its sign, scaled to the largest", () => {
    render(
      <LineupImpact
        impact={makeLineupImpact({ by_position: { RB: -2.5, WR: 5 } })}
        teamName="Test Team 1’s lineup"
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
        teamName="Test Team 1’s lineup"
      />,
    );

    const changes = screen.getByRole("table", { name: /^Change by position/ });
    expect(within(changes).getByRole("row", { name: /^RB/ })).toHaveTextContent(
      "−2.4",
    );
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
        teamName="Test Team 1’s lineup"
      />,
    );

    expect(screen.getByText(/Must drop/).closest("p")).toHaveTextContent(
      "Must drop Test Player A (WR), Test Player B (TE) to make room.",
    );
  });
});

describe("starters before and after", () => {
  it("names who starts, who sits and who was traded away", () => {
    render(
      <LineupImpact
        impact={makeLineupImpact()}
        teamName="Your lineup"
        traded={["test-player-1-2", "test-player-2-4"]}
      />,
    );
    expect(
      screen.getByText(
        "Starts now: Test Player 1-5 and Test Player 2-4. Goes to the bench: Test Player 1-3. Traded out of the lineup: Test Player 1-2.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("row", { name: /^WR Test Player 1-3/ }),
    ).toHaveTextContent("WRTest Player 1-39.0 ptsTest Player 2-414.5 pts");
  });

  it("doesn't count a player who only changes spots", () => {
    expect(
      lineupMoves([
        makeSeat("RB", ["1", 10], ["2", 12]),
        makeSeat("FLEX", ["2", 12], ["1", 10]),
      ]),
    ).toEqual({ starts: [], stops: [] });
  });

  it("says a spot nobody can fill is empty", () => {
    render(
      <LineupImpact
        impact={makeLineupImpact({
          seats: [makeSeat("TE", ["1", 6], null)],
        })}
        teamName="Your lineup"
      />,
    );
    expect(screen.getByRole("row", { name: /^TE/ })).toHaveTextContent("Empty");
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
