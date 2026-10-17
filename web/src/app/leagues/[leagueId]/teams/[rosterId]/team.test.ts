import { describe, expect, it } from "vitest";

import { makeAnalysis } from "@/components/league/fixtures";

import { findTeam, parseRosterId, teamPageView } from "./team";

describe("parseRosterId", () => {
  it.each([
    { raw: "3", id: 3 },
    { raw: "12", id: 12 },
    { raw: "07", id: 7 },
  ])("reads $raw as roster $id", ({ raw, id }) => {
    expect(parseRosterId(raw)).toBe(id);
  });

  it.each(["", "abc", "3abc", "1e1", "-1", "2.5", " 3", "1234567890"])(
    "rejects %j",
    (raw) => {
      expect(parseRosterId(raw)).toBeUndefined();
    },
  );
});

describe("findTeam", () => {
  it("finds a team by roster id", () => {
    expect(findTeam(makeAnalysis(12), 5)?.manager).toBe("Test User 5");
  });

  it("is undefined for a roster the league doesn't have", () => {
    expect(findTeam(makeAnalysis(12), 13)).toBeUndefined();
  });
});

describe("teamPageView", () => {
  it("shows the team when the league has that roster", () => {
    const analysis = makeAnalysis(12);
    const view = teamPageView({ kind: "ok", data: analysis }, 4);

    expect(view.kind === "team" && view.team.roster_id).toBe(4);
  });

  it("is not found when the league has no such roster", () => {
    expect(teamPageView({ kind: "ok", data: makeAnalysis(12) }, 99)).toEqual({
      kind: "not-found",
    });
  });

  it.each(["LEAGUE_NOT_FOUND", "VALIDATION_ERROR"])(
    "is not found when the API answers %s",
    (code) => {
      expect(teamPageView({ kind: "error", status: 404, code }, 1)).toEqual({
        kind: "not-found",
      });
    },
  );

  it.each([
    { code: "LEAGUE_NOT_SUPPORTED", title: "This league isn’t supported" },
    {
      code: "LEAGUE_SEASON_NOT_CURRENT",
      title: "This league isn’t from the current season",
    },
    { code: "LEAGUE_NOT_DRAFTED", title: "This league hasn’t drafted yet" },
    { code: "SLEEPER_UNAVAILABLE", title: "Sleeper isn’t answering" },
  ])("explains $code", ({ code, title }) => {
    const view = teamPageView({ kind: "error", status: 422, code }, 1);

    expect(view.kind === "problem" && view.problem.title).toBe(title);
  });

  it("offers a retry only for failures that may pass", () => {
    const retries = ["LEAGUE_NOT_DRAFTED", "SLEEPER_UNAVAILABLE"].map(
      (code) => {
        const view = teamPageView({ kind: "error", code }, 1);
        return view.kind === "problem" && view.problem.retry;
      },
    );

    expect(retries).toEqual([false, true]);
  });

  it("says values aren't loaded yet when the API has no projections", () => {
    const view = teamPageView({ kind: "unavailable" }, 1);

    expect(view.kind === "problem" && view.problem.title).toBe(
      "Values haven’t been loaded yet",
    );
  });

  it("falls back to a generic failure that keeps the code", () => {
    const view = teamPageView(
      { kind: "error", status: 500, code: "LEAGUE_ANALYSIS_FAILED" },
      1,
    );

    expect(view).toEqual({
      kind: "problem",
      problem: expect.objectContaining({
        title: "This team couldn’t load",
        retry: true,
        code: "LEAGUE_ANALYSIS_FAILED",
      }),
    });
  });

  it("treats an unreachable API as the generic failure with no code", () => {
    const view = teamPageView({ kind: "error" }, 1);

    expect(view.kind === "problem" && view.problem.code).toBeUndefined();
  });
});
