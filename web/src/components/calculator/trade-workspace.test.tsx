import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  makeAnalysis,
  makeLeagueSummary,
  makeUserLeagues,
} from "@/components/league/fixtures";
import { makeLeagueTrade } from "@/components/league/trade-fixtures";
import type { TradeQuery } from "@/components/league/trade-href";
import { DEFAULT_FORMAT } from "@/lib/league-format";
import { LEAGUE_STORAGE_KEY, USERNAME_STORAGE_KEY } from "@/lib/remembered";

import { SEARCH_DEBOUNCE_MS } from "./player-search";
import {
  apiErrorResponse,
  fakeApiClient,
  makeEvaluation,
  makePlayer,
} from "./test-factories";
import { TradeWorkspace } from "./trade-workspace";

vi.mock("next/navigation", () => ({
  usePathname: () => "/calculator",
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const LEAGUE = makeLeagueSummary({
  league_format: { teams: 10, ppr: 0.5, superflex: false },
});
const ONE_LEAGUE = makeUserLeagues({ leagues: [LEAGUE] });
const ANALYSIS = { ...makeAnalysis(4), league: LEAGUE };

const player = (team: number, slot: number) =>
  makePlayer({
    player_id: `test-player-${team}-${slot}`,
    name: `Test Player ${team}-${slot}`,
  });
const POOL = [
  player(1, 1),
  player(2, 1),
  player(2, 2),
  player(3, 1),
  makePlayer({ player_id: "free", name: "Free Agent" }),
];

interface Answers {
  leagues?: () => Response;
  analysis?: () => Response;
  leagueTrade?: () => Response;
}

function renderWorkspace(
  answers: Answers = {},
  link: TradeQuery | null = null,
) {
  const api = fakeApiClient((request) => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/players") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      return Response.json({
        players: POOL.filter((p) => p.name.toLowerCase().includes(q)),
      });
    }
    if (url.pathname.endsWith("/leagues")) {
      return answers.leagues?.() ?? Response.json(ONE_LEAGUE);
    }
    if (url.pathname.endsWith("/analysis")) {
      return answers.analysis?.() ?? Response.json(ANALYSIS);
    }
    if (url.pathname.endsWith("/trades/evaluate")) {
      return url.pathname.includes("/sleeper/")
        ? (answers.leagueTrade?.() ?? Response.json(makeLeagueTrade()))
        : Response.json(makeEvaluation());
    }
    throw new Error(`unexpected request: ${url.pathname}`);
  });
  render(
    <TradeWorkspace format={DEFAULT_FORMAT} client={api.client} link={link} />,
  );
  return api;
}

/** Moves fake time forward and lets the fake API respond inside act(). */
async function wait(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const button = (name: string) => screen.getByRole("button", { name });
const partnerMenu = () =>
  screen.getByRole<HTMLSelectElement>("combobox", { name: "Team B" });
const evaluations = (requests: Request[]) =>
  requests.filter((request) => request.method === "POST");

async function sync() {
  fireEvent.click(button("Sync a Sleeper league"));
  fireEvent.change(screen.getByLabelText("Sleeper username"), {
    target: { value: "test_user_1" },
  });
  fireEvent.click(button("Find leagues"));
  await wait();
}

async function search(team: string, text: string) {
  fireEvent.change(
    screen.getByRole("combobox", { name: `Add a player to ${team}` }),
    { target: { value: text } },
  );
  await wait(SEARCH_DEBOUNCE_MS);
}

async function add(team: string, name: string) {
  await search(team, name);
  fireEvent.click(screen.getByRole("option", { name: new RegExp(name) }));
  await wait();
}

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("TradeWorkspace without a league", () => {
  it("starts as Team A and Team B with the format picker, asking for nothing", async () => {
    const api = renderWorkspace();
    await wait();
    expect(screen.getByRole("heading", { name: "Team A gives" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Team B gives" })).toBeVisible();
    expect(screen.getByLabelText("League size")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Team B" })).toBeNull();
    expect(api.requests).toHaveLength(0);
  });

  it("keeps working while a sync fails, and says what went wrong", async () => {
    renderWorkspace({
      leagues: () => apiErrorResponse(404, "SLEEPER_USER_NOT_FOUND", "no"),
    });
    await sync();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "No Sleeper user named “test_user_1”",
    );
    expect(window.localStorage.getItem(USERNAME_STORAGE_KEY)).toBeNull();
    await add("Team A", "Free Agent");
    expect(screen.getByText("1 of 10")).toBeInTheDocument();
  });
});

describe("TradeWorkspace with a league", () => {
  it("makes Team A the visitor and lists everyone else under Team B", async () => {
    renderWorkspace();
    await sync();
    expect(
      screen.getByRole("heading", { name: /Test User 1 gives/ }),
    ).toBeInTheDocument();
    expect([...partnerMenu().options].map((option) => option.text)).toEqual([
      "Team B",
      "Test User 2",
      "Test User 3",
      "Test User 4",
    ]);
    expect(partnerMenu()).toHaveDisplayValue("Team B");
    // The league has its own format, so there is nothing to pick.
    expect(screen.queryByLabelText("League size")).toBeNull();
    expect(screen.getByText("10-team · Half PPR · 1QB")).toBeInTheDocument();
  });

  it("asks which league when there are several", async () => {
    renderWorkspace({ leagues: () => Response.json(makeUserLeagues()) });
    await sync();
    fireEvent.click(screen.getByRole("button", { name: /Test League 2/ }));
    await wait();
    expect(partnerMenu()).toBeInTheDocument();
    expect(window.localStorage.getItem(LEAGUE_STORAGE_KEY)).toBe(
      "1000000000000000002",
    );
  });

  it("compares the teams as soon as Team B is picked", async () => {
    const api = renderWorkspace();
    await sync();
    expect(screen.queryByRole("table")).toBeNull();
    fireEvent.change(partnerMenu(), { target: { value: "3" } });
    expect(
      screen.getByRole("region", { name: "How the teams compare" }),
    ).toHaveTextContent("Test User 3");
    expect(evaluations(api.requests)).toHaveLength(0);
  });

  it("lists a team's own players before anything is typed", async () => {
    const api = renderWorkspace();
    await sync();
    const before = api.requests.length;
    fireEvent.focus(
      screen.getByRole("combobox", { name: "Add a player to Test User 1" }),
    );
    fireEvent.click(screen.getByRole("option", { name: /Test Player 1-1/ }));
    expect(
      screen.getByRole("button", { name: /^Remove Test Player 1-1/ }),
    ).toBeInTheDocument();
    expect(api.requests).toHaveLength(before);
  });

  it("searches each team's own roster first", async () => {
    const api = renderWorkspace();
    await sync();
    fireEvent.change(partnerMenu(), { target: { value: "2" } });
    await search("Test User 2", "Test");
    const url = new URL(api.requests.at(-1)?.url ?? "");
    expect(url.searchParams.getAll("prefer")).toContain("test-player-2-1");
    expect(url.searchParams.getAll("prefer")).not.toContain("test-player-1-1");
    expect(screen.getByRole("option", { name: /3-1/ })).toHaveTextContent(
      "Test User 3",
    );
  });

  it("turns Team B into the manager whose player was added, and moves the ranks", async () => {
    const api = renderWorkspace();
    await sync();
    await add("Team B", "Test Player 2-1");

    expect(partnerMenu()).toHaveDisplayValue("Test User 2");
    expect(
      screen.getByText("Team B is now Test User 2, who has Test Player 2-1."),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/5th/).length).toBeGreaterThan(0);
    expect(await evaluations(api.requests)[0]?.json()).toEqual({
      roster_a: 1,
      roster_b: 2,
      receives_a: ["test-player-2-1"],
      receives_b: [],
    });
    // One side is still empty, so there is no winner to point at.
    expect(screen.queryByTestId("arrow")).toBeNull();
  });

  it("talks to the visitor as “you”, and shows both lineups on Evaluate without asking the API twice", async () => {
    const api = renderWorkspace();
    await sync();
    await add("Team B", "Test Player 2-1");
    expect(button("Evaluate trade")).toBeDisabled();
    await add("Test User 1", "Test Player 1-1");
    expect(
      screen.getByRole("heading", { name: "They’re winning" }),
    ).toBeInTheDocument();
    const before = evaluations(api.requests).length;
    fireEvent.click(button("Evaluate trade"));
    await wait();
    expect(screen.getByRole("article")).toHaveTextContent(
      "You lose on value, but your starting lineup gets 3.1 points a week better.",
    );
    expect(
      screen.getByRole("region", { name: "Your lineup" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Test User 2’s lineup" }),
    ).toBeInTheDocument();
    expect(evaluations(api.requests)).toHaveLength(before);
  });

  it("keeps Team B when a player from a third team is added, and says what is missing", async () => {
    const api = renderWorkspace();
    await sync();
    fireEvent.change(partnerMenu(), { target: { value: "2" } });
    await add("Test User 2", "Test Player 3-1");
    await add("Test User 1", "Test Player 1-1");
    expect(partnerMenu()).toHaveDisplayValue("Test User 2");
    expect(
      screen.getByText(/Test Player 3-1 isn’t on Test User 2’s roster/),
    ).toBeInTheDocument();
    fireEvent.click(button("Evaluate trade"));
    await wait();
    expect(screen.getByRole("article")).toBeInTheDocument();
    const request = evaluations(api.requests).at(-1);
    expect(new URL(request?.url ?? "").pathname).toBe(
      "/api/v1/trades/evaluate",
    );
    // The league's format, not the 12-team full PPR one in the URL.
    expect(await request?.json()).toMatchObject({ teams: 10, ppr: 0.5 });
  });

  it("refuses a player who is on the other side's roster", async () => {
    renderWorkspace();
    await sync();
    await add("Team B", "Test Player 1-1");
    expect(
      screen.getByText(/is on Test User 1's roster, so add them to/),
    ).toBeInTheDocument();
    expect(partnerMenu()).toHaveDisplayValue("Team B");
  });

  it("drops Team B's players when another manager is picked, and says so", async () => {
    renderWorkspace();
    await sync();
    await add("Team B", "Test Player 2-1");
    fireEvent.change(partnerMenu(), { target: { value: "3" } });
    await wait();
    expect(
      screen.getByText("Removed Test Player 2-1: not on Test User 3's roster."),
    ).toBeInTheDocument();
    expect(screen.getAllByText("0 of 10")).toHaveLength(2);
  });

  it("keeps the trade when a league is synced halfway through, and after disconnecting", async () => {
    renderWorkspace();
    await add("Team B", "Test Player 2-1");
    await sync();
    expect(partnerMenu()).toHaveDisplayValue("Test User 2");
    fireEvent.click(button("Disconnect"));
    await wait();
    expect(screen.getByRole("heading", { name: "Team B gives" })).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: "Remove Test Player 2-1 from Team B",
      }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(LEAGUE_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(USERNAME_STORAGE_KEY)).toBe(
      "test_user_1",
    );
  });

  it("offers fresh rosters when a player has moved since they loaded", async () => {
    const api = renderWorkspace({
      leagueTrade: () => apiErrorResponse(422, "PLAYER_NOT_ON_ROSTER", "moved"),
    });
    await sync();
    await add("Team B", "Test Player 2-1");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The rosters have changed");
    const reads = () =>
      api.requests.filter((r) => r.url.endsWith("/analysis")).length;
    const before = reads();
    fireEvent.click(
      screen.getAllByRole("button", { name: "Refresh rosters" })[1],
    );
    await wait();
    expect(reads()).toBe(before + 1);
    expect(partnerMenu()).toHaveDisplayValue("Test User 2");
  });
});

describe("TradeWorkspace on a return visit", () => {
  beforeEach(() => {
    window.localStorage.setItem(USERNAME_STORAGE_KEY, "test_user_1");
    window.localStorage.setItem(LEAGUE_STORAGE_KEY, LEAGUE.league_id);
  });

  it("loads the remembered league again", async () => {
    renderWorkspace();
    await wait();
    expect(
      screen.getByRole("heading", { name: /Test User 1 gives/ }),
    ).toBeInTheDocument();
  });

  it("can retry when it fails, and leaves the calculator usable", async () => {
    let up = false;
    renderWorkspace({
      analysis: () =>
        up
          ? Response.json(ANALYSIS)
          : apiErrorResponse(503, "SLEEPER_UNAVAILABLE", "down"),
    });
    await wait();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Sleeper isn’t answering",
    );
    expect(screen.getByRole("heading", { name: "Team A gives" })).toBeVisible();
    up = true;
    fireEvent.click(button("Retry"));
    await wait();
    expect(partnerMenu()).toBeInTheDocument();
  });

  it("says so when the league has no team of theirs", async () => {
    renderWorkspace({
      leagues: () => Response.json({ ...ONE_LEAGUE, user_id: "someone-else" }),
    });
    await wait();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "You don’t have a team in this league",
    );
  });
});

describe("TradeWorkspace opened from a league link", () => {
  const LINK: TradeQuery = {
    league: LEAGUE.league_id,
    a: 2,
    b: 3,
    give: ["test-player-2-1"],
    get: ["test-player-3-1"],
  };
  const removeButton = (name: string, team: string) =>
    screen.queryByRole("button", { name: `Remove ${name} from ${team}` });

  it("fills in both teams and players without a username", async () => {
    renderWorkspace({}, LINK);
    await wait();
    expect(
      screen.getByRole("heading", { name: /Test User 2 gives/ }),
    ).toBeInTheDocument();
    expect(partnerMenu()).toHaveDisplayValue("Test User 3");
    expect(removeButton("Test Player 2-1", "Test User 2")).toBeInTheDocument();
    expect(removeButton("Test Player 3-1", "Test User 3")).toBeInTheDocument();
    // Nobody's own team, so nobody is called "you" and nothing is remembered.
    expect(
      screen.getByRole("heading", { name: "Test User 3 is winning" }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(LEAGUE_STORAGE_KEY)).toBeNull();
  });

  it("puts the visitor on the left even when the link has them on the right", async () => {
    window.localStorage.setItem(USERNAME_STORAGE_KEY, "test_user_1");
    renderWorkspace(
      {},
      {
        ...LINK,
        b: 1,
        get: ["test-player-1-1"],
      },
    );
    await wait();
    expect(
      screen.getByRole("heading", { name: /Test User 1 gives/ }),
    ).toBeInTheDocument();
    expect(partnerMenu()).toHaveDisplayValue("Test User 2");
    expect(removeButton("Test Player 1-1", "Test User 1")).toBeInTheDocument();
    expect(removeButton("Test Player 2-1", "Test User 2")).toBeInTheDocument();
  });

  it("says when someone in the link has changed teams since", async () => {
    renderWorkspace({}, { ...LINK, get: ["test-player-1-1"] });
    await wait();
    expect(
      screen.getByText(/A player in this link changed teams/),
    ).toBeInTheDocument();
  });

  it("stays disconnected after Disconnect", async () => {
    renderWorkspace({}, LINK);
    await wait();
    fireEvent.click(button("Disconnect"));
    await wait();
    expect(screen.getByRole("heading", { name: "Team A gives" })).toBeVisible();
  });

  it("opens a players-only link without the remembered league", async () => {
    window.localStorage.setItem(USERNAME_STORAGE_KEY, "test_user_1");
    window.localStorage.setItem(LEAGUE_STORAGE_KEY, LEAGUE.league_id);
    renderWorkspace({}, { give: ["9509"], get: ["7564"] });
    await wait();
    expect(screen.getByRole("heading", { name: "Team A gives" })).toBeVisible();
    expect(removeButton("Bijan Robinson", "Team A")).toBeInTheDocument();
    expect(window.localStorage.getItem(LEAGUE_STORAGE_KEY)).toBe(
      LEAGUE.league_id,
    );
  });
});
