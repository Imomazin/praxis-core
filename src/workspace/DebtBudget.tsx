'use client';

/**
 * Debt maturities and the board's quarterly budget (G-05). Every figure is read
 * from the run's own tranches and closed statements; the budget is the
 * learners' own plan and never changes the simulation.
 */
import type { CoreDecisions, DebtTranche, PeriodRecord } from '@/engine/core/types';
import { budgetHistory, maturityLadder, type BudgetLine } from '@/engine/finance/debt-budget';
import { NumberField } from './common';
import { money, signed } from '@/lib/format';

export function MaturityLadder({ tranches, period, totalPeriods, labelFor, cur }: { tranches: DebtTranche[]; period: number; totalPeriods: number; labelFor: (p: number) => string; cur: string }) {
  const ladder = maturityLadder(tranches, totalPeriods);
  const next = ladder.find((b) => b.period === period + 1);
  return (
    <div className="decision-group" aria-labelledby="debt-ladder-h">
      <h3 id="debt-ladder-h">Term debt maturities</h3>
      {next ? (
        <p className="small" role="status" style={{ marginTop: 6 }}>
          <strong>{money(next.amount, cur)} falls due in {labelFor(next.period)}</strong> and will be repaid from cash before any new borrowing. Draw new term debt this quarter to refinance it, or the revolving facility covers the shortfall.
        </p>
      ) : null}
      {ladder.length ? (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Term debt maturities" style={{ marginTop: 10 }}>
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Matures</th>
                <th scope="col">Facilities</th>
                <th scope="col" className="n">Amount</th>
              </tr>
            </thead>
            <tbody>
              {ladder.map((b) => (
                <tr key={b.period}>
                  <td>
                    {labelFor(b.period)}
                    {b.beyondHorizon ? <span className="small muted"> (after the simulation ends)</span> : null}
                  </td>
                  <td>{b.tranches.map((t) => t.label).join(', ')}</td>
                  <td className="n">{money(b.amount, cur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="small muted" style={{ marginTop: 6 }}>No term debt is outstanding.</p>
      )}
    </div>
  );
}

export function BudgetFields({ d, update, cur }: { d: CoreDecisions; update: (fn: (x: CoreDecisions) => void) => void; cur: string }) {
  const b = d.finance.budget;
  return (
    <div className="decision-group">
      <h3>Board budget for this quarter</h3>
      <p className="small muted" style={{ marginTop: 6 }}>
        Your plan, set before the quarter runs. It does not change the results; after the quarter closes, the statements tab compares actual results against it.
      </p>
      <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
        <input
          type="checkbox"
          checked={!!b}
          onChange={(e) =>
            update((x) => {
              if (e.target.checked) x.finance.budget = x.finance.budget ?? { revenue: 0, ebitda: 0, closingCash: 0 };
              else delete x.finance.budget;
            })
          }
        />
        Set a budget for this quarter
      </label>
      {b ? (
        <div className="decision-grid" style={{ marginTop: 10 }}>
          <NumberField label="Budgeted revenue" suffix={cur} value={b.revenue} step={10000} min={0} onChange={(v) => update((x) => void (x.finance.budget!.revenue = v))} />
          <NumberField label="Budgeted EBITDA" suffix={cur} value={b.ebitda} step={10000} onChange={(v) => update((x) => void (x.finance.budget!.ebitda = v))} hint={`Implies operating costs of ${money(b.revenue - b.ebitda, cur)}.`} />
          <NumberField label="Budgeted closing cash" suffix={cur} value={b.closingCash} step={10000} onChange={(v) => update((x) => void (x.finance.budget!.closingCash = v))} />
        </div>
      ) : null}
    </div>
  );
}

export function BudgetVarianceView({ history, cur }: { history: PeriodRecord[]; cur: string }) {
  const rows = budgetHistory(history);
  const last = rows.at(-1);
  const latest = history.at(-1);
  if (!last || !latest) return null;
  const full = (v: number) => money(v, cur, { compact: false });
  const Row = ({ name, l, cost }: { name: string; l: BudgetLine; cost?: boolean }) => (
    <tr>
      <th scope="row">{name}</th>
      <td className="n">{full(l.budget)}</td>
      <td className="n">{full(l.actual)}</td>
      <td className="n">{signed(l.variance, full)}</td>
      <td>{l.variance === 0 ? 'On budget' : l.favourable ? 'Favourable' : 'Adverse'}{cost && l.variance !== 0 ? (l.variance < 0 ? ' (costs below budget)' : ' (costs above budget)') : ''}</td>
    </tr>
  );
  return (
    <section className="panel stack" aria-labelledby="budget-h" style={{ marginTop: 20 }}>
      <h2 id="budget-h" style={{ fontSize: 18 }}>Budget against actual, {last.label}</h2>
      {last.period !== latest.period ? <p className="small muted">No budget was set for {latest.label}; this is the most recent quarter with one.</p> : null}
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Budget against actual">
        <table className="data">
          <thead>
            <tr>
              <th scope="col">Line</th>
              <th scope="col" className="n">Budget</th>
              <th scope="col" className="n">Actual</th>
              <th scope="col" className="n">Variance</th>
              <th scope="col">Effect</th>
            </tr>
          </thead>
          <tbody>
            <Row name="Revenue" l={last.revenue} />
            <Row name="Operating costs" l={last.operatingCosts} cost />
            <Row name="EBITDA" l={last.ebitda} />
            <Row name="Closing cash" l={last.closingCash} />
          </tbody>
        </table>
      </div>
      <p className="small muted">
        EBITDA variance {signed(last.ebitda.variance, full)} = revenue variance {signed(last.revenue.variance, full)} − operating cost variance {signed(last.operatingCosts.variance, full)}. Operating costs are revenue less EBITDA, in both the budget and the statements.
      </p>
    </section>
  );
}
