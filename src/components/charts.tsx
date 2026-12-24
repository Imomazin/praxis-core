'use client';
/**
 * PRAXIS chart kit (SVG). Every chart:
 *  - plots engine output only (no illustrative data),
 *  - has a hover layer (crosshair or per-mark tooltip),
 *  - offers its numbers as a table (screen readers and inspection),
 *  - uses the validated categorical order var(--s1..s4) by entity, never rank,
 *  - keeps text in text tokens, never series colours.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';

/**
 * Measure the chart's container so the SVG coordinate system matches CSS
 * pixels. Text and stroke sizes then stay as designed at every width instead
 * of scaling up on wide screens or down on narrow ones.
 */
function useChartWidth(fallback = 640): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      const cw = Math.round(e.contentRect.width);
      if (cw > 0) setW(Math.max(280, cw));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export interface Series {
  id: string;
  label: string;
  values: (number | null)[];
  /** Categorical slot 1..4 (fixed per entity). */
  slot?: 1 | 2 | 3 | 4;
  dashed?: boolean;
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (min === max) {
    const d = Math.abs(min) || 1;
    min -= d * 0.5;
    max += d * 0.5;
  }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const norm = step0 / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  const ticks: number[] = [];
  // Always include the outer ticks. The former half-step loop could omit
  // the upper bound, plotting the largest observation outside the chart.
  for (let i = first; i <= last; i++) ticks.push(i * step);
  return ticks;
}

export function TableToggle({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <div className="chart-tools">
        <button type="button" className="link-btn tiny muted" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
          {open ? 'Hide values' : 'Show values as a table'}
        </button>
      </div>
      <div id={id} hidden={!open} className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)" style={{ marginTop: 8 }}>
        <table className="data">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={i} className={i ? 'n' : undefined} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j} className="n">{c}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Line chart with crosshair
// ---------------------------------------------------------------------------

export function LineChart({
  title,
  xLabels,
  series,
  format,
  height = 220,
  reference,
  area = false,
  yMin,
  describe,
}: {
  title: string;
  xLabels: string[];
  series: Series[];
  format: (v: number) => string;
  height?: number;
  reference?: { value: number; label: string };
  area?: boolean;
  yMin?: number;
  describe?: string;
}) {
  const [box, W] = useChartWidth();
  const H = height;
  const m = { t: 12, r: 16, b: 26, l: 56 };
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null && Number.isFinite(v)));
  if (reference) all.push(reference.value);
  const lo = Math.min(yMin ?? Infinity, ...all, all.length ? Infinity : 0);
  const hi = Math.max(...all, all.length ? -Infinity : 1);
  const ticks = niceTicks(Math.min(lo, hi), hi);
  const y0 = ticks[0];
  const y1 = ticks[ticks.length - 1];
  const n = Math.max(1, xLabels.length - 1);
  const x = (i: number) => m.l + ((W - m.l - m.r) * i) / n;
  const y = (v: number) => m.t + (H - m.t - m.b) * (1 - (v - y0) / (y1 - y0 || 1));
  const path = (vals: (number | null)[]) => {
    let d = '';
    vals.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) return;
      d += `${d && vals[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    });
    return d;
  };
  const labelEvery = Math.ceil(xLabels.length / 8);
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - m.l) / (W - m.l - m.r)) * n);
    setHover(Math.max(0, Math.min(xLabels.length - 1, i)));
  };
  const hx = hover !== null ? x(hover) : 0;
  return (
    <figure style={{ margin: 0 }}>
      <figcaption className="sr-only">{describe ?? title}</figcaption>
      <div className="chart-box" ref={box}>
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. ${describe ?? ''}`}>
          {ticks.map((t) => (
            <g key={t} className="axis">
              <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} />
              <text x={m.l - 8} y={y(t) + 4} textAnchor="end">
                {format(t)}
              </text>
            </g>
          ))}
          {xLabels.map((l, i) =>
            i % labelEvery === 0 || i === xLabels.length - 1 ? (
              <text key={i} x={x(i)} y={H - 6} textAnchor="middle">
                {l}
              </text>
            ) : null,
          )}
          {reference ? (
            <g>
              <line className="refline" x1={m.l} x2={W - m.r} y1={y(reference.value)} y2={y(reference.value)} />
              <text x={W - m.r} y={y(reference.value) - 5} textAnchor="end">
                {reference.label} {format(reference.value)}
              </text>
            </g>
          ) : null}
          {series.map((s, si) => {
            const color = `var(--s${s.slot ?? ((si % 4) + 1)})`;
            const d = path(s.values);
            const lastIdx = s.values.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0).pop();
            return (
              <g key={s.id}>
                {area && series.length === 1 && d ? (
                  <path className="area" d={`${d}L${x(lastIdx ?? 0)},${y(Math.max(y0, 0))}L${x(s.values.findIndex((v) => v !== null))},${y(Math.max(y0, 0))}Z`} fill={color} />
                ) : null}
                <path className="series-line" d={d} stroke={color} strokeDasharray={s.dashed ? '5 4' : undefined} />
                {lastIdx !== undefined && s.values[lastIdx] !== null ? <circle className="marker" cx={x(lastIdx)} cy={y(s.values[lastIdx] as number)} r={4} fill={color} /> : null}
              </g>
            );
          })}
          {hover !== null ? (
            <g pointerEvents="none">
              <line x1={hx} x2={hx} y1={m.t} y2={H - m.b} stroke="var(--ink-3)" strokeWidth={1} />
              {series.map((s, si) =>
                s.values[hover] !== null && s.values[hover] !== undefined ? (
                  <circle key={s.id} className="marker" cx={hx} cy={y(s.values[hover] as number)} r={4.5} fill={`var(--s${s.slot ?? ((si % 4) + 1)})`} />
                ) : null,
              )}
            </g>
          ) : null}
          <rect className="hit" x={m.l - 10} y={0} width={W - m.l - m.r + 20} height={H} onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
        {hover !== null ? (
          <div className="chart-tooltip" style={{ left: `${(hx / W) * 100}%`, top: 0, transform: hx > W * 0.6 ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }}>
            <div style={{ fontWeight: 600, marginBottom: 2 }}>{xLabels[hover]}</div>
            {series.map((s, si) => (
              <div key={s.id} className="row" style={{ gap: 6 }}>
                <span className="swatch" style={{ width: 10, height: 3, background: `var(--s${s.slot ?? ((si % 4) + 1)})`, display: 'inline-block' }} />
                <span>{s.label}</span>
                <span className="num" style={{ marginLeft: 'auto' }}>
                  {s.values[hover] === null || s.values[hover] === undefined ? '—' : format(s.values[hover] as number)}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {series.length > 1 ? (
        <div className="chart-legend" aria-hidden="true">
          {series.map((s, si) => (
            <span key={s.id} className="key">
              <span className="swatch" style={{ background: `var(--s${s.slot ?? ((si % 4) + 1)})` }} />
              {s.label}
            </span>
          ))}
        </div>
      ) : null}
      <TableToggle
        caption={title}
        head={['Period', ...series.map((s) => s.label)]}
        rows={xLabels.map((l, i) => [l, ...series.map((s) => (s.values[i] === null || s.values[i] === undefined ? '—' : format(s.values[i] as number)))])}
      />
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Interval chart for Monte Carlo distributions
// ---------------------------------------------------------------------------

export interface IntervalRow {
  label: string;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  reference?: number;
  referenceLabel?: string;
}

export function IntervalChart({ title, rows, format, note }: { title: string; rows: IntervalRow[]; format: (v: number) => string; note?: ReactNode }) {
  const [hover, setHover] = useState<number | null>(null);
  return (
    <figure style={{ margin: 0 }}>
      <figcaption className="sr-only">{title}</figcaption>
      <div className="stack" role="list" aria-label={title}>
        {rows.map((r, i) => {
          const lo = Math.min(r.p10, r.reference ?? r.p10);
          const hi = Math.max(r.p90, r.reference ?? r.p90);
          const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.1 || 1;
          const a = lo - pad;
          const b = hi + pad;
          const X = (v: number) => `${((v - a) / (b - a)) * 100}%`;
          return (
            <div key={r.label} role="listitem" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} style={{ position: 'relative' }}>
              <div className="row-between small">
                <span className="ink2">{r.label}</span>
                <span className="num">
                  {format(r.p50)} <span className="muted tiny">median</span>
                </span>
              </div>
              <div style={{ position: 'relative', height: 22, marginTop: 4 }} aria-hidden="true">
                <div style={{ position: 'absolute', top: 10, height: 2, left: X(r.p10), right: `calc(100% - ${X(r.p90)})`, background: 'var(--rule-strong)' }} />
                <div style={{ position: 'absolute', top: 5, height: 12, left: X(r.p25), right: `calc(100% - ${X(r.p75)})`, background: 'color-mix(in srgb, var(--s1) 28%, transparent)', borderRadius: 3 }} />
                <div style={{ position: 'absolute', top: 2, height: 18, width: 2, left: X(r.p50), background: 'var(--s1)' }} />
                {r.reference !== undefined ? <div style={{ position: 'absolute', top: 0, height: 22, width: 0, left: X(r.reference), borderLeft: '1.5px dashed var(--ref)' }} /> : null}
              </div>
              <div className="row-between tiny muted num">
                <span>{format(r.p10)}</span>
                <span>{format(r.p90)}</span>
              </div>
              {hover === i ? (
                <div className="chart-tooltip" style={{ right: 0, top: -6, transform: 'translateY(-100%)' }}>
                  <div className="num">10th {format(r.p10)} · 25th {format(r.p25)} · median {format(r.p50)} · 75th {format(r.p75)} · 90th {format(r.p90)}</div>
                  {r.reference !== undefined ? (
                    <div className="num">
                      {r.referenceLabel ?? 'Reference'} {format(r.reference)}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {note ? <p className="tiny muted" style={{ marginTop: 8 }}>{note}</p> : null}
      <TableToggle caption={title} head={['Metric', '10th', '25th', 'Median', '75th', '90th']} rows={rows.map((r) => [r.label, format(r.p10), format(r.p25), format(r.p50), format(r.p75), format(r.p90)])} />
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Waterfall (attribution of a change to decision categories)
// ---------------------------------------------------------------------------

export function Waterfall({ title, start, end, steps, format }: { title: string; start: { label: string; value: number }; end: { label: string; value: number }; steps: { label: string; value: number; note?: string }[]; format: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useChartWidth();
  const rowH = 30;
  const items = useMemo(() => {
    let run = start.value;
    const out: { label: string; from: number; to: number; kind: 'total' | 'up' | 'down'; note?: string; value: number }[] = [{ label: start.label, from: 0, to: start.value, kind: 'total', value: start.value }];
    for (const s of steps) {
      out.push({ label: s.label, from: run, to: run + s.value, kind: s.value >= 0 ? 'up' : 'down', note: s.note, value: s.value });
      run += s.value;
    }
    out.push({ label: end.label, from: 0, to: end.value, kind: 'total', value: end.value });
    return out;
  }, [start, end, steps]);
  const vals = items.flatMap((i) => [i.from, i.to]);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals);
  const L = 170;
  const R = 90;
  const X = (v: number) => L + ((W - L - R) * (v - lo)) / (hi - lo || 1);
  const H = items.length * rowH + 10;
  return (
    <figure style={{ margin: 0 }}>
      <figcaption className="sr-only">{title}</figcaption>
      <div className="chart-box" ref={box}>
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          <line x1={X(0)} x2={X(0)} y1={0} y2={H} stroke="var(--grid)" />
          {items.map((it, i) => {
            const yy = i * rowH + 6;
            const x0 = X(Math.min(it.from, it.to));
            const w = Math.max(1, Math.abs(X(it.to) - X(it.from)));
            const fill = it.kind === 'total' ? 'var(--ink-3)' : it.kind === 'up' ? 'var(--s3)' : 'var(--s2)';
            return (
              <g key={i} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                <rect x={0} y={yy - 3} width={W} height={rowH} fill="transparent" />
                <text x={L - 10} y={yy + 14} textAnchor="end" style={{ fill: 'var(--ink-2)', fontSize: 12.5 }}>
                  {it.label}
                </text>
                <rect x={x0} y={yy + 2} width={w} height={18} rx={3} fill={fill} opacity={hover === null || hover === i ? 1 : 0.55} />
                <text x={Math.max(X(it.from), X(it.to)) + 6} y={yy + 15} style={{ fontFamily: 'var(--font-mono)', fill: 'var(--ink-2)' }}>
                  {it.kind === 'total' ? format(it.value) : `${it.value >= 0 ? '+' : '−'}${format(Math.abs(it.value))}`}
                </text>
                {i < items.length - 1 && it.kind !== 'total' ? <line x1={X(it.to)} x2={X(it.to)} y1={yy + 20} y2={yy + rowH + 2} stroke="var(--rule-strong)" strokeDasharray="2 2" /> : null}
              </g>
            );
          })}
        </svg>
        {hover !== null && items[hover].note ? (
          <div className="chart-tooltip" style={{ left: '30%', top: hover * rowH + 30 }}>
            {items[hover].note}
          </div>
        ) : null}
      </div>
      <div className="chart-legend" aria-hidden="true">
        <span className="key"><span className="swatch" style={{ background: 'var(--s3)', height: 10 }} /> Raised the result</span>
        <span className="key"><span className="swatch" style={{ background: 'var(--s2)', height: 10 }} /> Lowered the result</span>
        <span className="key"><span className="swatch" style={{ background: 'var(--ink-3)', height: 10 }} /> Totals</span>
      </div>
      <TableToggle caption={title} head={['Step', 'Change', 'Running total']} rows={items.map((i) => [i.label, i.kind === 'total' ? '' : format(i.value), format(i.to)])} />
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Sparkline (stat tiles)
// ---------------------------------------------------------------------------

export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null;
  const W = 100;
  const H = 26;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((W - 4) * i) / (values.length - 1) + 2},${H - 3 - ((H - 6) * (v - lo)) / (hi - lo || 1)}`).join('');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`${label} trend`} style={{ display: 'block', marginTop: 6 }}>
      <path d={d} fill="none" stroke="var(--s1)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
