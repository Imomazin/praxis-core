/**
 * Investment appraisal: NPV, IRR, payback and discounted payback.
 *
 * Conventions (stated, because textbooks differ):
 * - `flows[0]` occurs now (time 0) and is not discounted; `flows[t]` occurs at
 *   the end of period t. The rate is per period, matching the flows.
 * - IRR is the rate in (-0.99, 10] per period at which NPV is zero. Cash-flow
 *   patterns with no sign change have no IRR; patterns with several sign
 *   changes can have several, and we report the one nearest to zero together
 *   with a warning rather than pretend it is unique.
 *
 * Pure functions; no randomness; no rounding until presentation.
 */

export function npv(ratePerPeriod: number, flows: number[]): number {
  if (ratePerPeriod <= -1) throw new RangeError('Discount rate must be greater than -100%.');
  let v = 0;
  for (let t = 0; t < flows.length; t++) v += flows[t] / Math.pow(1 + ratePerPeriod, t);
  return v;
}

export function signChanges(flows: number[]): number {
  let changes = 0;
  let last = 0;
  for (const f of flows) {
    if (f === 0) continue;
    const s = Math.sign(f);
    if (last !== 0 && s !== last) changes++;
    last = s;
  }
  return changes;
}

export interface IrrResult {
  /** Per-period IRR, or null when none exists in the search range. */
  irr: number | null;
  /** More than one sign change: other IRRs may exist. */
  multiple: boolean;
  reason?: string;
}

/**
 * Find all sign changes of NPV(r) on a grid, then bisect each bracket to
 * 1e-12. Bisection is slow but cannot diverge, which Newton's method can.
 */
export function irr(flows: number[]): IrrResult {
  const changes = signChanges(flows);
  if (changes === 0) return { irr: null, multiple: false, reason: 'The cash flows never change sign, so no rate makes the NPV zero.' };
  const lo = -0.99;
  const hi = 10;
  const steps = 2000;
  const roots: number[] = [];
  let a = lo;
  let fa = npv(a, flows);
  for (let i = 1; i <= steps; i++) {
    const b = lo + ((hi - lo) * i) / steps;
    const fb = npv(b, flows);
    if (fa === 0) roots.push(a);
    else if (Math.sign(fa) !== Math.sign(fb) && fb !== 0) {
      let x0 = a;
      let x1 = b;
      let f0 = fa;
      for (let k = 0; k < 200 && x1 - x0 > 1e-12; k++) {
        const m = (x0 + x1) / 2;
        const fm = npv(m, flows);
        if (Math.sign(fm) === Math.sign(f0)) {
          x0 = m;
          f0 = fm;
        } else x1 = m;
      }
      roots.push((x0 + x1) / 2);
    }
    a = b;
    fa = fb;
  }
  if (fa === 0) roots.push(a);
  if (!roots.length) return { irr: null, multiple: changes > 1, reason: 'No rate between -99% and 1000% per period makes the NPV zero.' };
  roots.sort((x, y) => Math.abs(x) - Math.abs(y));
  return { irr: roots[0], multiple: changes > 1 || roots.length > 1, reason: roots.length > 1 ? `Several rates make the NPV zero (${roots.length} found); IRR is not a reliable guide here, use NPV.` : changes > 1 ? 'The cash flows change sign more than once; other IRRs may exist. Use NPV.' : undefined };
}

/** Periods until cumulative cash turns non-negative, interpolated within the period. Null if never. */
export function payback(flows: number[], ratePerPeriod = 0): number | null {
  let cum = 0;
  for (let t = 0; t < flows.length; t++) {
    const f = flows[t] / Math.pow(1 + ratePerPeriod, t);
    const before = cum;
    cum += f;
    if (cum >= 0 && t > 0 && before < 0) return t - 1 + -before / f;
    if (cum >= 0 && t === 0) return 0;
  }
  return null;
}

/** Convert an annual rate to the equivalent compound rate per quarter. */
export const annualToQuarterly = (annual: number) => Math.pow(1 + annual, 1 / 4) - 1;
/** Convert a quarterly rate to the equivalent compound annual rate. */
export const quarterlyToAnnual = (q: number) => Math.pow(1 + q, 4) - 1;
