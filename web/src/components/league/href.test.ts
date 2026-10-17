import { describe, expect, it } from "vitest";

import { leagueHref, leaguesHref, teamHref } from "./href";

describe("league links", () => {
  it("send a username to the league list as a query param", () => {
    expect(leaguesHref("test_user_1")).toBe("/leagues?username=test_user_1");
  });

  it("go to the bare picker without a username", () => {
    expect([leaguesHref(), leaguesHref(null), leaguesHref("")]).toEqual([
      "/leagues",
      "/leagues",
      "/leagues",
    ]);
  });

  it("carry the owner on a league link when known", () => {
    expect([leagueHref("123", "42"), leagueHref("123", null)]).toEqual([
      "/leagues/123?owner=42",
      "/leagues/123",
    ]);
  });

  it("build a team link with its roster id and owner", () => {
    expect([teamHref("123", 7, "42"), teamHref("123", 7)]).toEqual([
      "/leagues/123/teams/7?owner=42",
      "/leagues/123/teams/7",
    ]);
  });

  it("encode anything unexpected in an id instead of letting it change the path", () => {
    expect(leagueHref("a/b?c")).toBe("/leagues/a%2Fb%3Fc");
  });
});
