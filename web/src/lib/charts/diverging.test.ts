import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  HEAT_BG_CLASS,
  HEAT_STEPS,
  heatBgClass,
  heatStep,
  heatToken,
  heatVar,
} from "./diverging";

describe("heatStep", () => {
  it("is neutral near the league mean", () => {
    expect(heatStep(0)).toBe(0);
    expect(heatStep(0.2499)).toBe(0);
    expect(heatStep(-0.2499)).toBe(0);
  });

  it("puts each edge in the stronger step (half-open bands)", () => {
    expect(heatStep(0.25)).toBe(1);
    expect(heatStep(0.7499)).toBe(1);
    expect(heatStep(0.75)).toBe(2);
    expect(heatStep(1.2499)).toBe(2);
    expect(heatStep(1.25)).toBe(3);
    expect(heatStep(4)).toBe(3);
  });

  it("is symmetric, with below-median teams on the negative (orange) side", () => {
    for (const z of [0.25, 0.5, 0.75, 1, 1.25, 2]) {
      expect(heatStep(-z)).toBe(-heatStep(z));
    }
    expect(heatStep(-1.25)).toBe(-3);
  });

  it("never returns -0", () => {
    expect(Object.is(heatStep(-0.1), 0)).toBe(true);
    expect(Object.is(heatStep(-0), 0)).toBe(true);
  });

  it("is neutral for NaN and saturates for infinities", () => {
    expect(heatStep(Number.NaN)).toBe(0);
    expect(heatStep(Number.POSITIVE_INFINITY)).toBe(3);
    expect(heatStep(Number.NEGATIVE_INFINITY)).toBe(-3);
  });
});

describe("token helpers", () => {
  it("name the matching custom property", () => {
    expect(heatToken(-3)).toBe("--color-heat--3");
    expect(heatToken(0)).toBe("--color-heat-0");
    expect(heatVar(2)).toBe("var(--color-heat-2)");
  });

  it("map a z-score straight to a Tailwind class", () => {
    expect(heatBgClass(1.4)).toBe("bg-heat-3");
    expect(heatBgClass(-0.5)).toBe("bg-heat--1");
    expect(heatBgClass(0)).toBe("bg-heat-0");
  });

  it("only name tokens that globals.css defines, and the positive side is blue", () => {
    const css = readFileSync(
      join(process.cwd(), "src", "app", "globals.css"),
      "utf8",
    );
    for (const step of HEAT_STEPS) {
      expect(css).toContain(`${heatToken(step)}:`);
      expect(HEAT_BG_CLASS[`${step}`]).toBe(`bg-heat-${step}`);
    }
    // The ramp direction this module promises: heat-3 is the blue end (blue channel
    // highest), heat--3 the orange end (red channel highest), in the light theme.
    const hex = (token: string) => {
      const match = css.match(new RegExp(`${token}:\\s*#([0-9a-f]{6})`, "i"));
      const value = match?.[1] ?? "000000";
      return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16));
    };
    const [r3, , b3] = hex("--color-heat-3");
    const [rm3, , bm3] = hex("--color-heat--3");
    expect(b3).toBeGreaterThan(r3);
    expect(rm3).toBeGreaterThan(bm3);
  });
});
