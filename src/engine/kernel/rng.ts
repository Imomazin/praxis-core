/**
 * Deterministic random streams.
 *
 * Every stochastic draw in a Praxis simulation comes from a *named stream*
 * derived from (scenario seed, period, stream key). This matters for two
 * reasons:
 *
 *  1. Deterministic replay: the same seed and the same decisions always
 *     reproduce the same trajectory.
 *  2. Common random numbers: when a participant (or the counterfactual
 *     laboratory) changes one decision, the random draws for unrelated
 *     mechanisms do not shift. Differences between an original path and a
 *     counterfactual path are therefore attributable to the decision, not to
 *     a reshuffled random sequence.
 *
 * Generator: sfc32 seeded from a 128-bit cyrb128 hash of the stream key.
 */

function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703,
    h2 = 3144134277,
    h3 = 1013904242,
    h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export class Stream {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(key: string) {
    [this.a, this.b, this.c, this.d] = cyrb128(key);
    // Warm up so that similar keys diverge quickly.
    for (let i = 0; i < 12; i++) this.next();
  }

  /** Uniform in [0, 1). */
  next(): number {
    this.a >>>= 0;
    this.b >>>= 0;
    this.c >>>= 0;
    this.d >>>= 0;
    let t = (this.a + this.b) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.d = (this.d + 1) | 0;
    t = (t + this.d) | 0;
    this.c = (this.c + t) | 0;
    return (t >>> 0) / 4294967296;
  }

  uniform(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  /** Standard normal via Box-Muller. */
  normal(mean = 0, sd = 1): number {
    let u = this.next();
    if (u < 1e-12) u = 1e-12;
    const v = this.next();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** Multiplicative lognormal noise with E[x] = 1. */
  lognormalFactor(sigma: number): number {
    if (sigma <= 0) return 1;
    return Math.exp(this.normal(-0.5 * sigma * sigma, sigma));
  }

  /** Triangular distribution (min, mode, max). */
  triangular(min: number, mode: number, max: number): number {
    if (max <= min) return min;
    const u = this.next();
    const c = (mode - min) / (max - min);
    return u < c
      ? min + Math.sqrt(u * (max - min) * (mode - min))
      : max - Math.sqrt((1 - u) * (max - min) * (max - mode));
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }
}

/** A stream for a specific mechanism in a specific period of a specific run. */
export function stream(seed: number | string, period: number, key: string): Stream {
  return new Stream(`${seed}|${period}|${key}`);
}

/** Derive a stable integer seed (e.g. for Monte Carlo replicate n). */
export function deriveSeed(seed: number | string, salt: string | number): number {
  return cyrb128(`${seed}::${salt}`)[0] % 2147483647;
}
