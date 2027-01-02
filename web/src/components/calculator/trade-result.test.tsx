import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  makeEvaluation,
  makePlayerValue,
  makeUnprojected,
  makeWorthlessSide,
} from "./test-factories";
import { TradeResult, verdictSummary } from "./trade-result";

/** What the API sends when neither side has any value: "even", all zeros. */
const WORTHLESS = makeEvaluation({
  side_a: makeWorthlessSide(makeUnprojected()),
  side_b: makeWorthlessSide(
    makePlayerValue({ value: 0, ros_points: 12.3, overall_rank: 300 }),
  ),
  verdict: "even",
  margin: 0,
  margin_share: 0,
  drivers: [
    { kind: "value_gap", side: null, amount: 0, label: "Nothing to compare" },
  ],
});

describe("TradeResult", () => {
  it.each([
    ["a", "Team A wins", "value points ahead"],
    ["b", "Team B wins", "value points ahead"],
    ["even", "Too close to call", "value points apart"],
  ] as const)(
    "shows verdict %s as “%s” with the margin in points and percent",
    (verdict, headline, marginLabel) => {
      render(
        <TradeResult
          evaluation={makeEvaluation({
            verdict,
            margin: 10.5,
            margin_share: 0.1736,
          })}
        />,
      );

      expect(
        screen.getByRole("heading", { level: 2, name: headline }),
      ).toBeInTheDocument();
      expect(screen.getByText("10.5")).toBeInTheDocument();
      expect(
        screen.getByText(`${marginLabel} · 17.4% of the larger side`),
      ).toBeInTheDocument();
    },
  );

  it("says in text what each team gets", () => {
    render(<TradeResult evaluation={makeEvaluation()} />);

    expect(screen.getByRole("figure")).toHaveTextContent(
      "Team A gets60.5 points",
    );
    expect(screen.getByRole("figure")).toHaveTextContent(
      "Team B gets50.0 points",
    );
  });

  it("shows a league trade's lineup changes, signed, and its forced drop", () => {
    render(
      <TradeResult
        evaluation={makeEvaluation({
          drivers: [
            {
              kind: "lineup_change",
              side: "a",
              amount: 3.1,
              label: "Your lineup gains 3.1 pts/week",
            },
            {
              kind: "lineup_change",
              side: "b",
              amount: -0.8,
              label: "Their lineup loses 0.8 pts/week",
            },
            {
              kind: "roster_drop",
              side: "b",
              amount: 0,
              label: "Team B would drop Test Player 2-7 to make room",
            },
          ],
        })}
      />,
    );

    const why = within(screen.getByRole("region", { name: "Why" }));
    expect(why.getByText("Lineup · Team A +3.1 pts/wk")).toBeInTheDocument();
    expect(why.getByText("Lineup · Team B −0.8 pts/wk")).toBeInTheDocument();
    expect(why.getByText("Roster drop · Team B")).toBeInTheDocument();
  });

  it("shows value gaps and depth discounts as different chips, with their reasons", () => {
    render(
      <TradeResult
        evaluation={makeEvaluation({
          side_b: {
            players: [
              makePlayerValue({ player_id: "1" }),
              makePlayerValue({ player_id: "2" }),
            ],
            raw_total: 54.2,
            adjusted_total: 50,
          },
          drivers: [
            {
              kind: "value_gap",
              side: "a",
              amount: 10.5,
              label: "Team A gets 10.5 more value points",
            },
            {
              kind: "depth_adjustment",
              side: "b",
              amount: 4.2,
              label: "The 2 players Team B gets are discounted by 4.2 points",
            },
          ],
        })}
      />,
    );

    const why = screen.getByRole("region", { name: "Why" });
    expect(within(why).getByText("Value gap 10.5")).toBeInTheDocument();
    expect(within(why).getByText("Depth discount −4.2")).toBeInTheDocument();
    expect(
      within(why).getByText(
        /^The 2 players Team B gets are discounted by 4.2 points/,
      ),
    ).toBeInTheDocument();
  });

  it("lists each side's players with projected points, value and rank, plus totals", () => {
    render(<TradeResult evaluation={makeEvaluation()} />);

    // side_a is what Team A receives, so its players are the ones Team B gives.
    const teamB = screen.getByRole("table", { name: "Team B gives" });
    const row = within(teamB).getByRole("row", { name: /Ja'Marr Chase/ });
    expect(row).toHaveTextContent("180.2");
    expect(row).toHaveTextContent("60.5");
    expect(row).toHaveTextContent("#3");
    expect(
      within(teamB).getByRole("row", { name: /Worth to Team A/ }),
    ).toHaveTextContent("60.5");
  });

  it("says there is nothing to compare when both sides total 0", () => {
    render(<TradeResult evaluation={WORTHLESS} />);

    expect(
      screen.getByRole("heading", { level: 2, name: "Nothing to compare" }),
    ).toBeInTheDocument();
    // No 50/50 balance bar, "0.0 points apart" or "Value gap 0.0": each reads as a fair trade.
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
    expect(screen.queryByText(/value points apart/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Value gap/)).not.toBeInTheDocument();
  });

  it("shows “No projection” for an unprojected player but 0.0 for a projected one", () => {
    render(<TradeResult evaluation={WORTHLESS} />);

    const unprojected = screen.getByRole("row", { name: /Denver Broncos/ });
    expect(unprojected).toHaveTextContent("No projection");
    expect(unprojected).not.toHaveTextContent("0.0");
    const projected = screen.getByRole("row", { name: /Ja'Marr Chase/ });
    expect(projected).toHaveTextContent("18.2opp. against PIT12.30.0");
  });

  it("explains the method in plain English and dates the snapshot", () => {
    render(<TradeResult evaluation={makeEvaluation()} />);

    expect(
      screen.getByText(
        /mixes projections with what the player has really scored/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Oct 14, 2026")).toHaveAttribute(
      "dateTime",
      "2026-10-14",
    );
  });
});

describe("verdictSummary", () => {
  it("announces that there is nothing to compare, not a close call", () => {
    expect(verdictSummary(WORTHLESS)).toBe(
      "Nothing to compare: neither side has any trade value.",
    );
  });

  it("reads a win and a draw as one sentence each", () => {
    expect(verdictSummary(makeEvaluation({ verdict: "b", margin: 3 }))).toBe(
      "Team B wins by 3.0 value points.",
    );
    expect(
      verdictSummary(makeEvaluation({ verdict: "even", margin: 1.25 })),
    ).toBe("Too close to call: the sides are 1.3 value points apart.");
  });
});
