import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeRosterPlayer } from "./fixtures";
import { formatShare, groupByPosition, RosterTable } from "./roster-table";
import type { RosterPlayer } from "./types";

const CAPTION = "Test Team 1 roster, grouped by position";

function player(
  id: string,
  position: string,
  overrides: Omit<Parameters<typeof makeRosterPlayer>[0], "player"> = {},
): RosterPlayer {
  return makeRosterPlayer({
    ...overrides,
    player: { player_id: id, name: `Test Player ${id}`, position },
  });
}

/** Each data row's cells, by player name. */
function cellsOf(name: string): (string | null)[] {
  const row = screen.getByRole("row", { name: new RegExp(name) });
  return within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
}

describe("groupByPosition", () => {
  it("orders QB, RB, WR, TE, K, DEF, then other positions, keeping order within a group", () => {
    const players = [
      player("1", "WR"),
      player("2", "DEF"),
      player("3", "RB"),
      player("4", "LB"),
      player("5", "WR"),
      player("6", "QB"),
      player("7", "K"),
      player("8", "DL"),
      player("9", "TE"),
    ];

    expect(
      groupByPosition(players).map(({ position, players: members }) => [
        position,
        members.map((member) => member.player.player_id),
      ]),
    ).toEqual([
      ["QB", ["6"]],
      ["RB", ["3"]],
      ["WR", ["1", "5"]],
      ["TE", ["9"]],
      ["K", ["7"]],
      ["DEF", ["2"]],
      ["DL", ["8"]],
      ["LB", ["4"]],
    ]);
  });
});

describe("formatShare", () => {
  it.each([
    { share: 0.909, text: "91%" },
    { share: 0, text: "0%" },
    { share: 1, text: "100%" },
    { share: 1.2, text: "100%" },
    { share: -0.1, text: "0%" },
  ])("shows $share as $text", ({ share, text }) => {
    expect(formatShare(share)).toBe(text);
  });
});

describe("RosterTable", () => {
  it("puts each position's players under a group heading", () => {
    render(
      <RosterTable
        caption={CAPTION}
        players={[player("1", "WR"), player("2", "RB"), player("3", "WR")]}
      />,
    );

    const groups = screen
      .getAllByRole("rowgroup")
      .slice(1) // the <thead>
      .map((group) =>
        within(group)
          .getAllByRole("row")
          .map((row) => row.textContent),
      );
    expect(groups.map((rows) => rows.length)).toEqual([2, 3]);
    expect(groups[0][0]).toBe("RB1");
    expect(groups[1][0]).toBe("WR2");
  });

  it("shows team, role this week, start share, lineup cost and value", () => {
    render(
      <RosterTable
        caption={CAPTION}
        players={[
          makeRosterPlayer({
            role: "starter",
            start_share: 0.8,
            lineup_cost: 6.25,
            player: {
              name: "Test Player A",
              position: "RB",
              team: "AAA",
              value: 74.42,
            },
          }),
        ]}
      />,
    );

    expect(cellsOf("Test Player A")).toEqual([
      "AAA",
      "Starter",
      "80%",
      "6.3",
      "74.4",
    ]);
  });

  it("shows a star benched this week (a bye) with the share of weeks he starts", () => {
    render(
      <RosterTable
        caption={CAPTION}
        players={[
          player("1", "WR", {
            role: "bench",
            start_share: 0.91,
            lineup_cost: 9.4,
          }),
        ]}
      />,
    );

    expect(cellsOf("Test Player 1").slice(1, 3)).toEqual(["Bench", "91%"]);
  });

  it("labels injured reserve players as reserve", () => {
    render(
      <RosterTable
        caption={CAPTION}
        players={[player("1", "RB", { role: "reserve", start_share: 0.3 })]}
      />,
    );

    expect(cellsOf("Test Player 1")[1]).toBe("Reserve");
  });

  it("mutes a player we don't value and says so instead of showing zeros", () => {
    render(
      <RosterTable
        caption={CAPTION}
        players={[
          player("1", "K", {
            valued: false,
            start_share: 0,
            lineup_cost: 0,
          }),
        ]}
      />,
    );

    expect(cellsOf("Test Player 1")).toEqual(["AAA", "not valued"]);
    expect(
      screen.getByRole("rowheader", { name: /Test Player 1/ }),
    ).toHaveClass("text-ink-muted");
  });

  it("shows a free agent's team as FA", () => {
    render(
      <RosterTable
        caption={CAPTION}
        players={[
          makeRosterPlayer({ player: { name: "Test Player F", team: null } }),
        ]}
      />,
    );

    expect(cellsOf("Test Player F")[0]).toBe("FA");
  });

  it("is a captioned table", () => {
    render(<RosterTable caption={CAPTION} players={[player("1", "QB")]} />);

    expect(screen.getByRole("table", { name: CAPTION })).toBeInTheDocument();
  });

  it("says the roster is empty instead of drawing an empty table", () => {
    render(<RosterTable caption={CAPTION} players={[]} />);

    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText("No players on this roster.")).toBeInTheDocument();
  });
});
