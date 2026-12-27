'use client';

/**
 * Finance command room. Every figure is recomputed from the reconciled
 * statements (src/engine/finance/analytics.ts); nothing here is estimated or
 * invented. The business-case calculator uses only the learner's own forecast.
 */
import { useMemo, useState } from 'react';
import type { CoreConfig, PeriodRecord } from '@/engine/core/types';
import { financeView } from '@/engine/finance/analytics';
import { capitalChargeRate } from '@/engine/finance/rates';
import { npv, irr, payback, quarterlyToAnnual } from '@/engine/finance/appraisal';
import { LineChart, Waterfall } from '@/components/charts';
import { StatementsView } from '@/workspace/common';
import { BudgetVarianceView } from '@/workspace/DebtBudget';
import { money, pct, signed } from '@/lib/format';

type Initiative = { id: string; name: string; budget: number; plannedQuarters: number };

export function FinanceRoom({ ent, history, initiatives }: { ent: Pick<CoreConfig, 'finance' | 'currencySymbol'>; history: PeriodRecord[]; initiatives: Initiative[] }) {
  const cur = ent.currencySymbol;
  const fv = useMemo(() => financeView(ent, history), [ent, history]);
  const last = history.at(-1);
  const m = (v: number) => money(v, cur, { compact: true });
  const rate = capitalChargeRate(ent);

  if (!last) {
    return (
      <section className="panel stack">
        <h2 style={{ fontSize: 18 }}>Finance</h2>
        <p className="small muted">Returns, covenants and variances appear once quarter 1 has closed. You can already appraise an initiative below.</p>
        <BusinessCase cur={cur} rate={rate} initiatives={initiatives} />
      </section>
    );
  }

  const v = fv.value.at(-1)!;
  const cov = fv.covenant!;
  const variance = fv.variance;

  return (
    <div className="stack" style={{ gap: 'var(--s-5)' }}>
      <div className="cmd-rooms split">
        <section className="panel stack" aria-labelledby="fin-value-h">
          <div className="panel-head">
            <h2 id="fin-value-h" style={{ fontSize: 18 }}>Value creation</h2>
            <span className="cmd-eyebrow">{last.label}</span>
          </div>
          <p className="small">
            Return on capital employed was <strong>{pct(v.roicAnnual, 1)}</strong> a year against the board&apos;s required return of <strong>{pct(v.hurdleAnnual, 0)}</strong>.{' '}
            {v.spread >= 0 ? 'The business earned more than its capital costs this quarter.' : 'The business earned less than its capital costs this quarter, so it destroyed value even if it made an accounting profit.'}
          </p>
          <Waterfall
            title={`Economic profit, ${last.label}`}
            start={{ label: 'NOPAT', value: v.nopat }}
            steps={[{ label: 'Capital charge', value: -v.capitalCharge, note: `${m(v.capitalEmployed)} capital employed × ${pct(rate, 1)}` }]}
            end={{ label: 'Economic profit', value: v.economicProfit }}
            format={m}
          />
          {fv.value.length > 1 ? (
            <LineChart
              title="Return on capital employed (annualised)"
              xLabels={fv.value.map((x) => x.label)}
              series={[{ id: 'roic', label: 'ROIC', values: fv.value.map((x) => x.roicAnnual), slot: 1 }]}
              reference={{ value: v.hurdleAnnual, label: `Required return ${pct(v.hurdleAnnual, 0)}` }}
              format={(x) => pct(x, 0)}
              height={180}
              describe="Return on capital employed each quarter against the board's required return."
            />
          ) : null}
          <p className="tiny muted">
            NOPAT is EBIT after tax at {pct(ent.finance.taxRate, 0)}. Capital employed is total assets less trade payables. The required return is a scenario assumption set by the board, not an estimate of any real firm&apos;s cost of capital. Economic profit to date: {m(fv.cumulativeEconomicProfit)}.
          </p>
        </section>

        <section className="panel stack" aria-labelledby="fin-cov-h">
          <div className="panel-head">
            <h2 id="fin-cov-h" style={{ fontSize: 18 }}>Covenants and liquidity</h2>
            <span className={`tag ${cov.breached ? 'tag-crit' : cov.debtHeadroom !== null && cov.debtHeadroom < cov.trailingEbitdaAnnual * 0.5 ? 'tag-warn' : 'tag-good'}`}>
              {cov.breached ? '✕ Covenant breached' : cov.debtHeadroom !== null && cov.debtHeadroom < cov.trailingEbitdaAnnual * 0.5 ? '! Headroom tight' : '✓ Within covenant'}
            </span>
          </div>
          <Gauge
            label="Debt to trailing EBITDA"
            value={cov.leverage}
            limit={cov.maxLeverage}
            format={(x) => `${x.toFixed(2)}×`}
            note={
              cov.leverage === null
                ? 'Trailing EBITDA is not positive, so the ratio cannot be computed; lenders treat this as a breach while debt is outstanding.'
                : `Limit ${cov.maxLeverage.toFixed(1)}×. Debt ${m(cov.debt)}; trailing EBITDA ${m(cov.trailingEbitdaAnnual)} a year (${cov.quartersInTrailing} quarter${cov.quartersInTrailing === 1 ? '' : 's'}, annualised). ${cov.debtHeadroom !== null ? (cov.debtHeadroom >= 0 ? `The covenant allows about ${m(cov.debtHeadroom)} more debt.` : `Debt is ${m(-cov.debtHeadroom)} above the limit.`) : ''}`
            }
            higherIsWorse
          />
          <Gauge
            label="Cash against the minimum operating balance"
            value={cov.cash}
            limit={cov.minimumCash}
            format={m}
            note={cov.cashHeadroom >= 0 ? `${m(cov.cashHeadroom)} above the ${m(cov.minimumCash)} floor. Below it, the bank lends automatically at the emergency rate.` : `${m(-cov.cashHeadroom)} below the ${m(cov.minimumCash)} floor: emergency borrowing is costing ${pct(ent.finance.emergencyRate, 0)} a year.`}
          />
          <table className="data">
            <caption>Cash generation, {last.label}</caption>
            <tbody>
              <tr><td>Operating cash flow</td><td className="n">{m(v.operatingCashFlow)}</td></tr>
              <tr className="indent"><td>Capital expenditure</td><td className="n">{m(-v.capex)}</td></tr>
              <tr className="total"><td>Free cash flow</td><td className="n">{m(v.freeCashFlow)}</td></tr>
              <tr className="sub"><td>Interest cover (EBIT ÷ interest)</td><td className="n">{cov.interestCover === null ? 'no interest' : `${cov.interestCover.toFixed(1)}×`}</td></tr>
              <tr className="sub"><td>Cash conversion cycle</td><td className="n">{Math.round(last.kpis.cashConversionDays)} days</td></tr>
            </tbody>
          </table>
        </section>
      </div>

      {variance ? (
        <section className="panel stack" aria-labelledby="fin-var-h">
          <div className="panel-head">
            <h2 id="fin-var-h" style={{ fontSize: 18 }}>Variance: {variance.to} against {variance.from}</h2>
          </div>
          <div className="grid-2">
            <Waterfall
              title="Revenue bridge"
              start={{ label: variance.from, value: variance.revenue.previous }}
              steps={[
                { label: 'Price', value: variance.revenue.priceEffect, note: 'Change in price × this quarter’s units' },
                { label: 'Volume', value: variance.revenue.volumeEffect, note: 'Change in units × last quarter’s price' },
                ...(Math.abs(variance.revenue.other) >= 0.5 ? [{ label: 'Other', value: variance.revenue.other, note: 'Not explained by list price × units' }] : []),
              ]}
              end={{ label: variance.to, value: variance.revenue.current }}
              format={m}
            />
            <table className="data">
              <caption>Income statement lines</caption>
              <thead>
                <tr><th>Line</th><th className="n">{variance.from}</th><th className="n">{variance.to}</th><th className="n">Change</th><th>Effect on profit</th></tr>
              </thead>
              <tbody>
                {variance.lines.map((l) => {
                  const fav = l.change === 0 ? null : (l.change > 0) === l.favourableWhenUp;
                  const total = ['grossProfit', 'ebitda', 'netIncome'].includes(l.key);
                  return (
                    <tr key={l.key} className={total ? 'total' : undefined}>
                      <td>{l.label}</td>
                      <td className="n">{m(l.previous)}</td>
                      <td className="n">{m(l.current)}</td>
                      <td className="n">{signed(l.change, m)}</td>
                      <td>{fav === null ? '—' : fav ? 'Favourable' : 'Adverse'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="panel stack" aria-labelledby="fin-case-h">
        <div className="panel-head"><h2 id="fin-case-h" style={{ fontSize: 18 }}>Appraise an initiative</h2></div>
        <BusinessCase cur={cur} rate={rate} initiatives={initiatives} />
      </section>

      <section className="panel">
        <StatementsView s={last.statements} cur={cur} label={last.label} />
      </section>
      <BudgetVarianceView history={history} cur={cur} />
    </div>
  );
}

function Gauge({ label, value, limit, format, note, higherIsWorse = false }: { label: string; value: number | null; limit: number; format: (v: number) => string; note: string; higherIsWorse?: boolean }) {
  const max = Math.max(limit * 1.6, value ?? 0) || 1;
  const w = value === null ? 100 : Math.max(0, Math.min(100, (value / max) * 100));
  const ok = value === null ? false : higherIsWorse ? value <= limit : value >= limit;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="small">{label}</span>
        <span className="small"><strong>{value === null ? 'n/a' : format(value)}</strong> {ok ? '✓' : '✕'}</span>
      </div>
      <div className="fin-gauge" role="img" aria-label={`${label}: ${value === null ? 'not computable' : format(value)}; limit ${format(limit)}; ${ok ? 'within' : 'outside'} the limit.`}>
        <span className={ok ? 'ok' : 'bad'} style={{ width: `${w}%` }} />
        <i style={{ left: `${(limit / max) * 100}%` }} aria-hidden="true" />
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>{note}</p>
    </div>
  );
}

const QUARTERS = 9;

function BusinessCase({ cur, rate, initiatives }: { cur: string; rate: number; initiatives: Initiative[] }) {
  const [choice, setChoice] = useState(initiatives[0]?.id ?? '');
  const [flows, setFlows] = useState<number[]>(() => seed(initiatives[0]));
  const ini = initiatives.find((i) => i.id === choice);
  const n = npv(rate, flows);
  const r = irr(flows);
  const pb = payback(flows);
  const m = (v: number) => money(v, cur, { compact: true });
  return (
    <div className="stack">
      <p className="small">
        Enter your own forecast of the net cash each quarter. Quarter 0 is the decision. The planned budget is filled in as outflows over the planned duration; the benefits are yours to estimate, because the true costs and benefits are uncertain. Cash flows are discounted at the board&apos;s required return of {pct(rate, 1)} a quarter.
      </p>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label className="field" style={{ minWidth: 240 }}>
          <span>Initiative</span>
          <select
            value={choice}
            onChange={(e) => {
              setChoice(e.target.value);
              setFlows(seed(initiatives.find((i) => i.id === e.target.value)));
            }}
          >
            {initiatives.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </label>
        {ini ? <span className="small muted">Planned budget {m(ini.budget)} over {ini.plannedQuarters} quarter{ini.plannedQuarters === 1 ? '' : 's'}.</span> : null}
      </div>
      <fieldset className="bare-fieldset">
        <legend className="small">Net cash flow by quarter ({cur})</legend>
        <div className="fin-flows">
          {flows.map((f, t) => (
            <label key={t} className="field">
              <span>Q{t}</span>
              <input type="number" step={1000} value={Number.isFinite(f) ? f : 0} onChange={(e) => setFlows((xs) => xs.map((x, i) => (i === t ? Number(e.target.value) || 0 : x)))} />
            </label>
          ))}
        </div>
      </fieldset>
      <dl className="fin-results" aria-live="polite">
        <div><dt>NPV</dt><dd>{m(n)}</dd></div>
        <div><dt>IRR (annual)</dt><dd>{r.irr === null ? 'none' : pct(quarterlyToAnnual(r.irr), 1)}</dd></div>
        <div><dt>Payback</dt><dd>{pb === null ? 'not within the horizon' : `${pb.toFixed(1)} quarters`}</dd></div>
      </dl>
      {r.reason ? <p className="tiny muted" style={{ margin: 0 }}>{r.reason}</p> : null}
      <p className="tiny muted" style={{ margin: 0 }}>
        {n >= 0 ? 'On your forecast, the initiative earns at least the required return.' : 'On your forecast, the initiative does not earn the required return.'} The forecast is yours: the simulation does not reveal the true costs or benefits, and this calculation does not change any decision.
      </p>
    </div>
  );
}

function seed(ini: Initiative | undefined): number[] {
  const flows = Array.from({ length: QUARTERS }, () => 0);
  if (!ini) return flows;
  const q = Math.max(1, Math.min(QUARTERS - 1, ini.plannedQuarters));
  for (let t = 0; t < q; t++) flows[t] = -Math.round(ini.budget / q);
  return flows;
}
