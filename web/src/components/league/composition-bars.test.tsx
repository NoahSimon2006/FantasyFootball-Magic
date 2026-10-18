import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CompositionBars, compositionShares } from "./composition-bars";
import { makeRosterPlayer, makeTeam } from "./fixtures";

const roster = [
  makeRosterPlayer({ player: { player_id: "1", position: "QB", value: 20 } }),
  makeRosterPlayer({ player: { player_id: "2", position: "RB", value: 30 } }),
  makeRosterPlayer({ player: { player_id: "3", position: "RB", value: 10 } }),
  makeRosterPlayer({ player: { player_id: "4", position: "WR", value: 35 } }),
  makeRosterPlayer({ player: { player_id: "5", position: "TE", value: 5 } }),
  makeRosterPlayer({ player: { player_id: "6", position: "K", value: 9 } }),
];

describe("compositionShares", () => {
  it("gives each position's share of the QB+RB+WR+TE value", () => {
    expect(
      compositionShares(roster).map(({ position, share }) => [position, share]),
    ).toEqual([
      ["QB", 0.2],
      ["RB", 0.4],
      ["WR", 0.35],
      ["TE", 0.05],
    ]);
  });

  it("is all zeros for a roster without value", () => {
    expect(compositionShares([]).every((s) => s.share === 0)).toBe(true);
  });
});

describe("CompositionBars", () => {
  it("draws each segment as wide as its share", () => {
    const { container } = render(
      <CompositionBars
        teams={[makeTeam({ players: roster })]}
        leagueId="1"
        owner={null}
      />,
    );

    const widths = [...container.querySelectorAll("[data-position]")].map(
      (el) => [
        el.getAttribute("data-position"),
        (el as HTMLElement).style.width,
      ],
    );
    expect(widths).toEqual([
      ["QB", "20%"],
      ["RB", "40%"],
      ["WR", "35%"],
      ["TE", "5%"],
    ]);
  });

  it("puts letters only in segments wide enough for them", () => {
    const { container } = render(
      <CompositionBars
        teams={[makeTeam({ players: roster })]}
        leagueId="1"
        owner={null}
      />,
    );

    expect(container.querySelector('[data-position="TE"]')?.textContent).toBe(
      "",
    );
  });

  it("describes each bar in text", () => {
    render(
      <CompositionBars
        teams={[makeTeam({ players: roster })]}
        leagueId="1"
        owner={null}
      />,
    );

    expect(
      screen.getByRole("img", { name: "QB 20%, RB 40%, WR 35%, TE 5%" }),
    ).toBeInTheDocument();
  });
});
