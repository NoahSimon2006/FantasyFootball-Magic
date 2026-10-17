import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeUserLeagues } from "./fixtures";
import { UserLeaguesView } from "./user-leagues-view";

const USERNAME = "test_user_1";

describe("UserLeaguesView", () => {
  it("lists the season's leagues, linking with the user's id as owner", () => {
    render(
      <UserLeaguesView
        result={{ kind: "ok", data: makeUserLeagues() }}
        username={USERNAME}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "2026 leagues for test_user_1" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Test League 1" })).toHaveAttribute(
      "href",
      "/leagues/1000000000000000001?owner=test-user-1",
    );
  });

  it("credits Sleeper for the list", () => {
    render(
      <UserLeaguesView
        result={{ kind: "ok", data: makeUserLeagues() }}
        username={USERNAME}
      />,
    );

    expect(screen.getByRole("link", { name: "Sleeper" })).toHaveAttribute(
      "href",
      "https://sleeper.com",
    );
  });

  it("counts how many leagues can be analyzed when some can't", () => {
    const data = makeUserLeagues();
    data.leagues[1] = {
      ...data.leagues[1],
      supported: false,
      unsupported_reason: "Not this one.",
    };
    render(
      <UserLeaguesView result={{ kind: "ok", data }} username={USERNAME} />,
    );

    expect(screen.getByText(/1 of 2 can be analyzed/)).toBeInTheDocument();
  });

  it("says so when the user has no leagues this season", () => {
    render(
      <UserLeaguesView
        result={{ kind: "ok", data: makeUserLeagues({ leagues: [] }) }}
        username={USERNAME}
      />,
    );

    expect(
      screen.getByRole("heading", {
        name: "No 2026 leagues for “test_user_1”",
      }),
    ).toBeInTheDocument();
  });

  it("shows an unknown username as its own state", () => {
    render(
      <UserLeaguesView
        result={{ kind: "error", status: 404, code: "SLEEPER_USER_NOT_FOUND" }}
        username={USERNAME}
      />,
    );

    expect(
      screen.getByRole("heading", {
        name: "No Sleeper user named “test_user_1”",
      }),
    ).toBeInTheDocument();
  });

  it("retries the same username when Sleeper is down", () => {
    render(
      <UserLeaguesView
        result={{ kind: "error", status: 503, code: "SLEEPER_UNAVAILABLE" }}
        username={USERNAME}
      />,
    );

    expect(screen.getByRole("link", { name: "Retry" })).toHaveAttribute(
      "href",
      "/leagues?username=test_user_1",
    );
  });
});
