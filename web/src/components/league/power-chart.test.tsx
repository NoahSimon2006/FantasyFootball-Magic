import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeAnalysis, makeTeam } from "./fixtures";
import { median } from "./format";
import { axisStart, PowerChart } from "./power-chart";

const LEAGUE_ID = "1000000000000000001";
const { teams } = makeAnalysis(12);

function renderChart(ownerRosterId: number | null = null) {
  // Shuffled on purpose: the chart sorts by power rank itself.
  const shuffled = [...teams].reverse();
  return render(
    <PowerChart
      teams={shuffled}
      leagueId={LEAGUE_ID}
      ownerRosterId={ownerRosterId}
      owner="42"
    />,
  );
}

function bodyRows(): HTMLElement[] {
  const [, body] = screen.getAllByRole("rowgroup");
  return within(body).getAllByRole("row");
}

describe("PowerChart", () => {
  it("lists teams in power-rank order, each linking to its team page", () => {
    renderChart();

    const links = bodyRows().map((row) => within(row).getByRole("link"));
    expect(links.map((link) => link.textContent)).toEqual(
      teams.map((team) => team.team_name),
    );
    expect(links[0]).toHaveAttribute(
      "href",
      `/leagues/${LEAGUE_ID}/teams/1?owner=42`,
    );
  });

  it("draws the league median as one line in every row, at the median's x", () => {
    renderChart();

    const points = teams.map((team) => team.lineup_points_per_week);
    const start = axisStart(Math.min(...points));
    const expected =
      ((median(points) - start) / (Math.max(...points) - start)) * 100;
    const lines = screen.getAllByTestId("median-line");
    expect(lines).toHaveLength(12);
    for (const line of lines) {
      expect(Number(line.getAttribute("x1"))).toBeCloseTo(expected, 6);
    }
  });

  it("marks the visitor's team with a solid bar and a You tag", () => {
    renderChart(3);

    const ownerRows = bodyRows().filter((row) => row.dataset.owner === "true");
    expect(ownerRows).toHaveLength(1);
    const [ownerRow] = ownerRows;
    expect(within(ownerRow).getByText("You")).toBeInTheDocument();
    expect(within(ownerRow).getByTestId("power-bar")).toHaveAttribute(
      "fill-opacity",
      "1",
    );
    const faded = screen
      .getAllByTestId("power-bar")
      .filter((bar) => bar.getAttribute("fill-opacity") === "0.2");
    expect(faded).toHaveLength(11);
  });

  it("says in the caption that the axis doesn't start at zero", () => {
    renderChart();

    expect(screen.getByRole("table")).toHaveAccessibleName(
      /The axis starts at 91, not zero/,
    );
  });

  it("gives the strongest team the full-length bar and shrinks down the ranks", () => {
    renderChart();

    const widths = screen
      .getAllByTestId("power-bar")
      .map((bar) => Number(bar.getAttribute("width")));
    expect(widths[0]).toBe(100);
    expect(widths).toEqual([...widths].sort((a, b) => b - a));
  });

  it("shows each team's points and record", () => {
    renderChart();

    const first = bodyRows()[0];
    expect(first).toHaveTextContent("126.0");
    expect(first).toHaveTextContent("Test User 1 · 6–0");
  });

  it("renders nothing for a league without teams", () => {
    const { container } = render(
      <PowerChart teams={[]} leagueId={LEAGUE_ID} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("keeps a single team's bar in its cell", () => {
    render(
      <PowerChart
        teams={[makeTeam({ lineup_points_per_week: 100 })]}
        leagueId={LEAGUE_ID}
      />,
    );

    const width = Number(screen.getByTestId("power-bar").getAttribute("width"));
    expect(width >= 0 && width <= 100).toBe(true);
  });
});

describe("axisStart", () => {
  it("starts about 5% under the weakest team, rounded down", () => {
    expect(axisStart(96.3)).toBe(91);
  });

  it("keeps zero for a league at zero or below", () => {
    expect([axisStart(0), axisStart(-4.5)]).toEqual([0, -4.5]);
  });
});
