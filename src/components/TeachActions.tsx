'use client';
import { EXEC_ROLES, parseRole } from '@/engine/roles';
import { LAB_LABEL, type LabKey } from '@/engine/labs';
import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/workspace/api';
import { DIFFICULTY_LABEL } from '@/lib/format';

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ kind: 'ok', text });
      router.refresh();
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Something went wrong.' });
    } finally {
      setBusy(false);
    }
  };
  const note = msg ? (
    <p className={`small notice ${msg.kind === 'ok' ? 'notice-positive' : 'notice-critical'}`} role={msg.kind === 'err' ? 'alert' : 'status'}>
      {msg.text}
    </p>
  ) : null;
  return { busy, run, note };
}

function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button className="btn btn-primary" type="submit" disabled={busy}>
      {busy ? <span className="spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function CreateInstitution() {
  const [name, setName] = useState('');
  const { busy, run, note } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api('/api/institutions', { method: 'POST', json: { name } });
          setName('');
          return 'Teaching workspace created. You are its administrator and a facilitator.';
        });
      }}
    >
      <div className="field">
        <label htmlFor="inst">Name of the teaching workspace</label>
        <input id="inst" className="input" required minLength={3} maxLength={160} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. MSc Management, Strategy module 2027" />
        <span className="hint">A workspace holds your cohorts and their data. It is not an endorsement by, or affiliation with, any institution.</span>
      </div>
      <div>
        <Submit busy={busy}>Create workspace</Submit>
      </div>
      {note}
    </form>
  );
}

export function CreateCohort({ organisations }: { organisations: { id: string; name: string }[] }) {
  const [org, setOrg] = useState(organisations[0]?.id ?? '');
  const [name, setName] = useState('');
  const { busy, run, note } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const r = await api<{ join_code: string }>('/api/cohorts', { method: 'POST', json: { organisationId: org, name } });
          setName('');
          return `Cohort created. Join code: ${r.join_code}`;
        });
      }}
    >
      {organisations.length > 1 ? (
        <div className="field">
          <label htmlFor="org">Workspace</label>
          <select id="org" className="select" value={org} onChange={(e) => setOrg(e.target.value)}>
            {organisations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="cohort-name">Cohort name</label>
        <input id="cohort-name" className="input" required minLength={2} maxLength={160} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Seminar group B" />
      </div>
      <div>
        <Submit busy={busy}>Create cohort</Submit>
      </div>
      {note}
    </form>
  );
}

export function CreateAssignment({ cohortId, scenarios }: { cohortId: string; scenarios: { id: string; title: string; lab: string; defaultDifficulty: string }[] }) {
  const [scenarioKey, setScenario] = useState(scenarios[0]?.id ?? '');
  const [difficulty, setDifficulty] = useState(scenarios[0]?.defaultDifficulty ?? 'intermediate');
  const [mode, setMode] = useState<'individual' | 'team' | 'market'>('individual');
  const lab = scenarios.find((s) => s.id === scenarioKey)?.lab;
  const [seed, setSeed] = useState('');
  const { busy, run, note } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api(`/api/cohorts/${cohortId}/assignments`, { method: 'POST', json: { scenarioKey, difficulty, mode, ...(seed ? { seed: Number(seed) } : {}) } });
          return 'Assignment created. Participants can start it from their dashboard.';
        });
      }}
    >
      <div className="decision-grid">
        <div className="field">
          <label htmlFor="as-scen">Scenario</label>
          <select
            id="as-scen"
            className="select"
            value={scenarioKey}
            onChange={(e) => {
              setScenario(e.target.value);
              if (scenarios.find((s) => s.id === e.target.value)?.lab !== 'capstone') setMode((m) => (m === 'market' ? 'individual' : m));
              setDifficulty(scenarios.find((s) => s.id === e.target.value)?.defaultDifficulty ?? difficulty);
            }}
          >
            {scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({LAB_LABEL[s.lab as LabKey]})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="as-diff">Difficulty</label>
          <select id="as-diff" className="select" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
            {Object.entries(DIFFICULTY_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="as-mode">Mode</label>
          <select id="as-mode" className="select" value={mode} onChange={(e) => setMode(e.target.value as 'individual' | 'team' | 'market')}>
            <option value="individual">Individual: one run per participant</option>
            <option value="team">Team: one shared run per team</option>
            {lab === 'capstone' ? <option value="market">Shared market: teams compete for the same customers</option> : null}
          </select>
          {mode === 'market' ? <span className="hint">Each team runs its own enterprise in one market. Quarters clear when every team has committed, or when you close the round. Teams must start before the first quarter clears.</span> : null}
        </div>
        <div className="field">
          <label htmlFor="as-seed">Seed (optional)</label>
          <input id="as-seed" className="input num" type="number" min={1} max={2147483646} value={seed} onChange={(e) => setSeed(e.target.value)} />
          <span className="hint">Every run in the assignment shares one seed, so participants face the same world.</span>
        </div>
      </div>
      <div>
        <Submit busy={busy}>Create assignment</Submit>
      </div>
      {note}
    </form>
  );
}

export function CreateTeams({ cohortId }: { cohortId: string }) {
  const [names, setNames] = useState('');
  const { busy, run, note } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const list = names.split(/[\n,]/).map((n) => n.trim()).filter(Boolean);
          await api(`/api/cohorts/${cohortId}/teams`, { method: 'POST', json: { names: list } });
          setNames('');
          return `${list.length} team${list.length === 1 ? '' : 's'} saved.`;
        });
      }}
    >
      <div className="field">
        <label htmlFor="teams">Team names (comma or one per line)</label>
        <textarea id="teams" className="textarea" style={{ minHeight: 60 }} required value={names} onChange={(e) => setNames(e.target.value)} placeholder="Team Atlas, Team Borealis" />
      </div>
      <div>
        <Submit busy={busy}>Add teams</Submit>
      </div>
      {note}
    </form>
  );
}

export function AssignTeam({ cohortId, userId, teamId, teamRole, teams, label }: { cohortId: string; userId: string; teamId: string | null; teamRole?: string | null; teams: { id: string; name: string }[]; label: string }) {
  const { busy, run, note } = useAction();
  const role = parseRole(teamRole);
  return (
    <span className="stack" style={{ gap: 4 }}>
      <label className="sr-only" htmlFor={`team-${userId}`}>
        Team for {label}
      </label>
      <select
        id={`team-${userId}`}
        className="select"
        style={{ minWidth: 160 }}
        disabled={busy}
        value={teamId ?? ''}
        onChange={(e) => run(async () => void (await api(`/api/cohorts/${cohortId}/teams/members`, { method: 'PUT', json: { userId, teamId: e.target.value || null } })))}
      >
        <option value="">No team</option>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      {teamId ? (
        <>
          <label className="sr-only" htmlFor={`role-${userId}`}>
            Executive role for {label}
          </label>
          <select
            id={`role-${userId}`}
            className="select"
            style={{ minWidth: 160 }}
            disabled={busy}
            value={role ?? ''}
            onChange={(e) => run(async () => void (await api(`/api/cohorts/${cohortId}/teams/members`, { method: 'PUT', json: { userId, teamId, teamRole: e.target.value || null } })))}
          >
            <option value="">No executive role</option>
            {EXEC_ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </>
      ) : null}
      {note}
    </span>
  );
}

export function InjectEvent({ target, events, label }: { target: { runId: string } | { assignmentId: string }; events: { id: string; title: string; description: string }[]; label: string }) {
  const [eventId, setEventId] = useState(events[0]?.id ?? '');
  const [confirm, setConfirm] = useState(false);
  const { busy, run, note } = useAction();
  if (!events.length) return <span className="tiny muted">This scenario has no instructor events.</span>;
  const ev = events.find((e) => e.id === eventId);
  const key = 'runId' in target ? target.runId : target.assignmentId;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row">
        <label className="sr-only" htmlFor={`inj-${key}`}>
          Event to inject for {label}
        </label>
        <select id={`inj-${key}`} className="select" style={{ width: 'auto' }} value={eventId} onChange={(e) => { setEventId(e.target.value); setConfirm(false); }}>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title}
            </option>
          ))}
        </select>
        {confirm ? (
          <>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const r = await api<{ queued: number }>('/api/injections', { method: 'POST', json: { ...target, eventId } });
                  setConfirm(false);
                  return `Queued for the next period in ${r.queued} run${r.queued === 1 ? '' : 's'}.`;
                })
              }
            >
              {busy ? <span className="spinner" aria-hidden="true" /> : null}
              Confirm injection
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => setConfirm(true)}>
            Inject…
          </button>
        )}
      </div>
      {ev && confirm ? <p className="tiny muted">{ev.description} It takes effect when the next period runs, is recorded for replay and is visible to participants.</p> : null}
      {note}
    </div>
  );
}

export function CloseRound({ assignmentId, deciding, committed, playing }: { assignmentId: string; deciding: number; committed: number; playing: number }) {
  const [confirm, setConfirm] = useState(false);
  const [lastClosed, setLastClosed] = useState<number | null>(null);
  const [complete, setComplete] = useState(false);
  const { busy, run, note } = useAction();
  if (complete) return <p className="small" role="status">Market complete. All teams have finished.</p>;
  if (lastClosed === deciding) return <div className="small" role="status">Quarter {deciding} cleared. Updating market status…</div>;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row">
        <span className="small">
          Quarter {deciding}: {committed} of {playing} teams committed.
        </span>
        {confirm ? (
          <>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const r = await api<{ period: number; completed: boolean; filledFromDraft: string[] }>(`/api/assignments/${assignmentId}/close-round`, { method: 'POST', json: { period: deciding } });
                  setLastClosed(r.period);
                  setComplete(r.completed);
                  setConfirm(false);
                  return `Quarter ${r.period} cleared.${r.filledFromDraft.length ? ` Submitted the saved draft for: ${r.filledFromDraft.join(', ')}.` : ''}`;
                })
              }
            >
              Close the round now
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirm(false)} disabled={busy}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => setConfirm(true)} disabled={!playing || busy}>
            Close round {deciding}
          </button>
        )}
      </div>
      {confirm ? <p className="tiny muted">Teams that have not committed are submitted with their saved draft (or the opening defaults). This is recorded in the audit log.</p> : null}
      {note}
    </div>
  );
}
