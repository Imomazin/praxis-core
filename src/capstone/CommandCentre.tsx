'use client';
/**
 * PRAXIS CAPSTONE: the executive command centre.
 *
 * Rooms: Situation (schematic, outcome reveal, alerts), Boardroom (posture,
 * initiative portfolio, programme control), Functions (the enterprise's
 * functional decisions), Intelligence (inbox and investigations), Campaign
 * (the 12-week module map) and Accounts (statements). Everything shown comes
 * from the participant view and the public configuration; hidden truths
 * never reach this component.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CapstoneWorkspaceData, Adapter, RegisterDraft, MarketStatus } from '@/workspace/types';
import type { CapstonePreview } from '@/engine/capstone/analysis';
import type { CapstoneDecisions, Posture, ProjectAction } from '@/engine/capstone/types';
import type { CoreDecisions } from '@/engine/core/types';
import { DIFFICULTY_PROFILES } from '@/engine/kernel/types';
import { CoreDecisionForm } from '@/workspace/CoreWorkspace';
import { Tabs, ErrorNote, Notices, StatementsView } from '@/workspace/common';
import { ApiError } from '@/workspace/api';
import { LineChart } from '@/components/charts';
import { money, pct, signed, DIFFICULTY_LABEL } from '@/lib/format';
import { EnterpriseSchematic } from './EnterpriseSchematic';
import { EXEC_ROLES, mergeSections, sectionOwners } from '@/engine/roles';

const SECTION_LABEL: Record<string, string> = {
  board: 'Boardroom',
  intelligence: 'investigations',
  'core.commercial': 'Commercial',
  'core.innovation': 'Innovation',
  'core.operations': 'Operations',
  'core.supply': 'Supply',
  'core.people': 'People',
  'core.finance': 'Finance',
};
const describe = (sections: string[]) => sections.map((s) => SECTION_LABEL[s] ?? s).join(', ');

type Room = 'situation' | 'board' | 'functions' | 'intel' | 'campaign' | 'accounts';
const ACTION_LABEL: Record<ProjectAction, string> = { continue: 'Continue', accelerate: 'Accelerate', pause: 'Pause', resume: 'Resume', cancel: 'Cancel' };
const KIND_LABEL: Record<string, string> = { fact: 'Fact', estimate: 'Estimate', forecast: 'Forecast', signal: 'Signal', report: 'Report', rumour: 'Rumour', memo: 'Memo' };

function band(c: number) {
  return c >= 0.7 ? 'Strong' : c >= 0.55 ? 'Steady' : c >= 0.45 ? 'Guarded' : c >= 0.3 ? 'Low' : 'Very low';
}
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export function CommandCentre({ initial, adapter }: { initial: CapstoneWorkspaceData; adapter: Adapter }) {
  const [data, setData] = useState(initial);
  const [d, setD] = useState<CapstoneDecisions>(initial.draft);
  const [reg, setReg] = useState<RegisterDraft>(initial.draftRegister[0] ?? { category: 'integrated', action: {} });
  const [room, setRoom] = useState<Room>(initial.view.period === 0 ? 'board' : 'situation');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving' | 'conflict'>('saved');
  const [announce, setAnnounce] = useState('');
  const [preview, setPreview] = useState<{ p: CapstonePreview; stale: boolean } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const rowVersion = useRef(initial.run.rowVersion);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { view, config, meta, run } = data;
  const ent = config.enterprise;
  const cur = ent.currencySymbol;
  const core = view.core;
  const H = core.history;
  const last = H.at(-1);
  const prev = H.at(-2);
  const next = view.period + 1;
  const finished = data.finished;
  const market = data.market ?? null;
  const waiting = Boolean(market?.waiting);
  const canDecide = !finished && !waiting && (data.access === 'owner' || data.access === 'team' || data.access === 'demo');
  const rights = data.rights?.enforced ? data.rights : null;
  const canEdit = (section: string) => canDecide && (!rights || rights.sections.includes(section));
  const canCommit = canDecide && (!rights || rights.canCommit);
  const roleLabel = rights?.role ? EXEC_ROLES.find((r) => r.id === rights.role)?.label : null;
  const ownerOf = (section: string) => {
    const owner = sectionOwners('capstone')[section];
    return rights?.team.find((t) => t.role === EXEC_ROLES.find((r) => r.id === owner)?.label) ?? rights?.team.find((t) => t.role === 'Chief executive');
  };
  const lockReason = (section: string) => {
    const o = ownerOf(section);
    return rights?.sections.length ? `Read only: ${o ? `${o.name} (${o.role.toLowerCase()})` : 'another director'} decides this area. Your areas: ${describe(rights.sections)}.` : 'Read only: you have no executive role in this team. Ask your facilitator to assign one.';
  };
  const qLabel = useCallback((p: number) => {
    const q0 = ent.startQuarter - 1 + (p - 1);
    return `Q${(q0 % 4) + 1} ${ent.startYear + Math.floor(q0 / 4)}`;
  }, [ent.startQuarter, ent.startYear]);
  const labels = useMemo(() => Array.from({ length: view.totalPeriods }, (_, i) => qLabel(i + 1)), [qLabel, view.totalPeriods]);
  const week = config.campaign.weeks.find((w) => w.periodDue === next) ?? (finished ? config.campaign.weeks.at(-2) : config.campaign.weeks[0]);
  const budget = DIFFICULTY_PROFILES[run.difficulty as keyof typeof DIFFICULTY_PROFILES]?.attentionPoints ?? 6;
  const inbox = view.intel.filter((i) => i.period === next);
  const findings = view.intel.filter((i) => i.revealed && i.revealed.period === view.period);
  const spentAttention = d.intelligence.investigate.reduce((a, id) => a + (inbox.find((i) => i.id === id)?.cost ?? 0), 0);
  const cumEP = H.reduce((a, h) => a + h.kpis.economicProfit, 0);
  const boardC = view.board.confidence;
  const posture = config.postures.find((p) => p.id === (d.board.posture ?? view.board.posture));
  const lastRecord = view.history.at(-1);

  // ---- drafts ----
  const persist = useCallback(
    async (dd: CapstoneDecisions, rr: RegisterDraft) => {
      if (adapter.mode !== 'server' || !canDecide) return;
      setSaveState('saving');
      try {
        const r = await adapter.saveDraft(dd, [rr], rowVersion.current);
        rowVersion.current = r.rowVersion;
        if (rights && r.draft) {
          // Take teammates' sections from the server; keep your own (you may have typed since).
          setD((cur) => mergeSections(r.draft as CapstoneDecisions, cur, rights.sections));
        }
        setSaveState('saved');
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) setSaveState('conflict');
        else {
          setSaveState('dirty');
          setError(e instanceof Error ? e.message : 'Could not save the draft.');
        }
      }
    },
    [adapter, canDecide, rights],
  );
  const touch = (dd: CapstoneDecisions, rr: RegisterDraft) => {
    if (adapter.mode !== 'server') return;
    setSaveState('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => persist(dd, rr), 1200);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const update = (fn: (x: CapstoneDecisions) => void) => {
    const n = clone(d);
    fn(n);
    setD(n);
    setPreview((pv) => (pv ? { ...pv, stale: true } : pv));
    touch(n, reg);
  };
  const updateCore = (fn: (x: CoreDecisions) => void) => update((x) => fn(x.core));
  const updateReg = (r: RegisterDraft) => {
    setReg(r);
    touch(d, r);
  };

  const previewAllowed = DIFFICULTY_PROFILES[run.difficulty as keyof typeof DIFFICULTY_PROFILES]?.previewAllowed ?? false;
  const runPreview = async () => {
    setPreviewing(true);
    setError(null);
    try {
      const r = await adapter.preview(d);
      if (r.lab === 'capstone') {
        setPreview({ p: r.preview, stale: false });
        setAnnounce('Preview ready.');
        requestAnimationFrame(() => document.getElementById('cap-preview-h')?.scrollIntoView({ block: 'start' }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The preview could not be run.');
    } finally {
      setPreviewing(false);
    }
  };

  // With team roles, follow teammates' sections and the chief executive's commit.
  const dRef = useRef(d);
  dRef.current = d;
  useEffect(() => {
    if (!rights || finished || waiting || !adapter.reload) return;
    const from = data.run.currentPeriod;
    const id = setInterval(async () => {
      try {
        const out = (await adapter.reload!()) as CapstoneWorkspaceData;
        if (out.run.currentPeriod > from || out.market?.waiting) {
          setData(out);
          setD(out.draft);
          rowVersion.current = out.run.rowVersion;
          if (out.run.currentPeriod > from) {
            setRevealed(true);
            setRoom('situation');
            setAnnounce(`The chief executive committed. ${qLabel(from + 1)} results are in.`);
          }
        } else if (out.draft) {
          setD(mergeSections(out.draft, dRef.current, rights.sections));
          if (!rights.canCommit) setReg(out.draftRegister[0] ?? { category: 'integrated', action: {} });
        }
      } catch {
        /* the next tick retries */
      }
    }, 6000);
    return () => clearInterval(id);
  }, [rights, finished, waiting, adapter, data.run.currentPeriod, qLabel]);

  // While waiting for other teams, re-read the run until the round clears.
  useEffect(() => {
    if (!waiting || !adapter.reload) return;
    const from = data.run.currentPeriod;
    let stop = false;
    const tick = async () => {
      try {
        const out = (await adapter.reload!()) as CapstoneWorkspaceData;
        if (stop) return;
        if (out.run.currentPeriod > from) {
          setData(out);
          setD(out.draft);
          setReg({ category: 'integrated', action: {} });
          rowVersion.current = out.run.rowVersion;
          setRevealed(true);
          setRoom('situation');
          setAnnounce(`The market has cleared. ${qLabel(from + 1)} results are in.`);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else setData(out);
      } catch {
        /* keep waiting; the next tick retries */
      }
    };
    const id = setInterval(tick, 5000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [waiting, adapter, data.run.currentPeriod, qLabel]);

  const commit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (timer.current) clearTimeout(timer.current);
      const hasContent = Boolean(reg.rationale?.trim() || reg.assumptions?.length || reg.predictions?.length || reg.expectedConsequences?.trim());
      const entry: RegisterDraft = { ...reg, category: 'integrated', action: { posture: d.board.posture, proposed: d.board.propose, projects: d.board.projects, investigated: d.intelligence.investigate } };
      const out = (await adapter.submit(next, d, hasContent ? [entry] : [])) as CapstoneWorkspaceData;
      if (out.market?.waiting) {
        // Shared market: the quarter clears when every team has committed.
        setData(out);
        rowVersion.current = out.run.rowVersion;
        setSaveState('saved');
        setConfirming(false);
        setPreview(null);
        setAnnounce(`${qLabel(next)} committed. Waiting for the other teams.`);
        return;
      }
      setData(out);
      setD(out.draft);
      setReg({ category: 'integrated', action: {} });
      rowVersion.current = out.run.rowVersion;
      setSaveState('saved');
      setConfirming(false);
      setPreview(null);
      setRevealed(true);
      setRoom('situation');
      setAnnounce(`${qLabel(next)} results are in.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The quarter could not be submitted.');
    } finally {
      setBusy(false);
    }
  };

  // ---- portfolio helpers (public information only) ----
  const projectsByInit = (id: string) => view.projects.filter((p) => p.initiativeId === id && p.status !== 'cancelled');
  const completed = (id: string) => view.projects.some((p) => p.initiativeId === id && p.status === 'completed');
  const availability = (i: (typeof config.initiatives)[number]) => {
    const ex = projectsByInit(i.id)[0];
    if (ex) return ex.status === 'completed' ? 'Completed' : 'Under way';
    const missing = i.requires.filter((r) => !completed(r));
    if (missing.length) return `Needs ${missing.map((m) => config.initiatives.find((x) => x.id === m)?.name ?? m).join(', ')} completed first`;
    if (i.availableFrom > next) return `From quarter ${i.availableFrom}`;
    return null;
  };
  const proposedBudget = d.board.propose.reduce((a, id) => a + (config.initiatives.find((i) => i.id === id)?.budget ?? 0), 0);
  const running = view.projects.filter((p) => p.status === 'active' || p.status === 'paused');

  const delta = (a?: number, b?: number) => (a === undefined || b === undefined ? null : a - b);
  const dRev = delta(last?.kpis.revenue, prev?.kpis.revenue);
  const dNI = delta(last?.kpis.netIncome, prev?.kpis.netIncome);
  const prevBoard = view.board.history.at(-2)?.confidence ?? config.board.openingConfidence;

  return (
    <div className="cmd lab-capstone">
      <p className="sr-only" aria-live="polite">{announce}</p>
      <header className="cmd-strip">
        <div className="inner">
          <div className="cmd-title">
            <span className="cmd-eyebrow">
              <b>PRAXIS CAPSTONE</b> · {meta.organisation} · {config.appointment.role}
            </span>
            <h1>Executive command centre</h1>
          </div>
          <div className="cmd-clock">
            <span className="cmd-chip"><span className="dot cmd-pulse" aria-hidden="true" />{finished ? 'Campaign complete' : `Deciding ${qLabel(next)}`}</span>
            {week ? <span className="cmd-chip">Week {week.week} of 12 · {week.title}</span> : null}
            <span className="cmd-chip">{DIFFICULTY_LABEL[run.difficulty]}</span>
            {rights ? <span className="cmd-chip">Your role: {roleLabel ?? 'none assigned'}</span> : null}
            {adapter.mode === 'server' && canDecide ? (
              <span className={`cmd-chip ${saveState === 'conflict' ? 'crit' : saveState === 'saved' ? 'good' : ''}`}>
                {saveState === 'saved' ? '✓ Draft saved' : saveState === 'saving' ? 'Saving…' : saveState === 'conflict' ? '✕ Edited elsewhere: reload' : 'Unsaved changes'}
              </span>
            ) : null}
          </div>
        </div>
      </header>

      <div className="cmd-body">
        <section aria-label="Enterprise instruments" className="cmd-instruments">
          <Inst k="Cash" v={money(core.balances.cash, cur, { compact: true })} d={core.balances.cash < ent.finance.minimumCash * 1.1 ? { text: 'At the floor', bad: true } : undefined} />
          <Inst k={last ? `Revenue ${last.label}` : 'Revenue'} v={last ? money(last.kpis.revenue, cur, { compact: true }) : '—'} d={dRev !== null ? { text: signed(dRev, (x) => money(x, cur, { compact: true })), bad: dRev < 0, good: dRev > 0 } : undefined} />
          <Inst k="Net income" v={last ? money(last.kpis.netIncome, cur, { compact: true }) : '—'} d={dNI !== null ? { text: signed(dNI, (x) => money(x, cur, { compact: true })), bad: dNI < 0, good: dNI > 0 } : undefined} />
          <Inst k="Economic profit to date" v={H.length ? money(cumEP, cur, { compact: true }) : '—'} />
          <Inst k="Market share" v={last ? pct(last.kpis.marketShare, 1) : '—'} />
          <Inst k="Board confidence" v={`${Math.round(boardC * 100)} · ${band(boardC)}`} accent d={view.board.history.length ? { text: signed(Math.round((boardC - prevBoard) * 100), (x) => `${x} pts`), bad: boardC < prevBoard, good: boardC > prevBoard } : undefined} />
        </section>

        {revealed && lastRecord ? <OutcomeReveal data={data} qLabel={qLabel} onClose={() => setRevealed(false)} /> : null}

        <Tabs
          label="Command rooms"
          value={room}
          onChange={setRoom}
          tabs={[
            { id: 'situation', label: 'Situation' },
            { id: 'board', label: 'Boardroom', count: d.board.propose.length || undefined },
            { id: 'functions', label: 'Functions' },
            { id: 'intel', label: 'Intelligence', count: inbox.length || undefined },
            { id: 'campaign', label: 'Campaign' },
            { id: 'accounts', label: 'Accounts' },
          ]}
        />

        {room === 'situation' ? (
          <div className="cmd-rooms split">
            <section className="panel stack" aria-labelledby="sit-h">
              <div className="panel-head"><h2 id="sit-h" style={{ fontSize: 18 }}>The enterprise now</h2><span className="cmd-eyebrow">{last ? `after ${last.label}` : 'opening position'}</span></div>
              <EnterpriseSchematic view={view} config={config} />
            </section>
            <section className="stack" aria-labelledby="brief-h">
              {market ? <MarketPanel market={market} record={last?.market} ownShare={last?.kpis.marketShare} cur={cur} /> : null}
              <div className="panel stack">
                <h2 id="brief-h" style={{ fontSize: 18 }}>{view.period === 0 ? 'Your appointment' : 'This week'}</h2>
                {view.period === 0 ? (
                  <>
                    <p className="small ink2">You report to {config.appointment.reportsTo.toLowerCase()}.</p>
                    <h3 className="cmd-eyebrow">Mandate</h3>
                    <ul className="small">{config.appointment.mandate.map((m) => <li key={m}>{m}</li>)}</ul>
                    <h3 className="cmd-eyebrow">What you inherit</h3>
                    <ul className="small">{config.appointment.inheritedProblems.map((m) => <li key={m}>{m}</li>)}</ul>
                    <h3 className="cmd-eyebrow">Constraints</h3>
                    <ul className="small">{config.appointment.constraints.map((m) => <li key={m}>{m}</li>)}</ul>
                  </>
                ) : week ? (
                  <>
                    <p className="small">{week.focus}</p>
                    <p className="tiny muted">Activity: {week.activity}{week.frameworks.length ? ` · Frameworks: ${week.frameworks.join(', ')}` : ''}</p>
                  </>
                ) : null}
              </div>
              {lastRecord ? (
                <div className="panel stack">
                  <h2 style={{ fontSize: 18 }}>What happened in {qLabel(lastRecord.period)}</h2>
                  <Notices notices={[...lastRecord.notices, ...(last?.notices ?? []).filter((n) => !lastRecord.notices.some((m) => m.title === n.title))].slice(0, 8)} />
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {room === 'board' ? (
          <div className="stack-lg">
            {rights && !canEdit('board') && canDecide ? <p className="notice small" role="note">{lockReason('board')}</p> : null}
            <section className="panel stack" aria-labelledby="posture-h">
              <div className="panel-head">
                <h2 id="posture-h" style={{ fontSize: 18 }}>Competitive posture</h2>
                <span className="cmd-eyebrow">{view.board.posture ? `Committed in quarter ${view.board.postureSetPeriod}` : 'Required this quarter'}</span>
              </div>
              <p className="small ink2">The board judges you against the posture you commit to. Changing it after quarter {config.board.postureLockPeriod} is allowed, but it costs the board&rsquo;s confidence.</p>
              <fieldset className="cmd-postures" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="sr-only">Competitive posture</legend>
                {config.postures.map((p) => (
                  <label key={p.id} className="cmd-option">
                    <input type="radio" name="posture" value={p.id} checked={d.board.posture === p.id} disabled={!canEdit('board')} onChange={() => update((x) => void (x.board.posture = p.id as Posture))} />
                    <span className="t">{p.name}</span>
                    <span className="s">{p.summary}</span>
                    <span className="s"><strong>Board expects:</strong> {p.boardExpectation}</span>
                    <span className="f">{p.framework}</span>
                  </label>
                ))}
              </fieldset>
              {view.board.posture && d.board.posture !== view.board.posture && next > config.board.postureLockPeriod ? (
                <p className="notice notice-warn small"><strong>Recalibration</strong>Changing posture now will cost about {Math.round(config.board.recalibrationCost * 100)} points of board confidence.</p>
              ) : null}
            </section>

            <section className="panel stack" aria-labelledby="port-h">
              <div className="panel-head">
                <h2 id="port-h" style={{ fontSize: 18 }}>Initiatives to propose</h2>
                <span className="cmd-eyebrow">Proposed {money(proposedBudget, cur, { compact: true })}</span>
              </div>
              <p className="small ink2">
                Business-case budgets and durations are estimates. Above {money(config.board.delegatedLimit, cur, { compact: true })} the board approves only while its confidence is at least {Math.round(config.board.approvalThreshold * 100)} (now {Math.round(boardC * 100)}). Spending reaches the accounts as it happens; benefits arrive after completion.
              </p>
              <div className="cmd-portfolio">
                {config.initiatives.map((i) => {
                  const why = availability(i);
                  const on = d.board.propose.includes(i.id);
                  const fit = posture ? i.fit[posture.id] : null;
                  const needsBoard = i.budget > config.board.delegatedLimit;
                  return (
                    <article key={i.id} className={`cmd-card ${on ? 'selected' : ''}`}>
                      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                        <h3 style={{ fontSize: 15, margin: 0 }}>{i.name}</h3>
                        {fit ? <span className="cmd-fit" data-fit={fit}>{fit}</span> : null}
                      </div>
                      <p className="small ink2" style={{ margin: 0 }}>{i.summary}</p>
                      <p className="tiny" style={{ margin: 0 }}>{i.benefitStatement}</p>
                      <div className="figs">
                        <span>{money(i.budget, cur, { compact: true })}</span>
                        <span>{i.plannedQuarters} qtrs</span>
                        <span>{Math.round(i.capexShare * 100)}% capital</span>
                        {needsBoard ? <span>Board decision</span> : <span>Delegated</span>}
                      </div>
                      {i.timeCritical ? <p className="tiny" style={{ margin: 0, color: 'var(--warn)' }}>! Time-critical: {i.timeCritical.reason}</p> : null}
                      {i.disruptsOutput ? <p className="tiny muted" style={{ margin: 0 }}>Disrupts output while it runs.</p> : null}
                      {why ? (
                        <span className="tiny muted">{why}</span>
                      ) : (
                        <label className="row small" style={{ gap: 8 }}>
                          <input type="checkbox" checked={on} disabled={!canEdit('board')} onChange={(e) => update((x) => void (x.board.propose = e.target.checked ? [...x.board.propose, i.id] : x.board.propose.filter((y) => y !== i.id)))} />
                          Propose to the board this quarter
                        </label>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>

            <section className="panel stack" aria-labelledby="prog-h">
              <div className="panel-head"><h2 id="prog-h" style={{ fontSize: 18 }}>Programme control</h2><span className="cmd-eyebrow">{running.length} running</span></div>
              {view.projects.length === 0 ? <p className="small muted">No initiatives have been approved yet.</p> : null}
              {view.projects.length ? (
                <div className="cmd-scroll">
                  <table className="cmd-table">
                    <caption className="sr-only">Approved initiatives</caption>
                    <thead><tr><th scope="col">Initiative</th><th scope="col">Status</th><th scope="col">Reported progress</th><th scope="col">Spent / case</th><th scope="col">Quarters</th><th scope="col">Sponsor decision</th></tr></thead>
                    <tbody>
                      {view.projects.map((p) => {
                        const elapsed = (p.completedPeriod ?? view.period) - p.approvedPeriod + 1;
                        const live = p.status === 'active' || p.status === 'paused';
                        return (
                          <tr key={p.id}>
                            <th scope="row" style={{ fontWeight: 600 }}>{p.name}{p.audit ? <div className="tiny" style={{ color: 'var(--info)', fontWeight: 400 }}>Audited {qLabel(p.audit.period)}: {pct(p.audit.auditedProgress)} complete, estimate at completion {money(p.audit.estimateAtCompletion, cur, { compact: true })}</div> : null}</th>
                            <td>{p.status}{p.pace === 'accelerated' && live ? ' · accelerated' : ''}{p.benefitScale !== null && p.benefitScale < 1 ? ' · benefits reduced' : ''}</td>
                            <td style={{ minWidth: 140 }}>
                              <div className="cmd-bar" aria-hidden="true"><span style={{ width: `${p.reportedProgress * 100}%` }} /></div>
                              <span className="tiny">{pct(p.reportedProgress)} (team report)</span>
                            </td>
                            <td className="num">{money(p.spent, cur, { compact: true })} / {money(p.plannedBudget, cur, { compact: true })}</td>
                            <td className="num">{Math.max(0, elapsed)} / {p.plannedQuarters}</td>
                            <td>
                              {live && canEdit('board') ? (
                                <select className="select" aria-label={`Sponsor decision for ${p.name}`} value={d.board.projects[p.id] ?? 'continue'} onChange={(e) => update((x) => void (x.board.projects[p.id] = e.target.value as ProjectAction))}>
                                  {(p.status === 'paused' ? (['resume', 'continue', 'cancel'] as ProjectAction[]) : (['continue', 'accelerate', 'pause', 'cancel'] as ProjectAction[])).map((a) => (
                                    <option key={a} value={a}>{a === 'continue' && p.status === 'paused' ? 'Stay paused' : ACTION_LABEL[a]}</option>
                                  ))}
                                </select>
                              ) : <span className="tiny muted">—</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}
              <p className="tiny muted">Accelerating raises the pace by about 40% at a premium on the rate of spend. Pausing incurs remobilisation cost. Cancelling writes off capital not yet commissioned.</p>
            </section>

            {view.board.history.length > 1 ? (
              <section className="panel">
                <LineChart title="Board confidence" xLabels={labels.slice(0, view.board.history.length)} series={[{ id: 'board', label: 'Board confidence', values: view.board.history.map((h) => h.confidence * 100), slot: 1 }]} format={(v) => `${Math.round(v)}`} reference={{ value: config.board.approvalThreshold * 100, label: 'Approval threshold' }} yMin={0} />
              </section>
            ) : null}
          </div>
        ) : null}

        {room === 'functions' ? (
          <section className="panel" aria-label="Functional decisions">
            <CoreDecisionForm
              d={d.core}
              update={updateCore}
              data={{ config: ent, view: core }}
              reg={reg}
              setReg={updateReg}
              capacityNote="In the capstone, new capacity comes only from board-approved initiatives (see the Boardroom)."
              locked={
                rights
                  ? {
                      sections: new Set([
                        ...['commercial', 'operations', 'supply', 'people', 'innovation', 'finance'].filter((s) => !canEdit(`core.${s}`)),
                        ...(rights.canCommit ? [] : ['reasoning']),
                      ]),
                      reason: (s) => (s === 'reasoning' ? 'Read only: the chief executive keeps the team’s decision record. Discuss your reasoning with them.' : lockReason(`core.${s}`)),
                    }
                  : undefined
              }
            />
          </section>
        ) : null}

        {room === 'intel' ? (
          <div className="cmd-rooms split">
            <section className="panel stack" aria-labelledby="inbox-h">
              <div className="panel-head">
                <h2 id="inbox-h" style={{ fontSize: 18 }}>Inbox for {qLabel(next)}</h2>
                <span className="cmd-eyebrow">Attention {spentAttention} / {budget}</span>
              </div>
              <p className="small ink2">Every item says what kind of information it is and how reliable its source has been. Investigating costs attention; findings arrive with the next situation report.</p>
              <ul className="cmd-inbox">
                {inbox.map((i) => {
                  const on = d.intelligence.investigate.includes(i.id);
                  const afford = on || spentAttention + i.cost <= budget;
                  return (
                    <li key={i.id} className="cmd-msg" data-rel={i.reliability}>
                      <div className="meta">
                        <span className="cmd-tag">{KIND_LABEL[i.kind]}</span>
                        <span>Reliability: {i.reliability}</span>
                        <span>{i.source}</span>
                      </div>
                      <h3 style={{ fontSize: 14.5, margin: 0 }}>{i.title}</h3>
                      <p>{i.body}</p>
                      {i.cost > 0 && canEdit('intelligence') ? (
                        <label className="row small" style={{ gap: 8 }}>
                          <input type="checkbox" checked={on} disabled={!afford} onChange={(e) => update((x) => void (x.intelligence.investigate = e.target.checked ? [...x.intelligence.investigate, i.id] : x.intelligence.investigate.filter((y) => y !== i.id)))} />
                          {i.related?.projectId ? 'Commission an independent audit' : 'Investigate'} · {i.cost} attention point{i.cost === 1 ? '' : 's'}
                          {!afford ? <span className="tiny muted"> (not enough attention left)</span> : null}
                        </label>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
            <section className="panel stack" aria-labelledby="find-h">
              <h2 id="find-h" style={{ fontSize: 18 }}>Findings</h2>
              {findings.length === 0 ? <p className="small muted">No investigation findings this quarter.</p> : null}
              <ul className="cmd-inbox">
                {findings.map((i) => (
                  <li key={i.id} className="cmd-msg" data-rel="verified">
                    <div className="meta"><span className="cmd-tag">Finding</span><span>{i.source}</span></div>
                    <h3 style={{ fontSize: 14.5, margin: 0 }}>{i.title}</h3>
                    <p className="finding">{i.revealed!.text}</p>
                  </li>
                ))}
              </ul>
              {view.intel.some((i) => i.revealed && i.revealed.period < view.period) ? (
                <details>
                  <summary className="small">Earlier findings</summary>
                  <ul className="cmd-inbox" style={{ marginTop: 8 }}>
                    {view.intel.filter((i) => i.revealed && i.revealed.period < view.period).map((i) => (
                      <li key={i.id} className="cmd-msg" data-rel="verified"><h3 style={{ fontSize: 14, margin: 0 }}>{i.title}</h3><p className="finding">{i.revealed!.text}</p></li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </section>
          </div>
        ) : null}

        {room === 'campaign' ? (
          <section className="panel stack" aria-labelledby="camp-h">
            <h2 id="camp-h" style={{ fontSize: 18 }}>{config.campaign.title}</h2>
            <ol className="cmd-weeks">
              {config.campaign.weeks.map((w) => {
                const state = w.week === week?.week && !finished ? 'now' : (w.periodDue !== null && w.periodDue <= view.period) || (w.periodDue === null && week && w.week < week.week) ? 'done' : 'later';
                return (
                  <li key={w.week} className="cmd-week" data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
                    <span className="n">Week {w.week}{w.periodDue ? ` · ${qLabel(w.periodDue)} due` : ''}{state === 'done' ? ' · ✓' : state === 'now' ? ' · now' : ''}</span>
                    <h3 style={{ fontSize: 14, margin: 0 }}>{w.title}</h3>
                    <p>{w.focus}</p>
                    <p className="tiny muted">{w.disciplines.join(' · ')}</p>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}

        {room === 'accounts' ? (
          <section className="panel">{last ? <StatementsView s={last.statements} cur={cur} label={last.label} /> : <p className="small muted">The first statements appear after quarter 1.</p>}</section>
        ) : null}

        {preview && canDecide ? <PreviewPanel pv={preview.p} stale={preview.stale} cur={cur} qLabel={qLabel} config={config} onClose={() => setPreview(null)} /> : null}
        <ErrorNote error={error} />
      </div>

      {finished ? (
        <div className="cmd-dock"><div className="inner"><span className="small">The campaign has ended. The debrief reveals what was hidden.</span><a className="btn btn-lab" href={adapter.debriefHref}>Open the debrief</a></div></div>
      ) : waiting && market ? (
        <div className="cmd-dock" role="region" aria-label="Waiting for the market">
          <div className="inner">
            <span className="small" role="status">
              <span className="spinner" aria-hidden="true" /> {qLabel(next)} committed. Waiting for the other teams: {market.committed} of {market.playing} have committed. The quarter clears when all have, or when your facilitator closes the round.
            </span>
          </div>
        </div>
      ) : canDecide ? (
        <div className="cmd-dock" role="region" aria-label="Commit the quarter">
          <div className="inner">
            <div className="sum">
              <span>Posture: {posture?.name ?? 'not chosen'}</span>
              <span>Proposals: {d.board.propose.length}</span>
              <span>Investigations: {d.intelligence.investigate.length} ({spentAttention}/{budget} pts)</span>
            </div>
            {confirming ? (
              <div className="row">
                <span className="small">Commit {qLabel(next)}? Decisions cannot be changed afterwards.</span>
                <button type="button" className="btn btn-lab" onClick={commit} disabled={busy}>{busy ? <span className="spinner" aria-hidden="true" /> : null}Commit quarter</button>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)} disabled={busy}>Back</button>
              </div>
            ) : (
              <div className="row">
              {previewAllowed ? (
                <button type="button" className="btn" onClick={runPreview} disabled={previewing}>
                  {previewing ? <span className="spinner" aria-hidden="true" /> : null}Preview {qLabel(next)}
                </button>
              ) : null}
              {canCommit ? (
                <button type="button" className="btn btn-lab" onClick={() => (d.board.posture ? setConfirming(true) : (setRoom('board'), setError('Commit to a competitive posture in the Boardroom before the first quarter.')))}>
                  Review and commit {qLabel(next)}
                </button>
              ) : (
                <span className="small" role="note">Your areas save automatically. {rights?.team.find((t) => t.role === 'Chief executive')?.name ?? 'The chief executive'} commits the quarter.</span>
              )}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PreviewPanel({ pv, stale, cur, qLabel, config, onClose }: { pv: CapstonePreview; stale: boolean; cur: string; qLabel: (p: number) => string; config: CapstoneWorkspaceData['config']; onClose: () => void }) {
  const m = (v: number) => money(v, cur);
  const rows: [string, CapstonePreview['metrics'][keyof CapstonePreview['metrics']], (v: number) => string][] = [
    ['Revenue', pv.metrics.revenue, m],
    ['Net income', pv.metrics.netIncome, m],
    ['Closing cash', pv.metrics.cash, m],
    ['Programme spend', pv.metrics.programmeSpend, m],
    ['Board confidence', pv.metrics.boardConfidence, (v) => String(Math.round(v * 100))],
  ];
  const name = (id: string) => config.initiatives.find((i) => i.id === id)?.name ?? id;
  return (
    <section className="panel stack" role="region" aria-labelledby="cap-preview-h" style={{ gap: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 id="cap-preview-h" style={{ fontSize: 20 }}>Preview: {qLabel(pv.quarter)} across {pv.worlds} worlds</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Close preview</button>
      </div>
      {stale ? <p className="small" role="status">You have changed decisions since this preview. Run it again to see their effect.</p> : null}
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Preview distribution (scrolls horizontally on narrow screens)">
        <table className="data">
          <caption>Simulated range for next quarter</caption>
          <thead>
            <tr><th scope="col">Measure</th><th scope="col" className="n">10th pct</th><th scope="col" className="n">Median</th><th scope="col" className="n">90th pct</th></tr>
          </thead>
          <tbody>
            {rows.map(([k, dist, f]) => (
              <tr key={k}><th scope="row">{k}</th><td className="n">{f(dist.p10)}</td><td className="n">{f(dist.p50)}</td><td className="n">{f(dist.p90)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="list-plain small stack" style={{ gap: 4 }}>
        <li>Chance of drawing on the revolving facility: <b className="num">{pct(pv.probabilityRevolver, 0)}</b>; emergency borrowing: <b className="num">{pct(pv.probabilityEmergency, 0)}</b></li>
        {pv.proposals.map((x) => (
          <li key={x.initiativeId}>{name(x.initiativeId)}: {x.approved ? 'the board would approve it' : 'the board would decline it'}. {x.reason}</li>
        ))}
        {pv.completion.map((c) => (
          <li key={c.projectId}>{c.name}: completes this quarter in <b className="num">{pct(c.probability, 0)}</b> of worlds (estimated from the published prior, your reports and audits)</li>
        ))}
      </ul>
      <p className="tiny muted">{pv.basis}</p>
    </section>
  );
}

function MarketPanel({ market, record, ownShare, cur }: { market: MarketStatus; record?: NonNullable<CapstoneWorkspaceData['view']['core']['history'][number]['market']>; ownShare?: number; cur: string }) {
  return (
    <div className="panel stack" aria-labelledby="mkt-h">
      <div className="panel-head">
        <h2 id="mkt-h" style={{ fontSize: 18 }}>Shared market</h2>
        <span className="cmd-eyebrow">{market.status === 'forming' ? 'opens when the first quarter clears' : market.status === 'completed' ? 'closed' : `deciding quarter ${market.deciding}`}</span>
      </div>
      <p className="small ink2">
        You compete for the same customers as the other executive teams in your cohort. Their prices, quality and reach move your demand, and yours move theirs. You see what the market sees: their prices and an estimate of their share, never their decisions. Other teams&rsquo; shares are market-research estimates (≈).
      </p>
      <div className="table-wrap">
      <table className="data">
        <caption className="sr-only">Teams in the market</caption>
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col" className="n">Average price</th>
            <th scope="col" className="n">Share</th>
            <th scope="col">This quarter</th>
          </tr>
        </thead>
        <tbody>
          {market.teams.map((t) => {
            const r = record?.rivals.find((x) => x.name === t.label);
            return (
              <tr key={t.label}>
                <th scope="row">{t.label}{t.you ? ' (you)' : ''}</th>
                <td className="n">{t.you ? (record ? money(record.offer.avgPrice, cur) : '—') : r ? money(r.avgPrice, cur) : '—'}</td>
                <td className="n">{t.you ? (ownShare !== undefined ? pct(ownShare, 0) : '—') : r ? `≈ ${pct(r.shareEstimate, 0)}` : '—'}</td>
                <td>{t.finished ? 'Out of the market' : t.committed ? '✓ Committed' : 'Deciding'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      {market.status !== 'forming' ? <p className="tiny muted">Board share targets are restated for the number of teams in the market; the board&rsquo;s reasons show the restated figure.</p> : null}
    </div>
  );
}

function Inst({ k, v, d, accent }: { k: string; v: string; d?: { text: string; good?: boolean; bad?: boolean }; accent?: boolean }) {
  return (
    <div className={`cmd-inst ${accent ? 'accent' : ''}`}>
      <span className="k">{k}</span>
      <span className="v">{v}</span>
      {d ? (
        <span className={`d ${d.good ? 'good' : d.bad ? 'bad' : ''}`}>
          <span aria-hidden="true">{d.good ? '▲ ' : d.bad ? '▼ ' : ''}</span>
          {d.text}
          <span className="sr-only">{d.good ? ' (favourable)' : d.bad ? ' (unfavourable)' : ''}</span>
        </span>
      ) : null}
    </div>
  );
}

function OutcomeReveal({ data, qLabel, onClose }: { data: CapstoneWorkspaceData; qLabel: (p: number) => string; onClose: () => void }) {
  const rec = data.view.history.at(-1)!;
  const core = data.view.core.history.at(-1)!;
  const cur = data.config.enterprise.currencySymbol;
  const b = data.view.board.history.at(-1)!;
  return (
    <section className="cmd-reveal" aria-labelledby="reveal-h">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 id="reveal-h" style={{ fontSize: 20, margin: 0 }}>{qLabel(rec.period)}: the quarter closes</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Dismiss</button>
      </div>
      <div className="cmd-instruments">
        <Inst k="Revenue" v={money(core.kpis.revenue, cur, { compact: true })} />
        <Inst k="Net income" v={money(core.kpis.netIncome, cur, { compact: true })} d={{ text: core.kpis.netIncome >= 0 ? 'Profit' : 'Loss', good: core.kpis.netIncome >= 0, bad: core.kpis.netIncome < 0 }} />
        <Inst k="Programme spend" v={money(rec.programmeSpend.capex + rec.programmeSpend.opex, cur, { compact: true })} />
        <Inst k="Board confidence" v={`${Math.round(b.confidence * 100)}`} accent />
      </div>
      {rec.proposals.length ? (
        <ul className="small" style={{ margin: 0 }}>
          {rec.proposals.map((p) => <li key={p.initiativeId}><strong>{p.approved ? '✓ Approved' : '✕ Declined'}</strong>: {data.config.initiatives.find((i) => i.id === p.initiativeId)?.name}. {p.reason}</li>)}
        </ul>
      ) : null}
      {b.reasons.length ? <p className="small ink2" style={{ margin: 0 }}><strong>The board&rsquo;s view:</strong> {b.reasons.join(' ')}</p> : null}
    </section>
  );
}
