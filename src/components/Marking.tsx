'use client';
/**
 * Marking sheet controls: policy, per-run marks and release. The server
 * enforces every rule (blind second marking, different markers, moderation
 * rationale, administrator-only release); this component only presents them.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/workspace/api';

type Shown = { mark: number; by: string; yours: boolean; note: string | null; at: string } | { hidden: true; yours: false } | null;
export interface MarkingRow {
  sessionId: string;
  participant: string;
  finished: boolean;
  progress: string;
  suggested: number | null;
  first: Shown;
  second: Shown;
  agreed: { mark: number; by: string; feedback: string | null; note: string | null; at: string } | null;
  gap: number | null;
  needsRationale: boolean;
  stage: 'awaiting-first' | 'awaiting-second' | 'awaiting-agreement' | 'agreed';
  canSecondMark: boolean;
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

export function MarkingPolicyForm({ assignmentId, policy, locked }: { assignmentId: string; policy: { secondMarking: boolean; threshold: number; exam?: boolean }; locked: boolean }) {
  const [second, setSecond] = useState(policy.secondMarking);
  const [exam, setExam] = useState(Boolean(policy.exam));
  const [threshold, setThreshold] = useState(String(policy.threshold));
  const { busy, run, note } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api(`/api/assignments/${assignmentId}/marking`, { method: 'PUT', json: { secondMarking: second, threshold: Number(threshold), exam } });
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

export function MarkRowForm({ assignmentId, row, released, secondMarking, threshold }: { assignmentId: string; row: MarkingRow; released: boolean; secondMarking: boolean; threshold: number }) {
  const stage = row.stage === 'awaiting-first' ? 'first' : row.stage === 'awaiting-second' ? 'second' : 'agreed';
  const [mark, setMark] = useState(stage === 'agreed' && row.agreed ? String(row.agreed.mark) : '');
  const [feedback, setFeedback] = useState(row.agreed?.feedback ?? '');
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
                json: { sessionId: row.sessionId, stage, mark: Number(mark), ...(stage === 'agreed' ? { feedback } : {}), ...(noteText.trim() ? { note: noteText } : {}) },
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
            <div className="field" style={{ maxWidth: 160 }}>
              <label htmlFor={`mk-${id}`}>Mark (0–100)</label>
              <input id={`mk-${id}`} className="input num" type="number" min={0} max={100} step={0.1} required value={mark} onChange={(e) => setMark(e.target.value)} />
            </div>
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
                Record {label.toLowerCase()}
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
