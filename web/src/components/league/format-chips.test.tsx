import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FormatChips, formatLabels } from "./format-chips";

describe("formatLabels", () => {
  it.each([
    [{ teams: 12, ppr: 1, superflex: true }, ["12 teams", "PPR", "Superflex"]],
    [
      { teams: 10, ppr: 0.5, superflex: false },
      ["10 teams", "Half PPR", "1QB"],
    ],
    [{ teams: 8, ppr: 0, superflex: false }, ["8 teams", "Standard", "1QB"]],
  ])("names %o", (format, labels) => {
    expect(formatLabels(format)).toEqual(labels);
  });

  it("spells out an unusual reception value", () => {
    expect(formatLabels({ teams: 14, ppr: 0.25, superflex: false })[1]).toBe(
      "0.25 PPR",
    );
  });
});

describe("FormatChips", () => {
  it("lists the format as labelled items", () => {
    render(<FormatChips format={{ teams: 12, ppr: 1, superflex: true }} />);

    const list = screen.getByRole("list", { name: "Format" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["12 teams", "PPR", "Superflex"]);
  });
});
