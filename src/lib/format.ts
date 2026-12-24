/** Number formatting shared by every view. Units are always explicit. */
export function money(v: number | null | undefined, symbol = '£', opts: { compact?: boolean; dp?: number } = {}): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const neg = v < 0;
  const a = Math.abs(v);
  let s: string;
  if (opts.compact !== false && a >= 1e9) s = `${(a / 1e9).toFixed(2)}bn`;
  else if (opts.compact !== false && a >= 1e6) s = `${(a / 1e6).toFixed(a >= 1e8 ? 0 : a >= 1e7 ? 1 : 2)}m`;
  else if (opts.compact !== false && a >= 1e4) s = `${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  else s = a.toLocaleString('en-GB', { maximumFractionDigits: opts.dp ?? 0 });
  return `${neg ? '−' : ''}${symbol}${s}`;
}

export function num(v: number | null | undefined, dp = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const s = Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return v < 0 ? `−${s}` : s;
}

export function compact(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (a >= 1e9) return `${sign}${(a / 1e9).toFixed(1)}bn`;
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(1)}m`;
  if (a >= 1e4) return `${sign}${(a / 1e3).toFixed(0)}k`;
  if (a >= 1e3) return `${sign}${(a / 1e3).toFixed(1)}k`;
  return `${sign}${a.toFixed(a < 10 && a % 1 ? 1 : 0)}`;
}

export function pct(v: number | null | undefined, dp = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(dp)}%`;
}

export function signed(v: number, f: (x: number) => string): string {
  if (!Number.isFinite(v)) return '—';
  return v > 0 ? `+${f(v)}` : v < 0 ? `−${f(-v)}` : f(0);
}

export const DIFFICULTY_LABEL: Record<string, string> = {
  foundation: 'Foundation',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
  executive: 'Executive',
};

export const DIFFICULTY_NOTE: Record<string, string> = {
  foundation: 'Guided. Lower volatility, shorter delays, more attention for investigation, no advanced events.',
  intermediate: 'Competing priorities and incomplete information. Standard volatility.',
  advanced: 'Information arrives a period late, estimates are noisier and advanced events can occur.',
  executive: 'Least attention, fastest-growing threats, longest delays, highest volatility.',
};

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
