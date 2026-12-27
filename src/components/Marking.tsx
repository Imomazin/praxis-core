'use client';
/**
 * Marking sheet controls: policy, per-run marks and release. The server
 * enforces every rule (blind second marking, different markers, moderation
 * rationale, administrator-only release); this component only presents them.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/workspace/api';
import { capstoneRubricTemplate, levelFor, rubricSchema, weightedMark, type CriterionScores, type Rubric } from '@/lib/rubric';

type Shown = { mark: number; by: string; yours: boolean; note: string | null; at: string; criteria?: CriterionScores | null } | { hidden: true; yours: false } | null;
export interface MemberRow {
  userId: string | null;
  name: string;
  role: string | null;
  quarters: { period: number; sections: string[]; saves: number; committed: boolean }[];
  reflection: { contribution: string; learning: string; submittedAt: string | null } | null;
  individual: { mark: number; by: string; feedback: string | null; note: string | null; at: string } | null;
}
export interface MarkingRow {
  sessionId: string;
  participant: string;
  finished: boolean;
  progress: string;
  suggested: number | null;
  first: Shown;
  second: Shown;
  agreed: { mark: number; by: string; feedback: string | null; note: string | null; at: string; criteria?: CriterionScores | null } | null;
  gap: number | null;
  needsRationale: boolean;
  stage: 'awaiting-first' | 'awaiting-second' | 'awaiting-agreement' | 'agreed';
  canSecondMark: boolean;
  team?: boolean;
  members?: MemberRow[];
  exams?: { participant: string; submittedAt: string | null; objectiveScore: number | null; written: { id: string; prompt: string; answer: string | null }[] }[];
}

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Something went wrong.' });
    } finally {
      setBusy(false);
    }
  };
  const note = msg ? (
    <p className={`small notice ${msg.ok ? 'notice-positive' : 'notice-critical'}`} role={msg.ok ? 'status' : 'alert'}>
      {msg.text}
    </p>
  ) : null;
  return { busy, run, note };
}

export function MarkingPolicyForm({ assignmentId, policy, locked, teamAssignment = false }: { assignmentId: string; policy: { secondMarking: boolean; threshold: number; exam?: boolean; individualMarks?: boolean }; locked: boolean; teamAssignment?: boolean }) {
  const [second, setSecond] = useState(policy.secondMarking);
  const [exam, setExam] = useState(Boolean(policy.exam));
  const [individual, setIndividual] = useState(Boolean(policy.individualMarks));
  const [threshold, setThreshold] = useState(String(policy.threshold));
  const { busy, run, note } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api(`/api/assignments/${assignmentId}/marking`, { method: 'PUT', json: { secondMarking: second, threshold: Number(threshold), exam, ...(teamAssignment ? { individualMarks: individual } : {}) } });
          return 'Marking policy saved.';
        });
      }}
    >
      <fieldset className="bare-fieldset stack" disabled={locked || busy}>
        <legend className="sr-only">Marking policy</legend>
        <label className="check" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" checked={second} onChange={(e) => setSecond(e.target.checked)} />
          <span>Independent second marking (blind: neither marker sees the other&rsquo;s mark until both are in)</span>
        </label>
        <label className="check" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" checked={exam} onChange={(e) => setExam(e.target.checked)} />
          <span>Individual board examination: once the run ends, each participant answers their own paper on the run&rsquo;s results (six questions computed from their accounts, two written board-defence questions)</span>
        </label>
        {teamAssignment ? (
          <label className="check" style={{ alignItems: 'flex-start' }}>
            <input type="checkbox" checked={individual} onChange={(e) => setIndividual(e.target.checked)} />
            <span>Individual marks within teams: after the team&rsquo;s agreed mark, each member receives their own mark, set against the contribution record and their reflection. A mark that differs from the team&rsquo;s needs a rationale.</span>
          </label>
        ) : null}
        <div className="field" style={{ maxWidth: 320 }}>
          <label htmlFor="mk-threshold">Moderation threshold (marks)</label>
          <input id="mk-threshold" className="input num" type="number" min={0} max={100} step={0.5} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          <span className="hint">If first and second marks differ by more than this, the agreed mark needs a written rationale.</span>
        </div>
        <div>
          <button type="submit" className="btn btn-sm">
            Save policy
          </button>
        </div>
      </fieldset>
      {note}
    </form>
  );
}

const showMark = (m: Shown) => (!m ? '—' : 'hidden' in m ? 'Recorded (hidden until both marks are in)' : `${m.mark}${m.yours ? ' (you)' : ` · ${m.by}`}`);

export function MarkRowForm({ assignmentId, row, released, secondMarking, threshold, rubric = null }: { assignmentId: string; row: MarkingRow; released: boolean; secondMarking: boolean; threshold: number; rubric?: Rubric | null }) {
  const stage = row.stage === 'awaiting-first' ? 'first' : row.stage === 'awaiting-second' ? 'second' : 'agreed';
  const [mark, setMark] = useState(stage === 'agreed' && row.agreed ? String(row.agreed.mark) : '');
  const [feedback, setFeedback] = useState(row.agreed?.feedback ?? '');
  const [crit, setCrit] = useState<Record<string, string>>(() =>
    Object.fromEntries((rubric?.criteria ?? []).map((c) => [c.id, stage === 'agreed' && row.agreed?.criteria ? String(row.agreed.criteria[c.id] ?? '') : ''])),
  );
  // The form stays mounted across stages so its confirmation survives the refresh; reset the inputs when the stage moves on.
  useEffect(() => {
    setMark(stage === 'agreed' && row.agreed ? String(row.agreed.mark) : '');
    setCrit(Object.fromEntries((rubric?.criteria ?? []).map((c) => [c.id, stage === 'agreed' && row.agreed?.criteria ? String(row.agreed.criteria[c.id] ?? '') : ''])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);
  const critNums: CriterionScores = Object.fromEntries(Object.entries(crit).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, Number(v)]));
  const allScored = rubric ? rubric.criteria.every((c) => crit[c.id]?.trim() !== '' && Number.isFinite(Number(crit[c.id]))) : false;
  const preview = rubric && allScored ? weightedMark(rubric, critNums) : null;
  const [noteText, setNoteText] = useState('');
  const { busy, run, note } = useAction();
  const blocked = released || !row.finished || (stage === 'second' && !row.canSecondMark);
  const label = stage === 'first' ? 'First mark' : stage === 'second' ? 'Second mark' : row.agreed ? 'Revise the agreed mark' : 'Agreed mark';
  const id = row.sessionId.slice(0, 8);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <dl className="small" style={{ margin: 0, display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 12, rowGap: 2 }}>
        <dt className="muted">First</dt>
        <dd style={{ margin: 0 }}>{showMark(row.first)}</dd>
        {secondMarking ? (
          <>
            <dt className="muted">Second</dt>
            <dd style={{ margin: 0 }}>{showMark(row.second)}</dd>
          </>
        ) : null}
        <dt className="muted">Agreed</dt>
        <dd style={{ margin: 0 }}>{row.agreed ? `${row.agreed.mark} · ${row.agreed.by}` : '—'}</dd>
        {row.gap !== null ? (
          <>
            <dt className="muted">Gap</dt>
            <dd style={{ margin: 0 }}>
              {row.gap}
              {row.needsRationale ? ` (more than ${threshold}: rationale required)` : ''}
            </dd>
          </>
        ) : null}
      </dl>
      {rubric ? <CriterionTrail rubric={rubric} row={row} secondMarking={secondMarking} /> : null}
      {!row.finished ? (
        <p className="tiny muted">Marked after the run finishes.</p>
      ) : released ? null : stage === 'second' && !row.canSecondMark ? (
        <p className="tiny muted">Waiting for a second marker (someone other than the first marker).</p>
      ) : (
        <form
          className="stack"
          style={{ gap: 6 }}
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api(`/api/assignments/${assignmentId}/marks`, {
                method: 'POST',
                json: { sessionId: row.sessionId, stage, ...(rubric ? { criteria: critNums } : { mark: Number(mark) }), ...(stage === 'agreed' ? { feedback } : {}), ...(noteText.trim() ? { note: noteText } : {}) },
              });
              setNoteText('');
              return `${label} recorded.`;
            });
          }}
        >
          <fieldset className="bare-fieldset stack" style={{ gap: 6 }} disabled={blocked || busy}>
            <legend className="small" style={{ fontWeight: 600 }}>
              {label} for {row.participant}
            </legend>
            {rubric ? (
              <div className="stack" style={{ gap: 6 }}>
                {rubric.criteria.map((c) => (
                  <div key={c.id} className="field rb-crit">
                    <label htmlFor={`cr-${id}-${c.id}`}>
                      {c.title} <span className="muted">({c.weight}%)</span>
                    </label>
                    <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                      <input id={`cr-${id}-${c.id}`} className="input num" style={{ maxWidth: 110 }} type="number" min={0} max={100} step={0.1} required value={crit[c.id] ?? ''} onChange={(e) => setCrit({ ...crit, [c.id]: e.target.value })} aria-describedby={`crd-${id}-${c.id}`} />
                      <span className="tiny muted">{crit[c.id]?.trim() ? levelFor(rubric, Number(crit[c.id]))?.label : ''}</span>
                    </div>
                    <span id={`crd-${id}-${c.id}`} className="hint">{c.description}{c.evidence ? ` Evidence: ${c.evidence}` : ''}</span>
                  </div>
                ))}
                <p className="small" aria-live="polite" style={{ margin: 0 }}>
                  <span className="muted">Weighted mark:</span> {preview !== null ? `${preview} (${levelFor(rubric, preview)?.label})` : 'score every criterion'}
                  <span className="tiny muted"> · computed by the server from the criterion scores</span>
                </p>
              </div>
            ) : (
              <div className="field" style={{ maxWidth: 160 }}>
                <label htmlFor={`mk-${id}`}>Mark (0–100)</label>
                <input id={`mk-${id}`} className="input num" type="number" min={0} max={100} step={0.1} required value={mark} onChange={(e) => setMark(e.target.value)} />
              </div>
            )}
            {stage === 'agreed' ? (
              <div className="field">
                <label htmlFor={`fb-${id}`}>Feedback to the participant</label>
                <textarea id={`fb-${id}`} className="input" rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
              </div>
            ) : null}
            <div className="field">
              <label htmlFor={`nt-${id}`}>{stage === 'agreed' ? `Moderation rationale${row.needsRationale ? ' (required)' : ' (internal)'}` : 'Marker note (internal)'}</label>
              <textarea id={`nt-${id}`} className="input" rows={2} required={stage === 'agreed' && row.needsRationale} value={noteText} onChange={(e) => setNoteText(e.target.value)} />
            </div>
            <div>
              <button type="submit" className="btn btn-sm">
                {label.startsWith('Revise') ? label : `Record ${label.toLowerCase()}`}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {note}
    </div>
  );
}

export function ReleaseMarks({ assignmentId, ready, total }: { assignmentId: string; ready: number; total: number }) {
  const [confirm, setConfirm] = useState(false);
  const { busy, run, note } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      {confirm ? (
        <div className="row">
          <span className="small">Release {total} agreed mark{total === 1 ? '' : 's'} to participants? Marks cannot change after release.</span>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const r = await api<{ released: number }>(`/api/assignments/${assignmentId}/release`, { method: 'POST' });
                setConfirm(false);
                return `Released ${r.released} mark${r.released === 1 ? '' : 's'}.`;
              })
            }
          >
            Release marks
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirm(false)} disabled={busy}>
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-sm" onClick={() => setConfirm(true)}>
          Release {ready} of {total} marks
        </button>
      )}
      {note}
    </div>
  );
}

function CriterionTrail({ rubric, row, secondMarking }: { rubric: Rubric; row: MarkingRow; secondMarking: boolean }) {
  const cols: { label: string; c: CriterionScores | null | undefined }[] = [
    { label: 'First', c: row.first && !('hidden' in row.first) ? row.first.criteria : null },
    ...(secondMarking ? [{ label: 'Second', c: row.second && !('hidden' in row.second) ? row.second.criteria : null }] : []),
    { label: 'Agreed', c: row.agreed?.criteria },
  ];
  if (!cols.some((x) => x.c)) return null;
  return (
    <details>
      <summary className="small">Criterion scores</summary>
      <table className="rb-table small">
        <thead>
          <tr>
            <th scope="col">Criterion</th>
            {cols.map((x) => (
              <th key={x.label} scope="col" className="num">{x.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rubric.criteria.map((cr) => (
            <tr key={cr.id}>
              <th scope="row">{cr.title} <span className="muted">({cr.weight}%)</span></th>
              {cols.map((x) => (
                <td key={x.label} className="num">{x.c ? x.c[cr.id] : '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

type Draft = { title: string; outcomes: { id: string; code: string; text: string }[]; criteria: { id: string; title: string; description: string; weight: string; outcomes: string[]; evidence: string }[]; levels: { label: string; min: string; max: string }[] };
const toDraft = (r: Rubric): Draft => ({
  title: r.title,
  outcomes: r.outcomes.map((o) => ({ ...o })),
  criteria: r.criteria.map((c) => ({ id: c.id, title: c.title, description: c.description, weight: String(c.weight), outcomes: [...c.outcomes], evidence: c.evidence ?? '' })),
  levels: r.levels.map((l) => ({ label: l.label, min: String(l.min), max: String(l.max) })),
});
const fromDraft = (d: Draft) => ({
  title: d.title,
  outcomes: d.outcomes,
  criteria: d.criteria.map((c) => ({ id: c.id, title: c.title, description: c.description, weight: Number(c.weight), outcomes: c.outcomes, ...(c.evidence.trim() ? { evidence: c.evidence } : {}) })),
  levels: d.levels.map((l) => ({ label: l.label, min: Number(l.min), max: Number(l.max) })),
});
const slug = (prefix: string, taken: string[]) => {
  for (let i = 1; ; i++) if (!taken.includes(`${prefix}${i}`)) return `${prefix}${i}`;
};

/** Rubric editor (administrators, before the first mark) or a read-only view once locked. */
export function RubricPanel({ assignmentId, rubric, editable }: { assignmentId: string; rubric: Rubric | null; editable: boolean }) {
  const [draft, setDraft] = useState<Draft | null>(rubric ? toDraft(rubric) : null);
  const { busy, run, note } = useAction();
  if (!editable) {
    return rubric ? <RubricView rubric={rubric} /> : <p className="small muted">No rubric: markers record a single overall mark.</p>;
  }
  if (!draft) {
    return (
      <div className="stack" style={{ gap: 8 }}>
        <p className="small">No rubric: markers record a single overall mark. With a rubric, markers score each criterion and the mark is the weighted sum, mapped to your module&rsquo;s learning outcomes.</p>
        <div>
          <button type="button" className="btn btn-sm" onClick={() => setDraft(toDraft(capstoneRubricTemplate()))}>
            Start from the capstone template
          </button>
        </div>
        {note}
      </div>
    );
  }
  const parsed = rubricSchema.safeParse(fromDraft(draft));
  const issues = parsed.success ? [] : [...new Set(parsed.error.issues.map((i) => i.message))];
  const total = draft.criteria.reduce((a, c) => a + (Number(c.weight) || 0), 0);
  const set = (fn: (d: Draft) => void) => {
    const d: Draft = JSON.parse(JSON.stringify(draft));
    fn(d);
    setDraft(d);
  };
  return (
    <form
      className="stack rb-editor"
      style={{ gap: 14 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!parsed.success) return;
        run(async () => {
          await api(`/api/assignments/${assignmentId}/rubric`, { method: 'PUT', json: { rubric: parsed.data } });
          return 'Rubric saved.';
        });
      }}
    >
      <fieldset className="bare-fieldset stack" style={{ gap: 14 }} disabled={busy}>
        <legend className="sr-only">Rubric</legend>
        <div className="field">
          <label htmlFor="rb-title">Rubric title</label>
          <input id="rb-title" className="input" value={draft.title} onChange={(e) => set((d) => void (d.title = e.target.value))} />
        </div>

        <fieldset className="bare-fieldset stack" style={{ gap: 8 }}>
          <legend className="small" style={{ fontWeight: 600 }}>Learning outcomes</legend>
          <p className="tiny muted" style={{ margin: 0 }}>Use your module&rsquo;s approved outcomes. The template&rsquo;s are placeholders.</p>
          {draft.outcomes.map((o, i) => (
            <div key={o.id} className="rb-line">
              <div className="field" style={{ maxWidth: 90 }}>
                <label htmlFor={`rb-oc-${o.id}`}>Code</label>
                <input id={`rb-oc-${o.id}`} className="input" value={o.code} onChange={(e) => set((d) => void (d.outcomes[i].code = e.target.value))} />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label htmlFor={`rb-ot-${o.id}`}>Outcome</label>
                <input id={`rb-ot-${o.id}`} className="input" value={o.text} onChange={(e) => set((d) => void (d.outcomes[i].text = e.target.value))} />
              </div>
              <button type="button" className="btn btn-sm btn-ghost" aria-label={`Remove ${o.code}`} onClick={() => set((d) => { d.outcomes.splice(i, 1); d.criteria.forEach((c) => (c.outcomes = c.outcomes.filter((x) => x !== o.id))); })}>
                Remove
              </button>
            </div>
          ))}
          <div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((d) => { const nid = slug('lo', d.outcomes.map((x) => x.id)); d.outcomes.push({ id: nid, code: nid.toUpperCase(), text: '' }); })}>
              Add an outcome
            </button>
          </div>
        </fieldset>

        <fieldset className="bare-fieldset stack" style={{ gap: 8 }}>
          <legend className="small" style={{ fontWeight: 600 }}>
            Criteria <span className={total === 100 ? 'muted' : 'rb-warn'}>(weights total {total}%{total === 100 ? '' : '; must be 100'})</span>
          </legend>
          {draft.criteria.map((c, i) => (
            <div key={c.id} className="rb-crit-edit stack" style={{ gap: 6 }}>
              <div className="rb-line">
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor={`rb-ct-${c.id}`}>Criterion</label>
                  <input id={`rb-ct-${c.id}`} className="input" value={c.title} onChange={(e) => set((d) => void (d.criteria[i].title = e.target.value))} />
                </div>
                <div className="field" style={{ maxWidth: 100 }}>
                  <label htmlFor={`rb-cw-${c.id}`}>Weight %</label>
                  <input id={`rb-cw-${c.id}`} className="input num" type="number" min={1} max={100} step={1} value={c.weight} onChange={(e) => set((d) => void (d.criteria[i].weight = e.target.value))} />
                </div>
                <button type="button" className="btn btn-sm btn-ghost" aria-label={`Remove ${c.title || 'criterion'}`} onClick={() => set((d) => void d.criteria.splice(i, 1))}>
                  Remove
                </button>
              </div>
              <div className="field">
                <label htmlFor={`rb-cd-${c.id}`}>What markers look for</label>
                <textarea id={`rb-cd-${c.id}`} className="input" rows={2} value={c.description} onChange={(e) => set((d) => void (d.criteria[i].description = e.target.value))} />
              </div>
              <div className="field">
                <label htmlFor={`rb-ce-${c.id}`}>Evidence in Praxis (optional)</label>
                <input id={`rb-ce-${c.id}`} className="input" value={c.evidence} onChange={(e) => set((d) => void (d.criteria[i].evidence = e.target.value))} />
              </div>
              <fieldset className="bare-fieldset">
                <legend className="tiny muted">Assesses</legend>
                <div className="row" style={{ gap: 12 }}>
                  {draft.outcomes.map((o) => (
                    <label key={o.id} className="small row" style={{ gap: 4 }}>
                      <input type="checkbox" checked={c.outcomes.includes(o.id)} onChange={(e) => set((d) => void (d.criteria[i].outcomes = e.target.checked ? [...d.criteria[i].outcomes, o.id] : d.criteria[i].outcomes.filter((x) => x !== o.id)))} />
                      {o.code}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          ))}
          <div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((d) => void d.criteria.push({ id: slug('c', d.criteria.map((x) => x.id)), title: '', description: '', weight: '0', outcomes: [], evidence: '' }))}>
              Add a criterion
            </button>
          </div>
        </fieldset>

        <fieldset className="bare-fieldset stack" style={{ gap: 8 }}>
          <legend className="small" style={{ fontWeight: 600 }}>Levels (your institution&rsquo;s marking scale)</legend>
          {draft.levels.map((l, i) => (
            <div key={i} className="rb-line">
              <div className="field" style={{ flex: 1 }}>
                <label htmlFor={`rb-ll-${i}`}>Level</label>
                <input id={`rb-ll-${i}`} className="input" value={l.label} onChange={(e) => set((d) => void (d.levels[i].label = e.target.value))} />
              </div>
              <div className="field" style={{ maxWidth: 80 }}>
                <label htmlFor={`rb-lmin-${i}`}>From</label>
                <input id={`rb-lmin-${i}`} className="input num" type="number" min={0} max={100} value={l.min} onChange={(e) => set((d) => void (d.levels[i].min = e.target.value))} />
              </div>
              <div className="field" style={{ maxWidth: 80 }}>
                <label htmlFor={`rb-lmax-${i}`}>To</label>
                <input id={`rb-lmax-${i}`} className="input num" type="number" min={0} max={100} value={l.max} onChange={(e) => set((d) => void (d.levels[i].max = e.target.value))} />
              </div>
              <button type="button" className="btn btn-sm btn-ghost" aria-label={`Remove level ${l.label}`} onClick={() => set((d) => void d.levels.splice(i, 1))}>
                Remove
              </button>
            </div>
          ))}
          <div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((d) => void d.levels.push({ label: '', min: '', max: '' }))}>
              Add a level
            </button>
          </div>
        </fieldset>

        {issues.length ? (
          <ul className="rb-issues small" aria-live="polite">
            {issues.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        ) : (
          <p className="small muted" aria-live="polite">The rubric is complete.</p>
        )}
        <div className="row">
          <button type="submit" className="btn btn-sm" disabled={!parsed.success}>
            Save rubric
          </button>
          {rubric ? (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => run(async () => { await api(`/api/assignments/${assignmentId}/rubric`, { method: 'PUT', json: { rubric: null } }); setDraft(null); return 'Rubric removed.'; })}>
              Remove the rubric
            </button>
          ) : (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDraft(null)}>
              Discard
            </button>
          )}
        </div>
        <p className="tiny muted">The rubric locks when the first mark is recorded, so every mark uses the same rubric.</p>
      </fieldset>
      {note}
    </form>
  );
}

export function RubricView({ rubric }: { rubric: Rubric }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      <p className="small" style={{ fontWeight: 600, margin: 0 }}>{rubric.title}</p>
      <table className="rb-table small">
        <thead>
          <tr>
            <th scope="col">Criterion</th>
            <th scope="col" className="num">Weight</th>
            <th scope="col">Outcomes</th>
          </tr>
        </thead>
        <tbody>
          {rubric.criteria.map((c) => (
            <tr key={c.id}>
              <th scope="row">{c.title}</th>
              <td className="num">{c.weight}%</td>
              <td>{c.outcomes.map((o) => rubric.outcomes.find((x) => x.id === o)?.code ?? o).join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="tiny muted" style={{ margin: 0 }}>Levels: {[...rubric.levels].sort((a, b) => a.min - b.min).map((l) => `${l.label} ${l.min}–${l.max}`).join(' · ')}</p>
    </div>
  );
}

/** One team member's individual mark, set against the team's agreed mark (server enforces the rules). */
export function IndividualMarkForm({ assignmentId, sessionId, member, teamMark, released }: { assignmentId: string; sessionId: string; member: MemberRow; teamMark: number | null; released: boolean }) {
  const [mark, setMark] = useState(member.individual ? String(member.individual.mark) : teamMark !== null ? String(teamMark) : '');
  const [feedback, setFeedback] = useState(member.individual?.feedback ?? '');
  const [noteText, setNoteText] = useState('');
  const { busy, run, note } = useAction();
  // The team mark may arrive after this form mounts (router refresh): default to it until a mark is recorded.
  useEffect(() => {
    if (!member.individual && teamMark !== null) setMark(String(teamMark));
  }, [teamMark, member.individual]);
  const uid = member.userId ?? 'gone';
  const id = `${sessionId.slice(0, 8)}-${uid.slice(0, 8)}`;
  const differs = teamMark !== null && mark.trim() !== '' && Number(mark) !== teamMark;
  if (!member.userId) return null;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <p className="small" style={{ margin: 0 }}>
        <span className="muted">Individual mark:</span> {member.individual ? `${member.individual.mark} · ${member.individual.by}` : '—'}
      </p>
      {released ? null : teamMark === null ? (
        <p className="tiny muted" style={{ margin: 0 }}>Record the team&rsquo;s agreed mark first.</p>
      ) : (
        <form
          className="stack"
          style={{ gap: 6 }}
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api(`/api/assignments/${assignmentId}/marks`, { method: 'POST', json: { sessionId, stage: 'agreed', memberId: member.userId, mark: Number(mark), ...(feedback.trim() ? { feedback } : {}), ...(noteText.trim() ? { note: noteText } : {}) } });
              setNoteText('');
              return `Individual mark for ${member.name} recorded.`;
            });
          }}
        >
          <fieldset className="bare-fieldset stack" style={{ gap: 6 }} disabled={busy}>
            <legend className="sr-only">Individual mark for {member.name}</legend>
            <div className="field" style={{ maxWidth: 200 }}>
              <label htmlFor={`im-${id}`}>Individual mark for {member.name}</label>
              <input id={`im-${id}`} className="input num" type="number" min={0} max={100} step={0.1} required value={mark} onChange={(e) => setMark(e.target.value)} />
              <span className="hint">Team mark {teamMark}.</span>
            </div>
            <div className="field">
              <label htmlFor={`if-${id}`}>Individual feedback (optional; replaces the team feedback for this member)</label>
              <textarea id={`if-${id}`} className="input" rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor={`in-${id}`}>{differs ? 'Rationale, citing the contribution evidence (required)' : 'Rationale (internal)'}</label>
              <textarea id={`in-${id}`} className="input" rows={2} required={differs} value={noteText} onChange={(e) => setNoteText(e.target.value)} />
            </div>
            <div>
              <button type="submit" className="btn btn-sm">{member.individual ? 'Revise individual mark' : 'Record individual mark'}</button>
            </div>
          </fieldset>
        </form>
      )}
      {note}
    </div>
  );
}
