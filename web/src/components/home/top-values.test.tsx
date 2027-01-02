import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  makePlayerValue,
  makeValuesResponse,
} from "@/components/rankings/fixtures";

import { TopValues, TopValuesSkeleton } from "./top-values";

const PLAYERS = Array.from({ length: 10 }, (_, index) =>
  makePlayerValue({
    player_id: `p${index + 1}`,
    name: `Player ${index + 1}`,
    overall_rank: index + 1,
    value: 100 - index * 5,
  }),
);

describe("TopValues", () => {
  it("lists ten players in rank order with their values", () => {
    render(
      <TopValues
        result={{ kind: "ok", data: makeValuesResponse({ players: PLAYERS }) }}
      />,
    );

    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows.slice(1).map((row) => row.textContent)).toEqual(
      PLAYERS.map(
        (player, index) =>
          `${index + 1}WR${player.name}CIN${player.value.toFixed(1)}`,
      ),
    );
  });

  it("states the format and snapshot date the values are for", () => {
    render(<TopValues result={{ kind: "ok", data: makeValuesResponse() }} />);

    expect(
      screen.getByText("12-team · Full PPR · 1QB. Values as of Oct 14, 2026."),
    ).toBeInTheDocument();
  });

  it("credits Sleeper next to the table", () => {
    render(<TopValues result={{ kind: "ok", data: makeValuesResponse() }} />);

    expect(screen.getByText("Data from Sleeper.")).toBeInTheDocument();
  });

  it("says when a player is a free agent", () => {
    const data = makeValuesResponse({
      players: [makePlayerValue({ team: null })],
    });

    render(<TopValues result={{ kind: "ok", data }} />);

    expect(screen.getByText("Free agent")).toBeInTheDocument();
  });

  it("says plainly when no projections are loaded yet", () => {
    render(<TopValues result={{ kind: "unavailable" }} />);

    expect(screen.getByRole("status")).toHaveTextContent("No values yet");
  });

  it("explains a failed load and offers a reload", () => {
    render(<TopValues result={{ kind: "error" }} />);

    expect([
      screen.getByRole("status").textContent,
      screen.getByRole("link", { name: "Reload the page" }),
    ]).toEqual([
      expect.stringContaining("Couldn’t load values"),
      expect.objectContaining({ href: expect.stringMatching(/\/$/) }),
    ]);
  });

  it("names the empty state when the API sends no players", () => {
    render(
      <TopValues
        result={{ kind: "ok", data: makeValuesResponse({ players: [] }) }}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent("No players valued");
  });

  it("keeps the section heading while loading", () => {
    render(<TopValuesSkeleton />);

    expect([
      screen.getByRole("heading", { name: "Top 10 by value" }),
      screen.getByRole("status"),
    ]).toEqual([expect.anything(), expect.anything()]);
  });
});
