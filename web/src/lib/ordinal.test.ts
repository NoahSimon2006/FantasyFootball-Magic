import { describe, expect, it } from "vitest";

import { ordinal } from "./ordinal";

describe("ordinal", () => {
  it.each([
    [1, "1st"],
    [2, "2nd"],
    [3, "3rd"],
    [4, "4th"],
    [10, "10th"],
    [11, "11th"],
    [12, "12th"],
    [13, "13th"],
    [14, "14th"],
    [21, "21st"],
    [22, "22nd"],
    [23, "23rd"],
    [101, "101st"],
    [111, "111th"],
    [112, "112th"],
    [0, "0th"],
  ])("ordinal(%i) is %s", (rank, expected) => {
    expect(ordinal(rank)).toBe(expected);
  });

  it("prefixes tied ranks with T-", () => {
    expect(ordinal(3, true)).toBe("T-3rd");
    expect(ordinal(1, true)).toBe("T-1st");
    expect(ordinal(12, true)).toBe("T-12th");
    expect(ordinal(3, false)).toBe("3rd");
  });

  it("returns non-ranks as plain text", () => {
    expect(ordinal(2.5)).toBe("2.5");
    expect(ordinal(-1)).toBe("-1");
    expect(ordinal(Number.NaN, true)).toBe("NaN");
  });
});
