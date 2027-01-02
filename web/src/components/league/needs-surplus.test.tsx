import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeGrade, makeRosterPlayer, makeTeam } from "./fixtures";
import { NeedsSurplus, resolveNeeds, resolveSurplus } from "./needs-surplus";

const ROSTER = [
  makeRosterPlayer({
    player: {
      player_id: "p1",
      name: "Test Player 1",
      position: "WR",
      team: "AAA",
      value: 42,
    },
    role: "bench",
    start_share: 0.1,
  }),
  makeRosterPlayer({
    player: {
      player_id: "p2",
      name: "Test Player 2",
      position: "RB",
      team: null,
      value: 30.55,
    },
    start_share: 0.6,
  }),
];

function listItems(name: string): (string | null)[] {
  return within(screen.getByRole("list", { name }))
    .getAllByRole("listitem")
    .map((item) => item.textContent);
}

describe("resolveSurplus", () => {
  it("turns surplus ids into this roster's players, in the API's order", () => {
    const team = makeTeam({ players: ROSTER, surplus: ["p2", "p1"] });

    expect(resolveSurplus(team).map((entry) => entry.player.name)).toEqual([
      "Test Player 2",
      "Test Player 1",
    ]);
  });

  it("skips an id that isn't on the roster", () => {
    const team = makeTeam({ players: ROSTER, surplus: ["p1", "gone"] });

    expect(resolveSurplus(team).map((entry) => entry.player.player_id)).toEqual(
      ["p1"],
    );
  });
});

describe("resolveNeeds", () => {
  it("pairs each needed position with the team's grade there, keeping the API's order", () => {
    const te = makeGrade({ position: "TE", rank: 11 });
    const team = makeTeam({ needs: ["TE", "QB"], grades: [te] });

    expect(resolveNeeds(team)).toEqual([
      { position: "TE", grade: te },
      { position: "QB", grade: undefined },
    ]);
  });
});

describe("NeedsSurplus", () => {
  it("lists needs best upgrade first with the team's rank at each", () => {
    const team = makeTeam({
      needs: ["TE", "RB"],
      grades: [
        makeGrade({ position: "RB", rank: 7, of: 12 }),
        makeGrade({ position: "TE", rank: 11, of: 12 }),
      ],
    });
    render(<NeedsSurplus team={team} />);

    expect(listItems("Needs")).toEqual([
      "TE11th of 12 in the league",
      "RB7th of 12 in the league",
    ]);
  });

  it("lists surplus players by name with position, team, value and start share", () => {
    const team = makeTeam({ players: ROSTER, surplus: ["p1", "p2"] });
    render(<NeedsSurplus team={team} />);

    expect(listItems("Surplus")).toEqual([
      "WRTest Player 1AAAvalue 42.0starts 10%",
      "RBTest Player 2Free agentvalue 30.6starts 60%",
    ]);
  });

  it("says so when there are no needs and no surplus", () => {
    render(
      <NeedsSurplus
        team={makeTeam({ needs: [], surplus: [], players: ROSTER })}
      />,
    );

    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByText(/No clear need/)).toBeInTheDocument();
    expect(
      screen.getByText(/Nobody on this roster is worth clearly more/),
    ).toBeInTheDocument();
  });

  it("treats surplus ids that match no player as no surplus", () => {
    render(
      <NeedsSurplus team={makeTeam({ surplus: ["WR"], players: ROSTER })} />,
    );

    expect(
      screen.queryByRole("list", { name: "Surplus" }),
    ).not.toBeInTheDocument();
  });
});
