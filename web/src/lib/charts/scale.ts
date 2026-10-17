// Tiny chart math shared by the league charts (power bars, position strip). Hand-rolled
// instead of d3-scale: the charts need two functions, not a dependency.

export interface LinearScaleOptions {
  /** Pin outputs to the range, so an out-of-domain value can't draw outside the chart. */
  clamp?: boolean;
}

/** Maps a number in `domain` to the matching point in `range`. */
export type LinearScale = (value: number) => number;

/**
 * A linear map from `domain` to `range`. Either pair may be descending (e.g. an SVG y axis).
 *
 * A degenerate domain (both ends equal, as when every team scores the same) maps every
 * value to the middle of the range instead of dividing by zero, so a chart of a tied
 * league still draws, centred, with no NaN.
 */
export function linearScale(
  domain: readonly [number, number],
  range: readonly [number, number],
  { clamp = false }: LinearScaleOptions = {},
): LinearScale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  const lo = Math.min(r0, r1);
  const hi = Math.max(r0, r1);

  return (value: number) => {
    const out =
      span === 0 ? (r0 + r1) / 2 : r0 + ((value - d0) / span) * (r1 - r0);
    return clamp ? Math.min(hi, Math.max(lo, out)) : out;
  };
}

/**
 * Round-number tick values covering [min, max], roughly `count` of them, each a multiple
 * of 1, 2 or 5 times a power of ten (the d3 thresholds: √50, √10, √2). Only ticks inside
 * [min, max] are returned, ascending. The arguments may come in either order.
 *
 * Edge cases: min === max gives `[min]`; a non-finite bound gives `[]`; count < 1 counts as 1.
 */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (lo === hi) return [lo];

  const step = niceStep((hi - lo) / Math.max(1, Math.round(count)));
  // Decimals in the step, so 0.1 * 3 prints as 0.3, not 0.30000000000000004.
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  // The tolerance keeps a bound that is itself a tick: 0.35 / 0.05 is 6.999999999999999.
  const first = Math.ceil(lo / step - 1e-9);
  const last = Math.floor(hi / step + 1e-9);

  const ticks: number[] = [];
  for (let i = first; i <= last; i++) {
    // `+ 0` turns -0 into 0, so a tick at zero never renders as "-0".
    ticks.push(Number((i * step).toFixed(decimals)) + 0);
  }
  return ticks;
}

function niceStep(raw: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / magnitude;
  if (fraction >= Math.sqrt(50)) return 10 * magnitude;
  if (fraction >= Math.sqrt(10)) return 5 * magnitude;
  if (fraction >= Math.sqrt(2)) return 2 * magnitude;
  return magnitude;
}
