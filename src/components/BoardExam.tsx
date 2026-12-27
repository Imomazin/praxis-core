'use client';
/**
 * The participant's board examination. Questions come from the server with
 * exhibits drawn from the participant's own accounts; answer keys arrive only
 * after the assignment's marks are released. The server enforces every rule.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/workspace/api';
import type { ExamQuestion } from '@/engine/exam/board-exam';
import { dateTime } from '@/lib/format';

export interface ExamData {
  questions: ExamQuestion[];
  answers: Record<string, string | number>;
  startedAt: string;
  submittedAt: string | null;
  review: null | {
    score: number | null;
    correct: number;
    objective: number;
    items: { id: string; correct: boolean | null; answer: number | string | null; explanation: string }[];
  };
}

const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

export function BoardExam({ runId, exam }: { runId: string; exam: ExamData }) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(exam.answers).map(([k, v]) => [k, String(v)])));
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const submitted = Boolean(exam.submittedAt);
  const set = (id: string, v: string) => setAnswers((a) => ({ ...a, [id]: v }));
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
  const unanswered = exam.questions.filter((q) => !answers[q.id]?.trim()).length;
  const review = exam.review;

  return (
    <div className="stack-lg">
      <div className="panel stack" style={{ gap: 8 }}>
        <p className="measure" style={{ margin: 0 }}>
          The board is examining you individually on your organisation&rsquo;s results. Every figure below comes from your own accounts. Six questions test your reading of those accounts; two ask you to defend your decisions in writing, and your markers judge those. Your paper is your own: team members receive different questions.
        </p>
        <p className="tiny muted" style={{ margin: 0 }}>
          Started {dateTime(exam.startedAt)}.{' '}
          {submitted ? `Submitted ${dateTime(exam.submittedAt!)}; it can no longer change.` : 'Answers are saved when you choose Save; submitting is final.'}{' '}
          The computed score is evidence for your markers, not your mark. Correct answers and explanations appear after your institution releases marks.
        </p>
        {review ? (
          <p className="small" role="status" style={{ margin: 0 }}>
            <strong>{review.correct} of {review.objective}</strong> computed questions answered within tolerance. Your official mark is on the debrief page.
          </p>
        ) : null}
      </div>

      <form
        className="stack-lg"
        onSubmit={(e) => {
          e.preventDefault();
          act(async () => {
            await api(`/api/runs/${runId}/exam`, { method: 'PUT', json: { answers } });
            return 'Answers saved.';
          });
        }}
      >
        <fieldset className="bare-fieldset stack-lg" disabled={submitted || busy}>
          <legend className="sr-only">Examination questions</legend>
          {exam.questions.map((q, i) => {
            const item = review?.items.find((x) => x.id === q.id);
            return (
              <section key={q.id} className="panel stack" aria-labelledby={`q-${q.id}`}>
                <div className="row-between">
                  <h2 id={`q-${q.id}`} style={{ fontSize: 17, margin: 0 }}>
                    Question {i + 1} <span className="tiny muted">· {q.topic}</span>
                  </h2>
                  {item && item.correct !== null ? <span className={`tag ${item.correct ? 'tag-good' : 'tag-crit'}`}>{item.correct ? '✓ Within tolerance' : '✕ Not within tolerance'}</span> : null}
                </div>
                <p style={{ margin: 0 }}>{q.prompt}</p>
                {q.kind !== 'written' ? (
                  <table className="data" style={{ maxWidth: 560 }}>
                    <caption>{q.exhibit.caption}</caption>
                    <tbody>
                      {q.exhibit.rows.map(([k, v]) => (
                        <tr key={k}><td>{k}</td><td className="n">{v}</td></tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {q.kind === 'numeric' ? (
                  <div className="field" style={{ maxWidth: 260 }}>
                    <label htmlFor={`a-${q.id}`}>Your answer</label>
                    <input id={`a-${q.id}`} className="input num" inputMode="decimal" value={answers[q.id] ?? ''} onChange={(e) => set(q.id, e.target.value)} aria-describedby={`h-${q.id}`} />
                    <span id={`h-${q.id}`} className="hint">{q.hint}</span>
                  </div>
                ) : q.kind === 'choice' ? (
                  <fieldset className="bare-fieldset stack" style={{ gap: 6 }}>
                    <legend className="small">Choose one</legend>
                    {q.options.map((o) => (
                      <label key={o.id} className="check">
                        <input type="radio" name={`a-${q.id}`} value={o.id} checked={answers[q.id] === o.id} onChange={() => set(q.id, o.id)} />
                        <span>{o.label}</span>
                      </label>
                    ))}
                  </fieldset>
                ) : (
                  <div className="field">
                    <label htmlFor={`a-${q.id}`}>Your answer</label>
                    <textarea id={`a-${q.id}`} className="input" rows={8} maxLength={4000} value={answers[q.id] ?? ''} onChange={(e) => set(q.id, e.target.value)} aria-describedby={`h-${q.id}`} />
                    <span id={`h-${q.id}`} className="hint">
                      {q.guidance} About {q.maxWords} words; {words(answers[q.id] ?? '')} so far.
                    </span>
                  </div>
                )}
                {item ? (
                  <div className="notice small" style={{ margin: 0 }}>
                    {item.answer !== null ? <p style={{ margin: 0 }}><strong>Answer:</strong> {typeof item.answer === 'number' ? (Math.round(item.answer * 100) / 100).toLocaleString('en-GB') : item.answer}</p> : null}
                    <p style={{ margin: 0 }}>{item.explanation}</p>
                  </div>
                ) : null}
              </section>
            );
          })}
        </fieldset>
        {!submitted ? (
          <div className="row">
            <button type="submit" className="btn" disabled={busy}>Save answers</button>
            {confirm ? (
              <>
                <span className="small">{unanswered ? `${unanswered} question${unanswered === 1 ? ' is' : 's are'} unanswered. ` : ''}Submitting is final.</span>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      await api(`/api/runs/${runId}/exam/submit`, { method: 'POST', json: { answers } });
                      return 'Submitted. Your markers will see your answers.';
                    })
                  }
                >
                  Submit to the board
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirm(false)} disabled={busy}>Cancel</button>
              </>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => setConfirm(true)} disabled={busy}>Submit…</button>
            )}
          </div>
        ) : null}
        {msg ? <p className={`small notice ${msg.ok ? 'notice-positive' : 'notice-critical'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p> : null}
      </form>
    </div>
  );
}
