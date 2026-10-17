import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeAnalysis } from "./fixtures";
import { LeagueHeader } from "./league-header";

describe("LeagueHeader", () => {
  const analysis = makeAnalysis(12);

  it("titles the page with the league's name", () => {
    render(<LeagueHeader analysis={analysis} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Test League 1" }),
    ).toBeInTheDocument();
  });

  it("credits Sleeper next to the values date", () => {
    render(<LeagueHeader analysis={analysis} />);

    expect(screen.getByRole("link", { name: "Sleeper" })).toHaveAttribute(
      "href",
      "https://sleeper.com",
    );
    expect(screen.getByText("Oct 20, 2026")).toHaveAttribute(
      "datetime",
      "2026-10-20",
    );
  });

  it("shows the league's format", () => {
    render(<LeagueHeader analysis={analysis} />);

    expect(screen.getByRole("list", { name: "Format" })).toHaveTextContent(
      "12 teamsPPR1QB",
    );
  });

  it("says where the visitor's team stands, linking to it", () => {
    const team = analysis.teams[2];
    render(<LeagueHeader analysis={analysis} ownerTeam={team} owner="42" />);

    expect(
      screen.getByText(/is 3rd of 12 in projected points per week/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Test Team 3" })).toHaveAttribute(
      "href",
      "/leagues/1000000000000000001/teams/3?owner=42",
    );
  });

  it("leaves the team line out when the visitor's team is unknown", () => {
    render(<LeagueHeader analysis={analysis} />);

    expect(screen.queryByText(/Your team/)).not.toBeInTheDocument();
  });
});
