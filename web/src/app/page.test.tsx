import { render, screen, within } from "@testing-library/react";
import { connection } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LiveTopValues } from "@/components/home/live-top-values";
import {
  makeApiError,
  makePlayerValue,
  makeValuesResponse,
} from "@/components/rankings/fixtures";

import HomePage from "./page";

// Outside Next.js there is no cache to configure.
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));
// connection() resolves once there is a request; during `next build` it never does.
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));

const PLAYERS = Array.from({ length: 10 }, (_, index) =>
  makePlayerValue({
    player_id: `p${index + 1}`,
    name: `Player ${index + 1}`,
    overall_rank: index + 1,
  }),
);

/**
 * The page reads the API through the app's real client, which looks up the global fetch on
 * every request, so a stubbed fetch is the fake API.
 */
function stubApi(body: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body, { status })),
  );
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  stubApi(makeValuesResponse({ players: PLAYERS }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Home page", () => {
  it("leads with the league import as the page's only h1", () => {
    render(<HomePage />);

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /import your sleeper league/i,
      }),
    ).toBeInTheDocument();
  });

  it("has the username form, which submits to /leagues", () => {
    render(<HomePage />);

    const field = screen.getByRole("textbox", { name: "Sleeper username" });
    expect(field.closest("form")).toHaveAttribute("action", "/leagues");
  });

  it("says what happens to the username", () => {
    render(<HomePage />);

    expect(
      screen.getByText(
        "We look up your leagues on Sleeper; your username is saved in this browser only.",
      ),
    ).toBeInTheDocument();
  });

  it("explains the import in three steps", () => {
    render(<HomePage />);

    const steps = screen.getByRole("heading", { name: "How it works" })
      .nextElementSibling as HTMLElement;
    expect(within(steps).getAllByRole("listitem")).toHaveLength(3);
  });

  it("holds a place for the top 10 while the API answers", () => {
    render(<HomePage />);

    expect(
      screen.getByRole("region", { name: "Top 10 by value" }),
    ).toHaveTextContent("Loading the top 10");
  });

  // The table is an async Server Component, which jsdom can't render inside the page, so
  // these render it on its own with the stubbed API.
  it("shows the live top 10 once the API answers", async () => {
    render(await LiveTopValues());

    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(11);
  });

  it("doesn't call the API until there is a request, so the build works without it", async () => {
    vi.mocked(connection).mockReturnValueOnce(new Promise<void>(() => {}));

    void LiveTopValues();
    // Long enough for a read that didn't wait to have reached fetch.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetch).not.toHaveBeenCalled();
  });

  it("says plainly when no projections are loaded yet", async () => {
    stubApi(makeApiError("VALUES_UNAVAILABLE"), 503);

    render(await LiveTopValues());

    expect(await screen.findByText("No values yet")).toBeInTheDocument();
  });

  it("explains an unreachable API instead of breaking the page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );

    render(await LiveTopValues());

    expect(await screen.findByText("Couldn’t load values")).toBeInTheDocument();
  });

  it.each([
    ["Calculator", "/calculator"],
    ["Rankings", "/rankings"],
    ["Trending", "/trending"],
    ["Methodology", "/methodology"],
  ])("links %s to %s", (name, href) => {
    render(<HomePage />);

    const index = screen.getByRole("navigation", { name: "More tools" });
    expect(within(index).getByRole("link", { name })).toHaveAttribute(
      "href",
      href,
    );
  });
});
