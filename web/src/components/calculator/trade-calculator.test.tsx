import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_FORMAT } from "@/lib/league-format";

import { SEARCH_DEBOUNCE_MS } from "./player-search";
import {
  apiErrorResponse,
  fakeApiClient,
  makeAnswer,
  makeEvaluation,
  makePlayer,
} from "./test-factories";
import { TradeCalculator, type SharedTrade } from "./trade-calculator";

const CHASE = makePlayer();
const BIJAN = makePlayer({
  player_id: "9509",
  name: "Bijan Robinson",
  position: "RB",
  team: "ATL",
});
const JEFFERSON = makePlayer({
  player_id: "6794",
  name: "Justin Jefferson",
  team: "MIN",
});

/**
 * A fake API: player search matches names from a small pool, and the trade evaluation
 * answers with `evaluate(request)`.
 */
function renderCalculator(
  evaluate: (request: Request) => Response | Promise<Response>,
  shared: SharedTrade | null = null,
) {
  const api = fakeApiClient((request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/players") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      return Response.json({
        players: [CHASE, BIJAN, JEFFERSON].filter((player) =>
          player.name.toLowerCase().includes(q),
        ),
      });
    }
    if (url.pathname === "/api/v1/trades/replay") {
      return Response.json({ available: true, season: 2026, week: 6 });
    }
    return evaluate(request);
  });
  render(
    <TradeCalculator
      format={DEFAULT_FORMAT}
      client={api.client}
      shared={shared}
    />,
  );
  return api;
}

/** Moves fake time forward and lets the fake API respond inside act(). */
async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function addPlayer(team: "Team A" | "Team B", name: string) {
  fireEvent.change(
    screen.getByRole("combobox", { name: `Add a player to ${team}` }),
    { target: { value: name.slice(0, 4) } },
  );
  await wait(SEARCH_DEBOUNCE_MS);
  fireEvent.click(screen.getByRole("option", { name: new RegExp(name) }));
}

function evaluateButton() {
  return screen.getByRole("button", { name: "Evaluate trade" });
}

async function buildTrade() {
  await addPlayer("Team A", CHASE.name);
  await addPlayer("Team B", BIJAN.name);
  await wait(0);
}

const evaluations = (requests: Request[]) =>
  requests.filter((request) => request.method === "POST");

/** What the API answers in a week the trained model doesn't cover. */
const WEEK_17 = makeEvaluation({
  answer: makeAnswer({
    method: "backup",
    confidence: null,
    backup_reason: "week_not_covered",
    from_week: 17,
    through_week: 17,
  }),
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("TradeCalculator", () => {
  it("says nothing about a winner until both sides have a player", async () => {
    const api = renderCalculator(() => Response.json(makeEvaluation()));
    expect(evaluateButton()).toBeDisabled();

    await addPlayer("Team A", CHASE.name);
    expect(evaluateButton()).toBeDisabled();
    expect(
      screen.getByText("Add a player to Team B to see who’s winning."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("arrow")).toBeNull();
    expect(evaluations(api.requests)).toHaveLength(0);

    await addPlayer("Team B", BIJAN.name);
    expect(evaluateButton()).toBeEnabled();
  });

  it("answers as soon as both sides have a player, without a click", async () => {
    const api = renderCalculator(() => Response.json(makeEvaluation()));

    await buildTrade();

    const request = api.requests.find((r) => r.method === "POST");
    expect(await request?.json()).toEqual({
      // Chase was added to Team A, so Team A gives him up and Team B receives him.
      receives_a: [BIJAN.player_id],
      receives_b: [CHASE.player_id],
      teams: 12,
      ppr: 1,
      superflex: false,
      replay: false,
    });
    expect(
      screen.getByRole("heading", { level: 2, name: "Team A is winning" }),
    ).toBeInTheDocument();
    expect(screen.getByText("62% sure")).toBeInTheDocument();
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("opens the full answer on Evaluate without asking the API again", async () => {
    const api = renderCalculator(() => Response.json(makeEvaluation()));
    await buildTrade();
    fireEvent.click(evaluateButton());
    expect(
      screen.getByRole("article", { name: "Yes for Team A" }),
    ).toBeInTheDocument();
    expect(evaluations(api.requests)).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Hide evaluation" }));
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("updates the arrow and the open details together when the trade changes", async () => {
    const answers = [
      makeEvaluation(),
      makeEvaluation({ answer: makeAnswer({ winner: "b" }) }),
    ];
    renderCalculator(() => Response.json(answers.shift()));
    await buildTrade();
    fireEvent.click(evaluateButton());
    await addPlayer("Team A", JEFFERSON.name);
    await wait(0);

    expect(screen.getByTestId("arrow")).toHaveAttribute("data-winner", "b");
    expect(
      screen.getByRole("article", { name: "No for Team A" }),
    ).toBeInTheDocument();
  });

  it("keeps the last answer up, marked busy, while the next one loads", async () => {
    let asked = 0;
    renderCalculator(() => {
      asked += 1;
      return asked === 1
        ? Response.json(makeEvaluation())
        : new Promise<Response>(() => {});
    });
    await buildTrade();
    await addPlayer("Team A", JEFFERSON.name);
    await wait(0);
    expect(screen.getByTestId("arrow")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Who is winning" }),
    ).toHaveAttribute("aria-busy", "true");
  });

  it("starts over on Clear, with the details closed", async () => {
    renderCalculator(() => Response.json(makeEvaluation()));
    await buildTrade();
    fireEvent.click(evaluateButton());
    fireEvent.click(screen.getByRole("button", { name: "Clear trade" }));
    expect(screen.getAllByText("0 of 10")).toHaveLength(2);
    await buildTrade();
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("offers a midseason replay when this week isn't covered, and can go back", async () => {
    const api = renderCalculator(async (request) => {
      const body: unknown = await request.clone().json();
      const replay =
        typeof body === "object" &&
        body !== null &&
        "replay" in body &&
        body.replay === true;
      return Response.json(replay ? makeEvaluation() : WEEK_17);
    });
    await buildTrade();
    await wait(0);
    expect(screen.queryByText(/% sure/)).toBeNull();
    expect(screen.getByText(/No percentage for week 17/)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "See this trade as of week 6 of 2026",
      }),
    );
    await wait(0);
    expect(screen.getByText("Replaying week 6 of 2026.")).toBeInTheDocument();
    expect(screen.getByText("62% sure")).toBeInTheDocument();
    expect(await evaluations(api.requests).at(-1)?.json()).toMatchObject({
      replay: true,
    });

    fireEvent.click(screen.getByRole("button", { name: "Back to today" }));
    await wait(0);
    expect(screen.getByText(/No percentage for week 17/)).toBeInTheDocument();
  });

  it("fills in a shared trade, with names from the evaluation", async () => {
    renderCalculator(() => Response.json(makeEvaluation()), {
      give: [BIJAN.player_id],
      get: [CHASE.player_id],
    });
    await wait(0);
    expect(
      screen.getByRole("button", { name: "Remove Bijan Robinson from Team A" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove Ja'Marr Chase from Team B" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("arrow")).toBeInTheDocument();
  });

  it("says so when a shared trade can't be loaded, and stays usable", async () => {
    renderCalculator(
      () => apiErrorResponse(404, "PLAYER_NOT_FOUND", "no value for 1"),
      { give: ["1"], get: ["2"] },
    );
    await wait(0);
    expect(
      screen.getByText(/The trade in this link couldn’t be loaded/),
    ).toBeInTheDocument();
    await addPlayer("Team A", CHASE.name);
    expect(screen.getByText("1 of 10")).toBeInTheDocument();
  });

  it("copies a link with the players and format", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderCalculator(() => Response.json(makeEvaluation()));
    await buildTrade();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await wait(0);
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/calculator?teams=12&ppr=1&superflex=false&give=${CHASE.player_id}&get=${BIJAN.player_id}`,
    );
    expect(
      screen.getByRole("button", { name: "Link copied" }),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("explains that values aren't loaded yet when the API answers 503", async () => {
    renderCalculator(() =>
      apiErrorResponse(503, "VALUES_UNAVAILABLE", "no projections ingested"),
    );

    await buildTrade();

    expect(
      screen.getByRole("heading", { name: "Values aren't loaded yet" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    // An expected state before the first data load, so it isn't raised as an alert.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("names the player the API couldn't value on a 404", async () => {
    renderCalculator(() =>
      apiErrorResponse(
        404,
        "PLAYER_NOT_FOUND",
        `no value for player id(s): ${BIJAN.player_id}`,
      ),
    );

    await buildTrade();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Bijan Robinson can't be valued yet",
    );
  });

  it("offers a retry on a 500 the API itself answered", async () => {
    renderCalculator(() =>
      apiErrorResponse(500, "INTERNAL_ERROR", "Something went wrong."),
    );

    await buildTrade();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The evaluation failed",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });

  it("asks for a minute's wait when the evaluation limit is hit", async () => {
    renderCalculator(() =>
      apiErrorResponse(429, "RATE_LIMITED", "Too many trade evaluations."),
    );

    await buildTrade();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Too many evaluations right now",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });

  it("explains a refused trade (422) in words, without a retry", async () => {
    renderCalculator(() =>
      apiErrorResponse(
        422,
        "VALIDATION_ERROR",
        "body: Value error, each team must receive at least one player",
      ),
    );

    await buildTrade();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Check that each side has 1 to 10 players",
    );
    expect(
      screen.queryByRole("button", { name: "Try again" }),
    ).not.toBeInTheDocument();
  });

  it("says the API can't be reached when the request fails", async () => {
    renderCalculator(() => {
      throw new TypeError("Failed to fetch");
    });

    await buildTrade();

    expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the API");
  });

  it("treats a proxy error page (API down behind the rewrite) as unreachable", async () => {
    renderCalculator(
      () => new Response("Internal Server Error", { status: 500 }),
    );

    await buildTrade();

    expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the API");
  });
});
