// The heatmap's diverging color ramp: a z-score (a team's distance from its league's mean
// for one position group, in standard deviations) becomes one of the 7 `--color-heat-*`
// tokens in globals.css. Positive z (above the league) is blue, negative is orange, the
// same direction as rise/fall. The z only shades the cell; the headline is always the rank.

/** One step of the ramp, matching `--color-heat--3` .. `--color-heat-3`. */
export type HeatStep = -3 | -2 | -1 | 0 | 1 | 2 | 3;

/** Every step, most-below to most-above (legend order). */
export const HEAT_STEPS = [
  -3, -2, -1, 0, 1, 2, 3,
] as const satisfies readonly HeatStep[];

/**
 * Lower edges of steps 1, 2 and 3 on |z|. Intervals are half-open, [edge, next edge):
 *
 *   |z| < 0.25          → 0   (within a quarter of a σ: "about average", neutral)
 *   0.25 ≤ |z| < 0.75   → ±1
 *   0.75 ≤ |z| < 1.25   → ±2
 *   |z| ≥ 1.25          → ±3
 *
 * Half-σ wide bands centred on 0.5 and 1.0 σ. In a 12-team league with evenly spread
 * scores the extremes reach about ±1.6σ, so every step gets used; with a normal spread
 * roughly 20% of teams land in each outer band (|z| ≥ 1.25 → ~21% across both sides).
 */
export const HEAT_EDGES = [0.25, 0.75, 1.25] as const;

/**
 * The ramp step for a z-score. Symmetric: `heatStep(-z) === -heatStep(z)`. NaN maps to 0
 * (neutral) so a bad number never paints a cell as a strength or a weakness; ±Infinity
 * maps to ±3.
 */
export function heatStep(z: number): HeatStep {
  if (Number.isNaN(z)) return 0;
  const magnitude = Math.abs(z);
  const [one, two, three] = HEAT_EDGES;
  const step =
    magnitude >= three ? 3 : magnitude >= two ? 2 : magnitude >= one ? 1 : 0;
  if (step === 0) return 0; // Also keeps -0 out: a slightly negative z is plain 0.
  return z < 0 ? (-step as HeatStep) : step;
}

/** The CSS custom property name for a step, e.g. `--color-heat--2`. */
export function heatToken(step: HeatStep): `--color-heat-${HeatStep}` {
  return `--color-heat-${step}`;
}

/** A CSS value for a step, ready for `style={{ backgroundColor: heatVar(step) }}`. */
export function heatVar(step: HeatStep): `var(--color-heat-${HeatStep})` {
  return `var(${heatToken(step)})`;
}

/**
 * Tailwind background classes per step. Written out in full because Tailwind only
 * generates classes it finds as literal strings in the source; `bg-heat-${step}` would
 * silently produce no CSS.
 */
export const HEAT_BG_CLASS = {
  "-3": "bg-heat--3",
  "-2": "bg-heat--2",
  "-1": "bg-heat--1",
  "0": "bg-heat-0",
  "1": "bg-heat-1",
  "2": "bg-heat-2",
  "3": "bg-heat-3",
} as const satisfies Record<`${HeatStep}`, string>;

/** The Tailwind background class for a z-score, e.g. `heatBgClass(1.4) === "bg-heat-3"`. */
export function heatBgClass(z: number): string {
  return HEAT_BG_CLASS[`${heatStep(z)}`];
}
