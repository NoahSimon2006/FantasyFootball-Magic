import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeLeagueTrade } from "@/components/league/trade-fixtures";

import {
  makeAnswer,
  makeAvailability,
  makeEvaluation,
  makePlayerContext,
  makePlayerValue,
  makeUnprojected,
} from "./test-factories";
import { TradeDetails } from "./trade-details";

function renderDetails({
  evaluation = makeEvaluation(),
  answer = makeAnswer(),
  synced = false,
}: {
  evaluation?: ReturnType<typeof makeEvaluation>;
  answer?: ReturnType<typeof makeAnswer>;
  synced?: boolean;
} = {}) {
  const trade = makeLeagueTrade();
  render(
    <TradeDetails
      answered={{
        ok: true,
        evaluation,
        impacts: synced ? { a: trade.lineup_a, b: trade.lineup_b } : null,
      }}
      answer={answer}
      voice={{
        names: { a: "Test User 1", b: "Test User 2" },
        yours: synced,
      }}
      syncOffer={synced ? undefined : <p>Sync to see lineups</p>}
    />,
  );
}

describe("TradeDetails", () => {
  it("leads with a yes or no and the reason", () => {
    renderDetails({ synced: true });
    expect(
      screen.getByRole("article", { name: "Yes, make this trade" }),
    ).toHaveTextContent(
      "You win on value, and your starting lineup gets 3.1 points a week better.",
    );
  });

  it("shows both lineups before and after when a league is synced", () => {
    renderDetails({ synced: true });
    expect(
      within(screen.getByRole("region", { name: "Your lineup" })).getByRole(
        "table",
        { name: /^Starters/ },
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Test User 2’s lineup" }),
    ).toHaveTextContent("Must drop Test Player 2-7");
  });

  it("offers a sync in place of lineups without a league", () => {
    renderDetails();
    expect(screen.getByText("Sync to see lineups")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /lineup/ })).toBeNull();
  });

  it("warns about an injured player in the trade", () => {
    renderDetails({
      evaluation: makeEvaluation({
        player_context: [
          makePlayerContext({
            availability: makeAvailability({
              sleeper_status: "Questionable",
              sleeper_body_part: "Ankle",
            }),
          }),
        ],
      }),
    });
    expect(
      screen.getByText("Ja'Marr Chase is listed as: Questionable (Ankle)."),
    ).toBeInTheDocument();
  });

  it("lists each side's players with the values the arrow used", () => {
    renderDetails();
    // side_a is what Team A receives, so its players are the ones Team B gives.
    const table = screen.getByRole("table", { name: "Test User 2 gives" });
    expect(
      within(table).getByRole("row", { name: /Ja'Marr Chase/ }),
    ).toHaveTextContent(/180\.2\s*52\.4$/);
    expect(
      within(table).getByRole("row", { name: /Worth to Test User 1/ }),
    ).toHaveTextContent("52.4");
    expect(within(table).queryByText("Added up")).toBeNull();
  });

  it("shows both totals when extra players were marked down", () => {
    renderDetails({
      evaluation: makeEvaluation({
        side_a: {
          players: [
            makePlayerValue(),
            makePlayerValue({ player_id: "2", name: "Second Player" }),
          ],
          raw_total: 50,
          adjusted_total: 47,
        },
      }),
      answer: makeAnswer({
        method: "backup",
        confidence: null,
        backup_reason: "week_not_covered",
        value_a: 47,
        players: [
          { player_id: "7564", value: 30 },
          { player_id: "2", value: 20 },
          { player_id: "9509", value: 38.1 },
        ],
      }),
    });
    expect(screen.getByRole("row", { name: /Added up/ })).toHaveTextContent(
      "50.0",
    );
  });

  it("says “No projection” instead of 0 for a player nobody projected", () => {
    renderDetails({
      evaluation: makeEvaluation({
        side_a: {
          players: [makeUnprojected()],
          raw_total: 0,
          adjusted_total: 0,
        },
      }),
    });
    expect(
      screen.getByRole("row", { name: /Denver Broncos/ }),
    ).toHaveTextContent("No projection");
    expect(
      screen.getByText(/means nobody has projected that player/),
    ).toBeInTheDocument();
  });

  it("explains the method that answered, the weeks and the date", () => {
    renderDetails();
    const method = screen.getByText(/our trained model expects/);
    expect(method).toHaveTextContent("Covers weeks 7 to 16 of 2026.");
    expect(screen.getByText("Oct 14, 2026")).toHaveAttribute(
      "dateTime",
      "2026-10-14",
    );
  });
});
