import { describe, expect, it } from "vitest";

import { formatRecord, median, teamLabel } from "./format";

describe("formatRecord", () => {
  it("shows wins and losses with an en dash", () => {
    expect(formatRecord({ wins: 4, losses: 2, ties: 0 })).toBe("4–2");
  });

  it("adds ties only when there are some", () => {
    expect(formatRecord({ wins: 4, losses: 1, ties: 1 })).toBe("4–1–1");
  });
});

describe("teamLabel", () => {
  it("uses the team name when set", () => {
    expect(
      teamLabel({ team_name: "Test Team 1", manager: "Test User 1" }),
    ).toBe("Test Team 1");
  });

  it.each([null, "", "   "])(
    "falls back to the manager for a team name of %o",
    (teamName) => {
      expect(teamLabel({ team_name: teamName, manager: "Test User 1" })).toBe(
        "Test User 1",
      );
    },
  );
});

describe("median", () => {
  it("takes the middle value of an odd count", () => {
    expect(median([3, 1, 2])).toBe(2);
  });

  it("averages the middle two of an even count", () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it("is NaN for no values", () => {
    expect(median([])).toBeNaN();
  });
});
