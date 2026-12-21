'use client';
import { useId, useState, type ReactNode } from 'react';
import type { MechanismTrace, Notice } from '@/engine/kernel/types';
import type { Statements } from '@/engine/kernel/ledger';
import type { RegisterDraft } from './types';
import { money } from '@/lib/format';

// ---------------------------------------------------------------------------
// Tabs (WAI-ARIA tabs pattern with arrow-key navigation)
// ---------------------------------------------------------------------------

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (t: T) => void; label: string }) {
  const base = useId();
  return (
    <div
      role="tablist"
      aria-label={label}
      className="tabs"
      onKeyDown={(e) => {
        const i = tabs.findIndex((t) => t.id === value);
        let j = i;
        if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') j = 0;
        else if (e.key === 'End') j = tabs.length - 1;
        else return;
        e.preventDefault();
        onChange(tabs[j].id);
        document.getElementById(`${base}-${tabs[j].id}`)?.focus();
      }}
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          id={`${base}-${t.id}`}
          role="tab"
          type="button"
          aria-selected={t.id === value}
          tabIndex={t.id === value ? 0 : -1}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {t.count ? <span className="count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Timeline of periods
// ---------------------------------------------------------------------------

export function Timeline({ labels, completed, selected, onSelect, finished }: { labels: string[]; completed: number; selected: number | null; onSelect: (p: number | null) => void; finished: boolean }) {
  return (
    <div className="timeline" role="group" aria-label="Simulation timeline">
      {labels.map((l, i) => {
        const p = i + 1;
        if (p <= completed) {
          return (
            <button key={p} type="button" className="past" aria-pressed={selected === p} onClick={() => onSelect(selected === p ? null : p)} title={`Review ${l} (completed)`}>
              {l}
            </button>
          );
        }
        if (p === completed + 1 && !finished) {
          return (
            <button key={p} type="button" className="current" aria-pressed={selected === null} onClick={() => onSelect(null)} title={`${l}: decisions open`}>
              {l} ●
            </button>
          );
        }
        return (
          <span key={p} className="future" aria-label={`${l} (future)`}>
            {l}
          </span>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Traces and notices
// ---------------------------------------------------------------------------

const SEVERITY_WORD: Record<MechanismTrace['severity'], string> = { info: 'Note', watch: 'Watch', warning: 'Warning', critical: 'Critical' };

export function Traces({ traces, empty = 'Nothing bound or fired this period.' }: { traces: MechanismTrace[]; empty?: string }) {
  if (!traces.length) return <p className="muted small">{empty}</p>;
  const order = { critical: 0, warning: 1, watch: 2, info: 3 } as const;
  const sorted = [...traces].sort((a, b) => order[a.severity] - order[b.severity]);
  return (
    <ul className="list-plain stack">
      {sorted.map((t, i) => (
        <li key={`${t.id}-${i}`} className={`trace trace-${t.severity}`}>
          <div className="row" style={{ gap: 8 }}>
            <span className={`tag ${t.severity === 'critical' ? 'tag-crit' : t.severity === 'warning' ? 'tag-warn' : t.severity === 'watch' ? 'tag-info' : ''}`}>
              {SEVERITY_WORD[t.severity]}
            </span>
            <span className="tiny muted mono">{t.domain} · {t.kind.replace(/_/g, ' ')}</span>
          </div>
          <h4 style={{ marginTop: 4 }}>{t.title}</h4>
          <p>{t.detail}</p>
        </li>
      ))}
    </ul>
  );
}

export function Notices({ notices }: { notices: Notice[] }) {
  if (!notices.length) return null;
  return (
    <div className="stack">
      {notices.map((n, i) => (
        <div key={i} className={`notice notice-${n.tone === 'neutral' ? 'info' : n.tone}`} role={n.tone === 'critical' ? 'alert' : undefined}>
          <strong>
            {n.title} <span className="tiny muted">· {n.source}</span>
          </strong>
          {n.body}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Decision register entry (rationale is part of the decision, not an essay)
// ---------------------------------------------------------------------------

export function RegisterForm({
  value,
  onChange,
  category,
  predictionMetrics = [],
  examples = { assumption: 'e.g. Competitors will not cut price this quarter', alternative: 'e.g. A deeper price cut to win share' },
  predictionNote,
}: {
  value: RegisterDraft;
  onChange: (v: RegisterDraft) => void;
  category: string;
  predictionMetrics?: { id: string; label: string }[];
  examples?: { assumption: string; alternative: string };
  predictionNote?: string;
}) {
  const id = useId();
  const set = (patch: Partial<RegisterDraft>) => onChange({ ...value, category, ...patch });
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
  const preds = new Map((value.predictions ?? []).map((p) => [p.metric, p.direction]));
  return (
    <div className="stack-lg">
      <div className="field">
        <label htmlFor={`${id}-r`}>Rationale</label>
        <textarea id={`${id}-r`} className="textarea" value={value.rationale ?? ''} onChange={(e) => set({ rationale: e.target.value })} placeholder="What are you trying to achieve this period, and why these choices?" />
        <span className="hint">Recorded before the outcome is known. Used in your debrief and assessment of decision quality.</span>
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor={`${id}-a`}>Assumptions (one per line)</label>
          <textarea id={`${id}-a`} className="textarea" value={(value.assumptions ?? []).join('\n')} onChange={(e) => set({ assumptions: lines(e.target.value) })} placeholder={examples.assumption} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-alt`}>Alternatives you rejected (one per line)</label>
          <textarea id={`${id}-alt`} className="textarea" value={(value.rejectedAlternatives ?? []).join('\n')} onChange={(e) => set({ rejectedAlternatives: lines(e.target.value) })} placeholder={examples.alternative} />
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${id}-e`}>Expected consequences</label>
        <textarea id={`${id}-e`} className="textarea" style={{ minHeight: 60 }} value={value.expectedConsequences ?? ''} onChange={(e) => set({ expectedConsequences: e.target.value })} placeholder="What do you expect to happen, and when?" />
      </div>
      <div className="field">
        <label htmlFor={`${id}-c`}>
          Confidence: <span className="num">{value.confidence === undefined ? 'not stated' : `${Math.round(value.confidence * 100)}%`}</span>
        </label>
        <input id={`${id}-c`} type="range" min={0} max={100} step={5} value={Math.round((value.confidence ?? 0.5) * 100)} onChange={(e) => set({ confidence: Number(e.target.value) / 100 })} />
      </div>
      {predictionNote ? <p className="small muted">{predictionNote}</p> : null}
      {predictionMetrics.length ? (
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">Predictions (checked against what happens)</legend>
        <div className="decision-grid" style={{ marginTop: 8 }}>
          {predictionMetrics.map((m) => (
            <div key={m.id} className="field">
              <label htmlFor={`${id}-p-${m.id}`} style={{ fontWeight: 500 }}>
                {m.label}
              </label>
              <select
                id={`${id}-p-${m.id}`}
                className="select"
                value={preds.get(m.id) ?? ''}
                onChange={(e) => {
                  const next = new Map(preds);
                  if (e.target.value) next.set(m.id, e.target.value as 'up' | 'down' | 'flat');
                  else next.delete(m.id);
                  set({ predictions: [...next].map(([metric, direction]) => ({ metric, direction })) });
                }}
              >
                <option value="">No prediction</option>
                <option value="up">Will rise</option>
                <option value="flat">Will hold</option>
                <option value="down">Will fall</option>
              </select>
            </div>
          ))}
        </div>
      </fieldset>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Financial statements
// ---------------------------------------------------------------------------

function Line({ label, v, cur, cls, neg }: { label: string; v: number; cur: string; cls?: string; neg?: boolean }) {
  return (
    <tr className={cls}>
      <th scope="row" style={{ fontWeight: cls === 'total' ? 700 : 400, color: 'var(--ink)' }}>
        {label}
      </th>
      <td className="n">{money(neg ? -v : v, cur, { compact: false })}</td>
    </tr>
  );
}

export function StatementsView({ s, cur, label }: { s: Statements; cur: string; label: string }) {
  const i = s.income;
  const b = s.balance;
  const c = s.cashFlow;
  const ok = Math.max(Math.abs(s.checks.balanceSheetDifference), Math.abs(s.checks.cashFlowDifference), Math.abs(s.checks.directIndirectDifference), Math.abs(s.checks.retainedEarningsDifference)) < 1;
  return (
    <div className="stack-lg">
      <div className={`notice ${ok ? 'notice-positive' : 'notice-critical'}`}>
        <strong>{ok ? '✓ Statements reconcile' : '✕ Reconciliation difference'}</strong>
        Balance sheet, cash flow (direct and indirect) and retained earnings agree to within {money(1, cur)}. All three statements are derived from one double-entry ledger, not computed separately.
      </div>
      <div className="grid-2">
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
          <table className="data">
            <caption>Income statement · {label}</caption>
            <tbody>
              <Line label="Revenue" v={i.revenue} cur={cur} />
              <Line label="Cost of sales" v={i.costOfSales} cur={cur} neg />
              <Line label="Gross profit" v={i.grossProfit} cur={cur} cls="total" />
              {i.unabsorbedCapacity ? <Line label="Unabsorbed capacity" v={i.unabsorbedCapacity} cur={cur} neg cls="indent" /> : null}
              <Line label="Marketing" v={i.marketing} cur={cur} neg cls="indent" />
              <Line label="Sales and distribution" v={i.salesAndDistribution} cur={cur} neg cls="indent" />
              <Line label="Research and development" v={i.researchAndDevelopment} cur={cur} neg cls="indent" />
              <Line label="People costs" v={i.peopleCosts} cur={cur} neg cls="indent" />
              <Line label="Operating overhead" v={i.operatingOverhead} cur={cur} neg cls="indent" />
              <Line label="General and administrative" v={i.generalAndAdmin} cur={cur} neg cls="indent" />
              <Line label="EBITDA" v={i.ebitda} cur={cur} cls="total" />
              <Line label="Depreciation" v={i.depreciation} cur={cur} neg />
              <Line label="Interest" v={i.interest} cur={cur} neg />
              <Line label="Tax" v={i.tax} cur={cur} neg />
              <Line label="Net income" v={i.netIncome} cur={cur} cls="total" />
            </tbody>
          </table>
        </div>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
          <table className="data">
            <caption>Balance sheet · end of {label}</caption>
            <tbody>
              <Line label="Cash" v={b.cash} cur={cur} cls="indent" />
              <Line label="Receivables" v={b.receivables} cur={cur} cls="indent" />
              <Line label="Materials inventory" v={b.inventoryMaterials} cur={cur} cls="indent" />
              <Line label="Finished goods" v={b.inventoryFinished} cur={cur} cls="indent" />
              <Line label="Property, plant and equipment (net)" v={b.ppeNet} cur={cur} cls="indent" />
              <Line label="Total assets" v={b.totalAssets} cur={cur} cls="total" />
              <Line label="Payables" v={b.payables} cur={cur} cls="indent" />
              <Line label="Revolving credit" v={b.revolver} cur={cur} cls="indent" />
              <Line label="Term debt" v={b.termDebt} cur={cur} cls="indent" />
              {b.emergencyLoan ? <Line label="Emergency loan" v={b.emergencyLoan} cur={cur} cls="indent" /> : null}
              <Line label="Share capital" v={b.shareCapital} cur={cur} cls="indent" />
              <Line label="Retained earnings" v={b.retainedEarnings} cur={cur} cls="indent" />
              <Line label="Total liabilities and equity" v={b.totalLiabilitiesAndEquity} cur={cur} cls="total" />
            </tbody>
          </table>
        </div>
      </div>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Table (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Cash flow statement (indirect method) · {label}</caption>
          <tbody>
            <Line label="Net income" v={c.netIncome} cur={cur} cls="indent" />
            <Line label="Add back depreciation" v={c.depreciation} cur={cur} cls="indent" />
            <Line label="Change in receivables" v={c.changeReceivables} cur={cur} cls="indent" />
            <Line label="Change in inventory" v={c.changeInventory} cur={cur} cls="indent" />
            <Line label="Change in payables" v={c.changePayables} cur={cur} cls="indent" />
            <Line label="Operating cash flow" v={c.operating} cur={cur} cls="total" />
            <Line label="Capital expenditure" v={c.capex} cur={cur} cls="indent" />
            <Line label="Investing cash flow" v={c.investing} cur={cur} cls="total" />
            <Line label="Debt drawn" v={c.debtDrawn} cur={cur} cls="indent" />
            <Line label="Debt repaid" v={c.debtRepaid} cur={cur} cls="indent" />
            <Line label="Equity issued" v={c.equityIssued} cur={cur} cls="indent" />
            <Line label="Dividends" v={c.dividends} cur={cur} cls="indent" />
            <Line label="Financing cash flow" v={c.financing} cur={cur} cls="total" />
            <Line label="Net change in cash" v={c.netChange} cur={cur} cls="total" />
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small parts
// ---------------------------------------------------------------------------

export function Stat({ label, value, delta, goodWhenUp = true, children }: { label: string; value: string; delta?: { value: number; text: string }; goodWhenUp?: boolean; children?: ReactNode }) {
  const dir = delta ? Math.sign(delta.value) : 0;
  const good = dir === 0 ? null : (dir > 0) === goodWhenUp;
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {delta ? (
        <div className={`delta ${good === null ? '' : good ? 'delta-good' : 'delta-bad'}`}>
          <span aria-hidden="true">{dir > 0 ? '▲' : dir < 0 ? '▼' : '■'}</span>
          <span>{delta.text}</span>
          <span className="sr-only">{good === null ? 'unchanged' : good ? 'favourable' : 'unfavourable'}</span>
        </div>
      ) : null}
      {children}
    </div>
  );
}

export function NumberField({ label, value, onChange, step = 1, min, max, hint, suffix, id }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; hint?: string; suffix?: string; id?: string }) {
  const auto = useId();
  const fid = id ?? auto;
  const [text, setText] = useState<string | null>(null);
  return (
    <div className="field">
      <label htmlFor={fid}>
        {label}
        {suffix ? <span className="muted" style={{ fontWeight: 400 }}> · {suffix}</span> : null}
      </label>
      <input
        id={fid}
        className="input num"
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        value={text ?? String(Math.round(value * 1000) / 1000)}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(v)) onChange(v);
        }}
        onBlur={() => setText(null)}
      />
      {hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p className="form-error" role="alert">
      <span aria-hidden="true">✕</span>
      {error}
    </p>
  );
}
