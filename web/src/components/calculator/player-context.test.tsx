import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { describeReport, PlayerContextSection } from "./player-context";
import {
  makeAnswer,
  makeAvailability,
  makeEvaluation,
  makePlayerContext,
  makeReport,
} from "./test-factories";
import { TradeDetails } from "./trade-details";
import { TEAM_NAME } from "./trade-rules";

function renderDetails(evaluation: ReturnType<typeof makeEvaluation>) {
  render(
    <TradeDetails
      answered={{ ok: true, evaluation, impacts: null }}
      answer={makeAnswer()}
      voice={{ names: TEAM_NAME, yours: false }}
    />,
  );
}

function renderFacts(...contexts: ReturnType<typeof makePlayerContext>[]) {
  render(
    <PlayerContextSection
      evaluation={makeEvaluation({ player_context: contexts })}
    />,
  );
}

describe("describeReport", () => {
  it.each([
    [
      makeReport({
        injury: "Hamstring",
        practice_status: "did_not_participate",
        game_status: "Out",
      }),
      "Listed in week 17: Hamstring, did not practice, Out for the game",
    ],
    [
      makeReport({ non_injury_reason: "rest", practice_status: "full" }),
      "Listed in week 17: rest, not an injury, practiced in full",
    ],
    [
      makeReport({ non_injury_reason: "other" }),
      "Listed in week 17: a non-injury reason",
    ],
    [makeReport(), "Listed in week 17: no reason given"],
    [makeReport({ state: "not_listed" }), "Not on CIN's week 17 report"],
    [
      makeReport({ state: "no_report" }),
      "Nothing from CIN for week 17: not posted yet, or a bye",
    ],
    [makeReport({ state: "no_team" }), "No team, so no report"],
    [
      makeReport({ state: "no_data", week: null }),
      "No injury report for this season yet",
    ],
  ])("says exactly what the report does and doesn't say", (report, text) => {
    expect(describeReport(makeAvailability({ report }), "CIN")).toBe(text);
  });

  it("explains why a player on injured reserve is missing from the report", () => {
    const availability = makeAvailability({
      sleeper_status: "IR",
      report: makeReport({ state: "not_listed" }),
    });

    expect(describeReport(availability, "CIN")).toContain(
      "Players on injured reserve usually aren't.",
    );
  });
});

describe("PlayerContextSection", () => {
  it("puts each player's facts under the team that gives them away", () => {
    renderFacts(
      makePlayerContext({
        player_id: "9509",
        availability: makeAvailability({
          sleeper_status: "IR",
          sleeper_body_part: "Knee",
        }),
      }),
    );

    const teamA = screen.getByRole("region", { name: "Team A gives" });
    expect(
      within(teamA).getByText("Injured reserve (Knee)"),
    ).toBeInTheDocument();
  });

  it("shows usage as shares, with recent games and a team change", () => {
    renderFacts(
      makePlayerContext({
        usage: {
          season: 2026,
          through_week: 16,
          games: 14,
          teams: ["NYJ", "CIN"],
          targets: 90,
          target_share: 0.283,
          target_share_last_4: 0.31,
          carries: null,
          carry_share: null,
          carry_share_last_4: null,
        },
      }),
    );

    expect(
      screen.getByText(
        "28.3% over 14 games (NYJ, then CIN), 31.0% in the last 4",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Team carries")).not.toBeInTheDocument();
  });

  it("names a teammate with their season total and anything they are listed with", () => {
    renderFacts(
      makePlayerContext({
        supporting_cast: [
          {
            role: "starting_qb",
            player_id: "qb",
            name: "Test Passer",
            position: "QB",
            amount: 427,
            availability: makeAvailability({
              sleeper_status: "Questionable",
              report: makeReport({
                injury: "Ankle",
                practice_status: "limited",
              }),
            }),
          },
        ],
      }),
    );

    expect(screen.getByText("Starting QB")).toBeInTheDocument();
    expect(
      screen.getByText(
        "427 passes · Questionable; listed: Ankle, limited in practice",
      ),
    ).toBeInTheDocument();
  });

  it("never calls anyone healthy", () => {
    renderFacts(
      makePlayerContext({
        availability: makeAvailability({
          report: makeReport({ state: "not_listed" }),
        }),
      }),
    );

    const facts = screen.getByRole("region", { name: "Team B gives" });
    expect(facts).not.toHaveTextContent(/healthy/i);
  });

  it("says so when the API has no facts for one player, such as a defense", () => {
    renderFacts(makePlayerContext());

    expect(
      screen.getByText("No injury or usage facts for this player."),
    ).toBeInTheDocument();
  });

  it("credits both sources with their dates", () => {
    renderFacts(makePlayerContext());

    expect(screen.getByRole("link", { name: "nflverse" })).toBeInTheDocument();
    expect(
      screen.getByText(/published Jan 1, 2027.*Sleeper, as of Dec 31, 2026/),
    ).toBeInTheDocument();
  });

  it("is part of the full answer", () => {
    renderDetails(makeEvaluation({ player_context: [makePlayerContext()] }));

    expect(
      screen.getByRole("region", { name: "What to know about these players" }),
    ).toBeInTheDocument();
  });

  it("leaves out Sleeper's status in a replay, where nobody knows it", () => {
    renderFacts(
      makePlayerContext({
        availability: makeAvailability({ sleeper_as_of: null }),
      }),
    );
    expect(screen.queryByText("Roster status")).not.toBeInTheDocument();
    expect(screen.queryByText(/Roster status from/)).not.toBeInTheDocument();
  });

  it("is left out when there are no facts at all", () => {
    renderDetails(makeEvaluation());

    expect(
      screen.queryByText("What to know about these players"),
    ).not.toBeInTheDocument();
  });
});
