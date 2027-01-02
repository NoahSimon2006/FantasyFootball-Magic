import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  fakeApiClient,
  makePlayerContext,
} from "@/components/calculator/test-factories";

import { makeAnalysis, makeRosterPlayer, makeTeam } from "./fixtures";
import { initialSelection, LeagueTradeBuilder } from "./league-trade-builder";
import { makeLeagueTrade } from "./trade-fixtures";
import type { TradeQuery } from "./trade-href";

const LEAGUE_ID = "123";
const teams = makeAnalysis(4).teams;
const NO_QUERY = { give: [], get: [] };

function renderBuilder(
  initial: TradeQuery = { a: 1, b: 2, give: [], get: [] },
  trade = makeLeagueTrade(),
) {
  const fake = fakeApiClient(() => Response.json(trade));
  render(
    <LeagueTradeBuilder
      leagueId={LEAGUE_ID}
      teams={teams}
      initial={initial}
      client={fake.client}
    />,
  );
  return fake;
}

function rosterOf(name: string) {
  return screen.getByRole("group", { name: `${name} gives` });
}

describe("LeagueTradeBuilder", () => {
  it("posts both rosters and what each receives", async () => {
    const { requests } = renderBuilder();

    fireEvent.click(
      within(rosterOf("Test User 1")).getByRole("checkbox", {
        name: /Test Player 1-2/,
      }),
    );
    fireEvent.click(
      within(rosterOf("Test User 2")).getByRole("checkbox", {
        name: /Test Player 2-4/,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Evaluate trade" }));
    await screen.findByRole("heading", { name: "Too close to call" });

    expect(await requests[0]?.json()).toEqual({
      roster_a: 1,
      roster_b: 2,
      receives_a: ["test-player-2-4"],
      receives_b: ["test-player-1-2"],
    });
  });

  it("shows “No projection” for a rostered player the model can't value", () => {
    const [first] = teams;
    if (!first) throw new Error("fixture has no teams");
    render(
      <LeagueTradeBuilder
        leagueId={LEAGUE_ID}
        teams={[
          {
            ...first,
            players: [
              makeRosterPlayer({
                valued: false,
                player: { name: "Test Kicker", position: "K", value: 0 },
              }),
            ],
          },
        ]}
        initial={NO_QUERY}
      />,
    );

    expect(
      screen.getByRole("checkbox", { name: /Test Kicker.*No projection/ }),
    ).toBeInTheDocument();
  });

  it("shows the market verdict and both lineup deltas", async () => {
    renderBuilder({ a: 1, b: 2, give: ["test-player-1-2"], get: [] });

    fireEvent.click(screen.getByRole("button", { name: "Evaluate trade" }));

    expect(
      await screen.findByRole("heading", { name: "Too close to call" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Test User 1 lineup" }),
    ).toHaveTextContent("+3.1");
    expect(
      screen.getByRole("region", { name: "Test User 2 lineup" }),
    ).toHaveTextContent("Must drop Test Player 2-7 (WR)");
  });

  it("marks the result out of date when the selection changes", async () => {
    renderBuilder({ a: 1, b: 2, give: ["test-player-1-2"], get: [] });
    fireEvent.click(screen.getByRole("button", { name: "Evaluate trade" }));
    await screen.findByRole("heading", { name: "Too close to call" });

    fireEvent.click(
      within(rosterOf("Test User 1")).getByRole("checkbox", {
        name: /Test Player 1-3/,
      }),
    );

    expect(screen.getByText(/Out of date/)).toBeInTheDocument();
  });

  it("prefills the trade from the query string", () => {
    renderBuilder({
      a: 1,
      b: 2,
      give: ["test-player-1-2"],
      get: ["test-player-2-4"],
    });

    expect(
      within(rosterOf("Test User 2")).getByRole("checkbox", {
        name: /Test Player 2-4/,
      }),
    ).toBeChecked();
  });

  it("gives the two teams a segmented switch for phones", () => {
    renderBuilder();

    expect(
      within(screen.getByRole("group", { name: "Roster shown" })).getByRole(
        "button",
        { name: "Test User 1" },
      ),
    ).toHaveAttribute("aria-pressed", "true");
  });
});

describe("who the teams are", () => {
  /** Roster 2 wins, with every kind of reason that names a team. */
  function decidedTrade() {
    const trade = makeLeagueTrade();
    const [player] = trade.market.side_b.players;
    if (!player) throw new Error("fixture has no players");
    trade.market = {
      ...trade.market,
      verdict: "b",
      side_b: {
        ...trade.market.side_b,
        players: [player, { ...player, player_id: "test-player-1-3" }],
      },
      player_context: [makePlayerContext({ player_id: player.player_id })],
      drivers: [
        {
          kind: "value_gap",
          side: "b",
          amount: 20.4,
          label: "Team B gets 20.4 more value points",
        },
        {
          kind: "depth_adjustment",
          side: "b",
          amount: 1.4,
          label: "The 2 players Team B gets are discounted",
        },
        {
          kind: "lineup_change",
          side: "a",
          amount: 3.1,
          label: "Your lineup gains 3.1 pts/week",
        },
      ],
    };
    return trade;
  }

  async function evaluateDecided() {
    renderBuilder(
      { a: 1, b: 2, give: ["test-player-1-2"], get: [] },
      decidedTrade(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Evaluate trade" }));
    await screen.findByRole("heading", { name: "Test User 2 wins" });
  }

  it("calls the teams by username everywhere, never Team A or Team B", async () => {
    await evaluateDecided();

    expect(
      screen.getByText(/^Test User 2 gets 20.4 more value points/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^The 2 players Test User 2 gets are discounted/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Lineup · Test User 1 +3.1 pts/wk"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("table", { name: "Test User 1 gives" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Test User 2 wins by");
    expect(document.body).not.toHaveTextContent(/Team [AB]\b/);
  });

  it("keeps an old result's names when another partner is picked", async () => {
    await evaluateDecided();

    fireEvent.change(screen.getByRole("combobox", { name: "Trade partner" }), {
      target: { value: "3" },
    });

    expect(screen.getByText(/Out of date/)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Test User 2 wins" }),
    ).toBeInTheDocument();
  });
});

describe("the 10-player cap", () => {
  it("disables the rest of a side once 10 players are ticked", async () => {
    const big = makeTeam({
      roster_id: 1,
      manager: "Big Manager",
      players: Array.from({ length: 12 }, (_, i) =>
        makeRosterPlayer({
          player: { player_id: `big-${i}`, name: `Big Player ${i}` },
        }),
      ),
    });
    render(
      <LeagueTradeBuilder
        leagueId={LEAGUE_ID}
        teams={[big, teams[1]]}
        initial={{ a: 1, b: 2, ...NO_QUERY }}
        client={fakeApiClient(() => Response.json(makeLeagueTrade())).client}
      />,
    );

    const boxes = within(rosterOf("Big Manager")).getAllByRole("checkbox");
    for (const box of boxes.slice(0, 10)) fireEvent.click(box);

    expect(boxes[10]).toBeDisabled();
  });
});

describe("initialSelection", () => {
  it("drops players that aren't on the named rosters", () => {
    expect(
      initialSelection(teams, {
        a: 1,
        b: 2,
        give: ["test-player-1-2", "test-player-3-1"],
        get: ["test-player-1-1"],
      }),
    ).toEqual({ a: 1, b: 2, give: ["test-player-1-2"], get: [] });
  });

  it("starts from the first team and no partner without a query", () => {
    expect(initialSelection(teams, NO_QUERY)).toEqual({
      a: 1,
      b: null,
      give: [],
      get: [],
    });
  });
});
