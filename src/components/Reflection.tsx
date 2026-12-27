'use client';
/**
 * A team member's own contribution record (read-only, recorded by the server)
 * and their individual reflection. The server enforces every rule.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/workspace/api';
import { dateTime } from '@/lib/format';

export interface ReflectionData {
  finished: boolean;
  released: boolean;
  quarters: { period: number; sections: string[]; saves: number; committed: boolean }[];
  reflection: { contribution: string; learning: string; updatedAt: string; submittedAt: string | null } | null;
}

const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

export function ContributionTable({ quarters, caption }: { quarters: ReflectionData['quarters']; caption: string }) {
  if (!quarters.length) return <p className="small muted">No draft changes or commits recorded.</p>;
  return (
    <table className="rb-table small">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Quarter</th>
          <th scope="col">Sections changed</th>
          <th scope="col" className="num">Saves</th>
          <th scope="col">Committed</th>
        </tr>
      </thead>
      <tbody>
        {quarters.map((q) => (
          <tr key={q.period}>
            <th scope="row">Q{q.period}</th>
            <td>{q.sections.length ? q.sections.join(', ') : '—'}</td>
            <td className="num">{q.saves}</td>
            <td>{q.committed ? 'Yes' : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Reflection({ runId, data }: { runId: string; data: ReflectionData }) {
  const router = useRouter();
  const [contribution, setContribution] = useState(data.reflection?.contribution ?? '');
  const [learning, setLearning] = useState(data.reflection?.learning ?? '');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const submitted = Boolean(data.reflection?.submittedAt);
  const closed = submitted || data.released || !data.finished;
  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Something went wrong.' });
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };
  const save = () => api(`/api/runs/${runId}/reflection`, { method: 'PUT', json: { contribution, learning } });

  return (
    <div className="stack-lg">
      <section className="panel stack" aria-labelledby="rec-h">
        <h2 id="rec-h" style={{ fontSize: 18 }}>What Praxis recorded</h2>
        <ContributionTable quarters={data.quarters} caption="Your recorded changes to the team’s decisions, by quarter" />
        <p className="tiny muted" style={{ margin: 0 }}>
          An activity record of which sections of the shared decisions you changed and whether you committed the quarter. It says nothing about the quality of your thinking or work done in discussion, which is why your reflection matters.
        </p>
      </section>

      <section className="panel stack" aria-labelledby="refl-h">
        <h2 id="refl-h" style={{ fontSize: 18 }}>Your reflection</h2>
        {!data.finished ? (
          <p className="small">Your reflection opens when the run has finished.</p>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              act(async () => {
                await save();
                return 'Reflection saved.';
              });
            }}
          >
            <fieldset className="bare-fieldset stack" disabled={closed || busy}>
              <legend className="sr-only">Reflection</legend>
              <div className="field">
                <label htmlFor="rf-contribution">Your contribution</label>
                <textarea id="rf-contribution" className="input" rows={8} maxLength={6000} value={contribution} onChange={(e) => setContribution(e.target.value)} aria-describedby="rf-contribution-h" />
                <span id="rf-contribution-h" className="hint">
                  What did you do for the team: which decisions you led or shaped, analysis you did, arguments you made, and where you deferred to others? Cite quarters. About 300 words; {words(contribution)} so far.
                </span>
              </div>
              <div className="field">
                <label htmlFor="rf-learning">What you learned and would do differently</label>
                <textarea id="rf-learning" className="input" rows={6} maxLength={6000} value={learning} onChange={(e) => setLearning(e.target.value)} aria-describedby="rf-learning-h" />
                <span id="rf-learning-h" className="hint">About your own judgement and how the team worked, not only the results. About 200 words; {words(learning)} so far.</span>
              </div>
              {!closed ? (
                <div className="row">
                  <button type="submit" className="btn btn-sm">Save reflection</button>
                  {confirm ? (
                    <>
                      <span className="small">Submit? Your reflection cannot change afterwards.</span>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() =>
                          act(async () => {
                            await save();
                            await api(`/api/runs/${runId}/reflection/submit`, { method: 'POST' });
                            return 'Submitted. Your markers will read your reflection with the team’s record.';
                          })
                        }
                      >
                        Submit reflection
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirm(false)}>Cancel</button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-sm" onClick={() => setConfirm(true)} disabled={!contribution.trim()}>Submit…</button>
                  )}
                </div>
              ) : null}
            </fieldset>
            <p className="tiny muted" style={{ margin: 0 }}>
              {submitted
                ? `Submitted ${dateTime(data.reflection!.submittedAt!)}; it can no longer change.`
                : data.released
                  ? 'Marks have been released, so reflections are closed.'
                  : data.reflection
                    ? `Last saved ${dateTime(data.reflection.updatedAt)}. Not yet submitted: markers see it only once you submit.`
                    : 'Not yet saved. Markers see your reflection only once you submit it.'}
            </p>
          </form>
        )}
        {msg ? <p className={`small notice ${msg.ok ? 'notice-positive' : 'notice-critical'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p> : null}
      </section>
    </div>
  );
}
