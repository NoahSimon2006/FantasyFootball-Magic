import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makePlayerRef, makeSuggestion, makeTargets } from "./trade-fixtures";
import { TradeTargets, TradeTargetsHeading } from "./trade-targets";

const LEAGUE_ID = "1000000000000000001";

describe("TradeTargets", () => {
  it("names what each side gives and gets", () => {
    render(<TradeTargets targets={makeTargets()} leagueId={LEAGUE_ID} />);

    const row = screen.getAllByRole("listitem")[0];
    expect(row).toHaveTextContent("You giveRBTest Player 1-2");
    expect(row).toHaveTextContent("You getWRTest Player 2-4");
  });

  it("shows both lineup changes signed, per week", () => {
    render(<TradeTargets targets={makeTargets()} leagueId={LEAGUE_ID} />);

    expect(screen.getByText("Your lineup").nextSibling).toHaveTextContent(
      "+3.1 pts/wk",
    );
    expect(
      screen.getByText("Test User 2’s lineup").nextSibling,
    ).toHaveTextContent("+0.4 pts/wk");
  });

  it("lists the drivers as evidence", () => {
    render(<TradeTargets targets={makeTargets()} leagueId={LEAGUE_ID} />);

    expect(
      within(screen.getByRole("list", { name: "Why" })).getByText(
        "Test User 2 loses 1.4 value points to roster depth",
      ),
    ).toBeInTheDocument();
  });

  it("does not repeat the lineup deltas as a driver sentence", () => {
    render(<TradeTargets targets={makeTargets()} leagueId={LEAGUE_ID} />);

    expect(
      screen.queryByText("Your lineup gains 3.1 pts/week"),
    ).not.toBeInTheDocument();
  });

  it("links each suggestion to the calculator, prefilled", () => {
    render(
      <TradeTargets
        targets={makeTargets({
          roster_id: 3,
          suggestions: [
            makeSuggestion({
              partner_roster_id: 7,
              give: [
                makePlayerRef({ player_id: "110" }),
                makePlayerRef({ player_id: "111" }),
              ],
              get: [makePlayerRef({ player_id: "40" })],
            }),
          ],
        })}
        leagueId={LEAGUE_ID}
      />,
    );

    expect(
      screen.getByRole("link", { name: "Open in the calculator" }),
    ).toHaveAttribute(
      "href",
      `/calculator?league=${LEAGUE_ID}&a=3&b=7&give=110,111&get=40`,
    );
  });

  it("says how many trades were checked", () => {
    render(
      <TradeTargets
        targets={makeTargets({ searched: 1284 })}
        leagueId={LEAGUE_ID}
      />,
    );

    expect(screen.getByText(/Checked 1,284 trades/)).toBeInTheDocument();
  });

  it("explains an empty search, with the count", () => {
    render(
      <TradeTargets
        targets={makeTargets({ searched: 310, suggestions: [] })}
        leagueId={LEAGUE_ID}
      />,
    );

    expect(screen.getByText(/Checked 310 trades; none raises/)).toBeVisible();
  });
});

describe("TradeTargetsHeading", () => {
  it("says these are suggestions, not offers, and links the calculator", () => {
    render(<TradeTargetsHeading leagueId={LEAGUE_ID} rosterId={3} />);

    expect(screen.getByText(/model suggestions, not offers/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Trade calculator" }),
    ).toHaveAttribute("href", `/calculator?league=${LEAGUE_ID}&a=3`);
  });
});
