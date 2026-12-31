import { describe, expect, it } from "vitest";

import { daysBetween, isLongGap } from "./types";

describe("daysBetween", () => {
  it("counts whole calendar days, across months and years", () => {
    expect(daysBetween("2026-10-16", "2026-12-31")).toBe(76);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  });

  it("is null when a date can't be read", () => {
    expect(daysBetween("not a date", "2026-12-31")).toBeNull();
  });
});

describe("isLongGap", () => {
  it("starts at double the window asked for", () => {
    expect([isLongGap(13, 7), isLongGap(14, 7)]).toEqual([false, true]);
  });
});
