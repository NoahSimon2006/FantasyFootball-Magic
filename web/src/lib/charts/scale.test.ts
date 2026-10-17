import { describe, expect, it } from "vitest";

import { linearScale, niceTicks } from "./scale";

describe("linearScale", () => {
  it("maps the domain ends to the range ends and interpolates between", () => {
    const x = linearScale([90, 130], [0, 400]);
    expect(x(90)).toBe(0);
    expect(x(130)).toBe(400);
    expect(x(110)).toBe(200);
  });

  it("supports a descending range, as an SVG y axis needs", () => {
    const y = linearScale([0, 10], [100, 0]);
    expect(y(0)).toBe(100);
    expect(y(10)).toBe(0);
    expect(y(2.5)).toBe(75);
  });

  it("extrapolates outside the domain unless clamping is on", () => {
    expect(linearScale([0, 10], [0, 100])(15)).toBe(150);
    const clamped = linearScale([0, 10], [0, 100], { clamp: true });
    expect(clamped(15)).toBe(100);
    expect(clamped(-5)).toBe(0);
  });

  it("clamps correctly when the range is descending", () => {
    const y = linearScale([0, 10], [100, 0], { clamp: true });
    expect(y(20)).toBe(0);
    expect(y(-20)).toBe(100);
  });

  it("maps every value to the middle of the range when the domain is a single point", () => {
    const x = linearScale([50, 50], [0, 300]);
    expect(x(50)).toBe(150);
    expect(x(10)).toBe(150);
    expect(Number.isNaN(x(50))).toBe(false);
  });
});

describe("niceTicks", () => {
  it("returns round numbers inside the bounds", () => {
    expect(niceTicks(0, 100, 5)).toEqual([0, 20, 40, 60, 80, 100]);
    // Span 34.4 / 5 = 6.88 per tick, under √50, so the step is 5, not 10.
    expect(niceTicks(93.4, 127.8, 5)).toEqual([
      95, 100, 105, 110, 115, 120, 125,
    ]);
    expect(niceTicks(93.4, 127.8, 3)).toEqual([100, 110, 120]);
  });

  it("picks steps of 1, 2 or 5 times a power of ten", () => {
    expect(niceTicks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(niceTicks(0, 10, 2)).toEqual([0, 5, 10]);
    expect(niceTicks(0, 1000, 10)).toEqual([
      0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000,
    ]);
  });

  it("prints decimal ticks without floating-point noise", () => {
    expect(niceTicks(0.1, 0.35, 5)).toEqual([0.1, 0.15, 0.2, 0.25, 0.3, 0.35]);
  });

  it("handles negative ranges and never yields -0", () => {
    const ticks = niceTicks(-3, 3, 6);
    expect(ticks).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    expect(Object.is(ticks[3], 0)).toBe(true);
  });

  it("accepts the bounds in either order", () => {
    expect(niceTicks(100, 0, 5)).toEqual(niceTicks(0, 100, 5));
  });

  it("returns the single value for an empty span and nothing for non-finite input", () => {
    expect(niceTicks(42, 42)).toEqual([42]);
    expect(niceTicks(0, Number.NaN)).toEqual([]);
    expect(niceTicks(Number.NEGATIVE_INFINITY, 1)).toEqual([]);
  });

  it("treats a count below 1 as 1", () => {
    expect(niceTicks(0, 10, 0)).toEqual([0, 10]);
  });
});
