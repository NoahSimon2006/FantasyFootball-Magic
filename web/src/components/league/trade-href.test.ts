import { describe, expect, it } from "vitest";

import { parseTradeQuery, tradeBuilderHref } from "./trade-href";

describe("tradeBuilderHref", () => {
  it("puts both rosters and both sides' ids in the query", () => {
    expect(
      tradeBuilderHref("123", { a: 1, b: 4, give: ["11", "12"], get: ["40"] }),
    ).toBe("/leagues/123/trade?a=1&b=4&give=11,12&get=40");
  });

  it("is the bare builder path with nothing to prefill", () => {
    expect(tradeBuilderHref("123", {})).toBe("/leagues/123/trade");
  });
});

describe("parseTradeQuery", () => {
  it("reads what tradeBuilderHref wrote", () => {
    const query = new URL(
      `http://x${tradeBuilderHref("1", { a: 1, b: 4, give: ["11", "KC"], get: ["40"] })}`,
    ).searchParams;

    expect(parseTradeQuery(Object.fromEntries(query))).toEqual({
      a: 1,
      b: 4,
      give: ["11", "KC"],
      get: ["40"],
    });
  });

  it("drops malformed rosters and ids, duplicates, and anything past 10", () => {
    const many = Array.from({ length: 12 }, (_, i) => `${i + 1}`).join(",");

    expect(
      parseTradeQuery({ a: "1e1", b: ["2", "3"], give: `5,5,<x>,${many}` }),
    ).toEqual({
      a: undefined,
      b: 2,
      give: ["5", "1", "2", "3", "4", "6", "7", "8", "9", "10"],
      get: [],
    });
  });
});
