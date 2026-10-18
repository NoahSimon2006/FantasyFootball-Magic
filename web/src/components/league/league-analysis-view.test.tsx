import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeAnalysis, makeNotice } from "./fixtures";
import { LeagueAnalysisView } from "./league-analysis-view";

const LEAGUE_ID = "1000000000000000001";

describe("LeagueAnalysisView", () => {
  it("shows the header, notes, power chart and heatmap, in that order", () => {
    render(
      <LeagueAnalysisView
        result={{
          kind: "ok",
          data: makeAnalysis(12, { notices: [makeNotice()] }),
        }}
        leagueId={LEAGUE_ID}
        owner={null}
      />,
    );

    expect(
      screen.getAllByRole("heading").map((heading) => heading.textContent),
    ).toEqual([
      "Test League 1",
      "Notes on this league",
      "Power rankings",
      "Position groups",
      "Where each team’s trade value sits",
    ]);
  });

  it("marks the visitor's team in the header, the chart and the heatmap", () => {
    render(
      <LeagueAnalysisView
        result={{ kind: "ok", data: makeAnalysis(12) }}
        leagueId={LEAGUE_ID}
        owner="test-user-4"
      />,
    );

    expect(screen.getByText(/is 4th of 12/)).toBeInTheDocument();
    expect(screen.getAllByText("You")).toHaveLength(2);
  });

  it("marks no team when the owner isn't in this league", () => {
    render(
      <LeagueAnalysisView
        result={{ kind: "ok", data: makeAnalysis(12) }}
        leagueId={LEAGUE_ID}
        owner="999"
      />,
    );

    expect(screen.queryByText("You")).not.toBeInTheDocument();
  });

  it("says so when the league has no teams", () => {
    render(
      <LeagueAnalysisView
        result={{ kind: "ok", data: makeAnalysis(12, { teams: [] }) }}
        leagueId={LEAGUE_ID}
        owner={null}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "No teams to rank" }),
    ).toBeInTheDocument();
  });

  it("keeps a page heading over a failure, with a way back", () => {
    render(
      <LeagueAnalysisView
        result={{ kind: "error", status: 409, code: "LEAGUE_NOT_DRAFTED" }}
        leagueId={LEAGUE_ID}
        owner="42"
      />,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "League analysis" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "This league hasn’t drafted yet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to your leagues" }),
    ).toBeInTheDocument();
  });

  it("retries the same league and owner when Sleeper is down", () => {
    render(
      <LeagueAnalysisView
        result={{ kind: "error", status: 503, code: "SLEEPER_UNAVAILABLE" }}
        leagueId={LEAGUE_ID}
        owner="42"
      />,
    );

    expect(screen.getByRole("link", { name: "Retry" })).toHaveAttribute(
      "href",
      `/leagues/${LEAGUE_ID}?owner=42`,
    );
  });
});
