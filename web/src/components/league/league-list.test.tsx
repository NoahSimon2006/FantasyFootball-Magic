import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { makeLeagueSummary } from "./fixtures";
import { LeagueList, statusLabel } from "./league-list";

const DYNASTY_REASON =
  "Dynasty leagues aren't supported: values are rest-of-season only.";

function renderList() {
  return render(
    <LeagueList
      owner="42"
      leagues={[
        makeLeagueSummary(),
        makeLeagueSummary({
          league_id: "1000000000000000002",
          name: "Test League 2",
          kind: "dynasty",
          supported: false,
          unsupported_reason: DYNASTY_REASON,
        }),
      ]}
    />,
  );
}

describe("LeagueList", () => {
  it("links a supported league to its page, carrying the owner", () => {
    renderList();

    expect(screen.getByRole("link", { name: "Test League 1" })).toHaveAttribute(
      "href",
      "/leagues/1000000000000000001?owner=42",
    );
  });

  it("lists an unsupported league without a link, with its reason", () => {
    renderList();

    expect(
      screen.queryByRole("link", { name: "Test League 2" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Test League 2")).toBeInTheDocument();
    expect(screen.getByText(DYNASTY_REASON)).toBeInTheDocument();
  });

  it("shows each league's format and status", () => {
    renderList();

    expect(screen.getAllByRole("list", { name: "Format" })).toHaveLength(2);
    expect(screen.getAllByText("In season")).toHaveLength(2);
  });

  it("falls back to a generic reason when the API gives none", () => {
    render(
      <LeagueList
        owner="42"
        leagues={[
          makeLeagueSummary({ supported: false, unsupported_reason: null }),
        ]}
      />,
    );

    expect(
      screen.getByText("This league can’t be analyzed."),
    ).toBeInTheDocument();
  });
});

describe("statusLabel", () => {
  it.each([
    ["pre_draft", "Draft not started"],
    ["drafting", "Drafting"],
    ["in_season", "In season"],
    ["post_season", "Playoffs"],
    ["complete", "Season over"],
    ["postponed", "postponed"],
  ])("reads %s as %s", (status, label) => {
    expect(statusLabel(status)).toBe(label);
  });
});
