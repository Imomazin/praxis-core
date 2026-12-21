'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { findScenario, initState, defaultsFor } from '@/engine/registry';
import { previewDecisions, type PreviewResult } from '@/engine/core/analysis';
import type { CoreConfig, CoreDecisions, CoreState } from '@/engine/core/types';
import { IntervalChart } from '@/components/charts';
import { money, pct } from '@/lib/format';

/**
 * Homepage demonstration: the production engine, in the browser, previewing
 * one quarter of the Kestrel scenario across 120 random worlds. Nothing is
 * sent anywhere.
 */
export default function EnginePreview() {
  const entry = findScenario('core-kestrel')!;
  const config = entry.config as CoreConfig;
  const state = useMemo(() => initState('core', config, { scenarioId: entry.meta.id, scenarioVersion: entry.meta.version, seed: 2027, difficulty: 'intermediate' }) as CoreState, [config, entry.meta]);
  const base = useMemo(() => defaultsFor('core', config, state) as CoreDecisions, [config, state]);
  const product = config.products.find((p) => !p.locked)!;
  const basePrice = base.commercial.products[product.id].price;
  const baseMkt = base.commercial.products[product.id].marketing;
  const [price, setPrice] = useState(basePrice);
  const [mkt, setMkt] = useState(baseMkt);
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const cur = config.currencySymbol;
  const run = () => {
    setBusy(true);
    setTimeout(() => {
      const d = JSON.parse(JSON.stringify(base)) as CoreDecisions;
      d.commercial.products[product.id].price = price;
      d.commercial.products[product.id].marketing = mkt;
      setResult(previewDecisions(config, state, d, 120));
      setBusy(false);
    }, 20);
  };
  return (
    <div className="panel stack-lg lab-core">
      <div className="row-between">
        <span className="tag tag-warn">Demonstration · computed in your browser</span>
        <span className="tiny muted">{entry.meta.title} · opening quarter · seed 2027</span>
      </div>
      <div className="decision-grid">
        <div className="field">
          <label htmlFor="pv-price">
            {product.name} price: <span className="num">{money(price, cur, { compact: false, dp: 2 })}</span>
          </label>
          <input id="pv-price" type="range" min={basePrice * 0.7} max={basePrice * 1.3} step={basePrice / 100} value={price} onChange={(e) => { setPrice(Number(e.target.value)); setResult(null); }} />
        </div>
        <div className="field">
          <label htmlFor="pv-mkt">
            Marketing this quarter: <span className="num">{money(mkt, cur)}</span>
          </label>
          <input id="pv-mkt" type="range" min={0} max={Math.max(1, baseMkt * 3)} step={Math.max(1000, Math.round(baseMkt / 20))} value={mkt} onChange={(e) => { setMkt(Number(e.target.value)); setResult(null); }} />
        </div>
      </div>
      <div className="row">
        <button type="button" className="btn btn-lab" onClick={run} disabled={busy}>
          {busy ? <span className="spinner" aria-hidden="true" /> : null}
          Simulate 120 possible quarters
        </button>
        <span className="small muted">Every other decision stays at the opening plan.</span>
      </div>
      {result ? (
        <div className="stack fade-in">
          <IntervalChart
            title="Outcome ranges for the next quarter"
            format={(v) => money(v, cur)}
            note="Thin line: 10th to 90th percentile across 120 simulated worlds. Shaded band: middle half. Dashed line: reference."
            rows={[
              { label: 'Revenue', ...result.metrics.revenue },
              { label: 'Net income', ...result.metrics.netIncome, reference: 0, referenceLabel: 'Break-even' },
              { label: 'Closing cash', ...result.metrics.cash, reference: config.finance.minimumCash, referenceLabel: 'Minimum cash' },
            ]}
          />
          <p className="small">
            Chance of turning customers away: <b className="num">{pct(result.probabilityStockout)}</b> · chance of drawing the revolving credit facility: <b className="num">{pct(result.probabilityRevolver)}</b>
          </p>
          <p className="small">
            This is a range, not a forecast. <Link href="/demo/core-kestrel">Run the whole company</Link> to see how the quarter actually unfolds, and why.
          </p>
        </div>
      ) : null}
    </div>
  );
}
