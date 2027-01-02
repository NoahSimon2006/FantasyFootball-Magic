import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { describeForm, formatWeeks } from "./format";
import { ThisWeek } from "./this-week";

describe("ThisWeek", () => {
  it.each([
    [
      { week: 1, status: "projected", points: 18.24, opponent: "BUF" },
      "18.2opp.  against BUF",
    ],
    [{ week: 1, status: "projected", points: 18.24, opponent: null }, "18.2"],
    [{ week: 9, status: "bye", points: 0, opponent: null }, "Bye"],
    [
      { week: 17, status: "not_projected", points: 0, opponent: null },
      "—No projection this week",
    ],
  ] as const)("shows %o", (week, text) => {
    const { container } = render(<ThisWeek week={week} />);

    expect(container.textContent).toBe(text);
  });
});

describe("describeForm", () => {
  it("names the season, so last season's average can't pass for this one's", () => {
    expect(
      describeForm({ season: 2026, games: 17, points_per_game: 20.04 }),
    ).toBe("20.0 a game in 2026 (17 games)");
    expect(describeForm({ season: 2027, games: 1, points_per_game: 9 })).toBe(
      "9.0 a game in 2027 (1 game)",
    );
  });

  it("says so when a player has no games, such as a rookie in week 1", () => {
    expect(describeForm(null)).toBe("No games this season or last");
  });
});

describe("formatWeeks", () => {
  it("doesn't write a range when one week is left", () => {
    expect(formatWeeks(1, 17)).toBe("weeks 1–17");
    expect(formatWeeks(17, 17)).toBe("week 17");
  });
});
