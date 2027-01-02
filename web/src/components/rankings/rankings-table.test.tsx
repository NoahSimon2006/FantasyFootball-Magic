import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makePlayerValue } from "./fixtures";
import { RankingsTable, valueShare } from "./rankings-table";

const CAPTION = "Ranked players for 12-team · Full PPR · 1QB, 1 to 2 of 312";

describe("RankingsTable", () => {
  it("lists each player with rank, position, name and team, projected points, and value", () => {
    render(
      <RankingsTable
        caption={CAPTION}
        players={[
          makePlayerValue({
            overall_rank: 7,
            name: "Bijan Robinson",
            position: "RB",
            team: "ATL",
            ros_points: 201.35,
            value: 74.42,
          }),
        ]}
      />,
    );

    const row = screen.getByRole("row", { name: /Bijan Robinson/ });
    expect(
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual([
      "7",
      "19.46 games, 202619.4 a game in 2026 (6 games)",
      "18.2opp.  against PIT",
      "201.4",
      "74.4",
    ]);
    expect(within(row).getByRole("rowheader")).toHaveTextContent(
      "RBBijan RobinsonATL",
    );
  });

  it("is a captioned table with a header for every column", () => {
    render(<RankingsTable caption={CAPTION} players={[makePlayerValue()]} />);

    const table = screen.getByRole("table", { name: CAPTION });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual([
      "Rank",
      "Player",
      "Scored per game",
      "Week 7 projected points",
      "Rest of season expected points",
      "Valuepts over replacement",
    ]);
  });

  it("scales each value bar to the top value on the page", () => {
    render(
      <RankingsTable
        caption={CAPTION}
        players={[
          makePlayerValue({ player_id: "a", value: 80 }),
          makePlayerValue({ player_id: "b", value: 20 }),
        ]}
      />,
    );

    expect(
      screen.getAllByTestId("value-bar").map((bar) => bar.style.width),
    ).toEqual(["100%", "25%"]);
  });

  it("shows “No projection” instead of a bare 0 value for an unprojected player", () => {
    render(
      <RankingsTable
        caption={CAPTION}
        players={[
          makePlayerValue({ value: 0, ros_points: 0, overall_rank: null }),
        ]}
      />,
    );

    expect(screen.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(
      [
        "—",
        "19.46 games, 202619.4 a game in 2026 (6 games)",
        "18.2opp.  against PIT",
        "No projection",
      ],
    );
  });

  it("marks a player without a team as a free agent", () => {
    render(
      <RankingsTable
        caption={CAPTION}
        players={[makePlayerValue({ position: "TE", team: null })]}
      />,
    );

    expect(screen.getByText("Free agent")).toBeInTheDocument();
  });

  it("shows a dash for a player the model doesn't rank", () => {
    render(
      <RankingsTable
        caption={CAPTION}
        players={[makePlayerValue({ overall_rank: null })]}
      />,
    );

    expect(screen.getAllByRole("cell")[0]).toHaveTextContent("—");
  });
});

describe("valueShare", () => {
  it.each([
    { value: 50, top: 100, share: 0.5 },
    { value: 0, top: 100, share: 0 },
    { value: 10, top: 0, share: 0 },
    { value: -5, top: 100, share: 0 },
    { value: 150, top: 100, share: 1 },
  ])("is $share for $value of $top", ({ value, top, share }) => {
    expect(valueShare(value, top)).toBe(share);
  });
});
