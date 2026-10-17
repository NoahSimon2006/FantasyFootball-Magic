import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  analysisProblem,
  invalidUsernameProblem,
  LeagueProblem,
  leaguesProblem,
  type Problem,
} from "./league-problem";

describe("leaguesProblem", () => {
  it("names the username Sleeper doesn't know", () => {
    expect(
      leaguesProblem(
        { kind: "error", status: 404, code: "SLEEPER_USER_NOT_FOUND" },
        "test_user_1",
      ),
    ).toMatchObject({
      title: "No Sleeper user named “test_user_1”",
      action: null,
    });
  });

  it("offers a retry when Sleeper is down", () => {
    expect(
      leaguesProblem(
        { kind: "error", status: 503, code: "SLEEPER_UNAVAILABLE" },
        "test_user_1",
      ).action,
    ).toBe("retry");
  });

  it("quotes the HTTP status when an error has no code", () => {
    expect(
      leaguesProblem({ kind: "error", status: 502 }, "test_user_1").code,
    ).toBe("HTTP 502");
  });

  it("explains an invalid username without asking the API", () => {
    expect(invalidUsernameProblem("test user")).toMatchObject({
      title: "“test user” isn’t a Sleeper username",
      action: null,
    });
  });
});

describe("analysisProblem", () => {
  it.each([
    ["LEAGUE_NOT_FOUND", "No Sleeper league with that id", "back"],
    ["LEAGUE_NOT_SUPPORTED", "This league type isn’t supported", "back"],
    ["LEAGUE_NOT_DRAFTED", "This league hasn’t drafted yet", "back"],
    ["LEAGUE_SEASON_NOT_CURRENT", "This league is from another season", "back"],
    ["SLEEPER_UNAVAILABLE", "Sleeper isn’t answering", "retry"],
    ["VALUES_UNAVAILABLE", "Values haven’t been loaded yet", null],
  ])("gives %s its own state", (code, title, action) => {
    const problem = analysisProblem({ kind: "error", status: 400, code });

    expect([problem.title, problem.action, problem.code]).toEqual([
      title,
      action,
      undefined,
    ]);
  });

  it("treats 'no projections yet' as the values state", () => {
    expect(analysisProblem({ kind: "unavailable" }).title).toBe(
      "Values haven’t been loaded yet",
    );
  });

  it("shows any other code in the generic state", () => {
    expect(
      analysisProblem({ kind: "error", status: 500, code: "HTTP_500" }),
    ).toMatchObject({
      title: "This league couldn’t load",
      action: "retry",
      code: "HTTP_500",
    });
  });
});

describe("LeagueProblem", () => {
  const base: Problem = { title: "Title", body: "Body.", action: null };

  it("retries with a full page load of the page's own URL", () => {
    render(
      <LeagueProblem
        problem={{ ...base, action: "retry" }}
        retryHref="/leagues/123?owner=42"
      />,
    );

    expect(screen.getByRole("link", { name: "Retry" })).toHaveAttribute(
      "href",
      "/leagues/123?owner=42",
    );
  });

  it("goes back to the league list", () => {
    render(
      <LeagueProblem problem={{ ...base, action: "back" }} retryHref="/x" />,
    );

    expect(
      screen.getByRole("link", { name: "Back to your leagues" }),
    ).toHaveAttribute("href", "/leagues");
  });

  it("shows the code for a failure without a designed state", () => {
    render(
      <LeagueProblem problem={{ ...base, code: "HTTP 502" }} retryHref="/x" />,
    );

    expect(screen.getByText("Error code HTTP 502")).toBeInTheDocument();
  });

  it("titles the block with the problem", () => {
    render(<LeagueProblem problem={base} retryHref="/x" />);

    expect(screen.getByRole("region", { name: "Title" })).toHaveTextContent(
      "Body.",
    );
  });
});
