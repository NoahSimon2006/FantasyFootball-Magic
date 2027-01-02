import { describe, expect, it } from "vitest";

import {
  leagueTradeHref,
  parseTradeQuery,
  sharedTradeHref,
} from "./trade-href";

describe("leagueTradeHref", () => {
  it("puts both rosters and both sides' ids in the query", () => {
    expect(
      leagueTradeHref("123", { a: 1, b: 4, give: ["11", "12"], get: ["40"] }),
    ).toBe("/calculator?league=123&a=1&b=4&give=11,12&get=40");
  });

  it("only opens the league with nothing to prefill", () => {
    expect(leagueTradeHref("123", {})).toBe("/calculator?league=123");
  });
});

describe("sharedTradeHref", () => {
  it("carries the players and the format, and no league", () => {
    expect(
      sharedTradeHref(
        { teams: 10, ppr: 0.5, superflex: true },
        ["11"],
        ["40", "KC"],
      ),
    ).toBe("/calculator?teams=10&ppr=0.5&superflex=true&give=11&get=40,KC");
  });
});

describe("parseTradeQuery", () => {
  it("reads what leagueTradeHref wrote", () => {
    const query = new URL(
      `http://x${leagueTradeHref("1", { a: 1, b: 4, give: ["11", "KC"], get: ["40"] })}`,
    ).searchParams;

    expect(parseTradeQuery(Object.fromEntries(query))).toEqual({
      league: "1",
      a: 1,
      b: 4,
      give: ["11", "KC"],
      get: ["40"],
    });
  });

  it("drops malformed rosters and ids, duplicates, and anything past 10", () => {
    const many = Array.from({ length: 12 }, (_, i) => `${i + 1}`).join(",");

    expect(
      parseTradeQuery({
        league: "../x",
        a: "1e1",
        b: ["2", "3"],
        give: `5,5,<x>,${many}`,
      }),
    ).toEqual({
      league: undefined,
      a: undefined,
      b: 2,
      give: ["5", "1", "2", "3", "4", "6", "7", "8", "9", "10"],
      get: [],
    });
  });
});
