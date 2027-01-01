import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OutcomeEstimate } from "./outcome-estimate";
import {
  makeEvaluation,
  makeOutcome,
  makeUnprojected,
  makeWorthlessSide,
} from "./test-factories";

function renderOutcome(
  outcome: Parameters<typeof makeOutcome>[0],
  evaluation: Parameters<typeof makeEvaluation>[0] = {},
) {
  render(
    <OutcomeEstimate
      evaluation={makeEvaluation({
        outcome_estimate: makeOutcome(outcome),
        ...evaluation,
      })}
    />,
  );
}

describe("OutcomeEstimate", () => {
  it("names the likelier side and its chance, labelled experimental", () => {
    renderOutcome({ win_probability_a: 0.63 });
    expect(
      screen.getByText("Team A is 63% likely to come out ahead"),
    ).toBeVisible();
    expect(screen.getByText("Experimental")).toBeVisible();
  });

  it("gives Team B's own chance when Team B is likelier", () => {
    renderOutcome({ win_probability_a: 0.3 });
    expect(
      screen.getByText("Team B is 70% likely to come out ahead"),
    ).toBeVisible();
  });

  it("names no winner when the chances are nearly even", () => {
    renderOutcome({ win_probability_a: 0.48 });
    expect(screen.getByText("Close to a coin flip")).toBeVisible();
    expect(screen.queryByText(/likely to come out ahead/)).toBeNull();
  });

  it("never claims certainty", () => {
    renderOutcome({ win_probability_a: 0.9999 });
    expect(
      screen.getByText("Team A is 99% likely to come out ahead"),
    ).toBeVisible();
  });

  it("says so when it disagrees with the verdict", () => {
    renderOutcome({ win_probability_a: 0.3 }, { verdict: "a" });
    expect(screen.getByText(/disagrees with the verdict above/)).toBeVisible();
  });

  it.each([
    ["it agrees", 0.7, "a"],
    ["it is a coin flip", 0.48, "a"],
    ["the verdict named no winner", 0.3, "even"],
  ] as const)("claims no disagreement when %s", (_, chance, verdict) => {
    renderOutcome({ win_probability_a: chance }, { verdict });
    expect(screen.queryByText(/disagrees/)).toBeNull();
  });

  it("warns that a player without a projection may be hurt", () => {
    renderOutcome(
      {},
      {
        side_a: makeWorthlessSide(
          makeUnprojected({ name: "Hurt Star", position: "WR" }),
        ),
      },
    );
    expect(screen.getByText(/no projection for Hurt Star/)).toBeVisible();
  });

  it("gives no such warning when everyone has a projection", () => {
    renderOutcome({});
    expect(screen.queryByText(/no projection for/)).toBeNull();
  });

  const NO_NUMBERS = {
    win_probability_a: null,
    expected_a: null,
    expected_b: null,
  };

  it("names the players it has no data on instead of guessing", () => {
    renderOutcome({
      ...NO_NUMBERS,
      state: "players_not_covered",
      missing_player_ids: ["9509"],
    });
    expect(screen.getByText(/doesn't cover Bijan Robinson/)).toBeVisible();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it("says when there are no predictions for the week", () => {
    renderOutcome({ ...NO_NUMBERS, state: "no_data", from_week: 17 });
    expect(screen.getByText(/no predictions for week 17/)).toBeVisible();
  });
});
