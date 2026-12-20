export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const logistic = (x: number) => 1 / (1 + Math.exp(-x));
export const round = (v: number, dp = 0) => {
  const f = 10 ** dp;
  return Math.round(v * f) / f;
};
export const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: readonly number[]) => (xs.length ? sum(xs) / xs.length : 0);

/** Saturating response: 1 - exp(-x / scale). Diminishing returns on spend. */
export const saturate = (x: number, scale: number) => (scale <= 0 ? 0 : 1 - Math.exp(-Math.max(0, x) / scale));

/** Quantile of a numeric sample (linear interpolation). */
export function quantile(sorted: readonly number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1];
  return next !== undefined ? sorted[base] + rest * (next - sorted[base]) : sorted[base];
}

export function summarise(sample: readonly number[]) {
  const s = [...sample].sort((a, b) => a - b);
  return {
    n: s.length,
    mean: mean(s),
    p10: quantile(s, 0.1),
    p25: quantile(s, 0.25),
    p50: quantile(s, 0.5),
    p75: quantile(s, 0.75),
    p80: quantile(s, 0.8),
    p90: quantile(s, 0.9),
    min: s[0],
    max: s[s.length - 1],
  };
}
export type Distribution = ReturnType<typeof summarise>;

/** Percentile rank of x within a sample (0..1). */
export function percentileRank(sample: readonly number[], x: number): number {
  if (!sample.length) return NaN;
  let below = 0,
    equal = 0;
  for (const v of sample) {
    if (v < x) below++;
    else if (v === x) equal++;
  }
  return (below + 0.5 * equal) / sample.length;
}

/** Herfindahl-Hirschman index of shares (0..1). 1 = full concentration. */
export const hhi = (shares: readonly number[]) => {
  const t = sum(shares);
  if (t <= 0) return 1;
  return sum(shares.map((s) => (s / t) ** 2));
};

/** Deep clone for plain JSON-serialisable state. */
export function cloneState<T>(v: T): T {
  return structuredClone(v);
}
