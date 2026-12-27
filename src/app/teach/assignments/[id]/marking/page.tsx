import type { Metadata } from 'next';
import Link from 'next/link';
import { pageActor, load } from '@/server/pages';
import { markingSheet } from '@/server/marking';
import { IndividualMarkForm, MarkingPolicyForm, MarkRowForm, ReleaseMarks, RubricPanel, type MarkingRow, type MemberRow } from '@/components/Marking';
import { ContributionTable } from '@/components/Reflection';
import { dateTime } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Marking' };

const STAGE: Record<MarkingRow['stage'], string> = {
  'awaiting-first': 'Needs a first mark',
  'awaiting-second': 'Needs a second mark',
  'awaiting-agreement': 'Needs an agreed mark',
  agreed: 'Agreed',
};

export default async function MarkingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const next = `/teach/assignments/${id}/marking`;
  const actor = await pageActor(next);
  const s = await load(next, () => markingSheet(actor, id));
  const released = Boolean(s.assignment.releasedAt);
  return (
    <div className="wrap" style={{ paddingTop: 40, paddingBottom: 80 }}>
      <p className="small">
        <Link href="/teach">Command centre</Link> / <Link href={`/teach/cohorts/${s.assignment.cohortId}`}>Cohort</Link> / Marking
      </p>
      <h1>Marking: {s.assignment.title}</h1>
      <p className="measure ink2">
        The simulation&rsquo;s suggested score is evidence for markers, not a grade. A mark exists only when a marker records it, and participants see suggested simulation scores but cannot see official marks until an organisation administrator releases the agreed marks.
      </p>

      <section className="section-tight grid-2" style={{ alignItems: 'start' }}>
        <div className="panel stack">
          <h2 style={{ fontSize: 18 }}>Policy</h2>
          <MarkingPolicyForm assignmentId={s.assignment.id} policy={s.assignment.policy} locked={s.policyLocked} teamAssignment={s.assignment.mode === 'team' || s.assignment.mode === 'market'} />
          {s.policyLocked ? <p className="tiny muted">Only administrators may change the policy, before the first mark is recorded.</p> : null}
        </div>
        <div className="panel stack" aria-live="polite">
          <h2 style={{ fontSize: 18 }}>Release</h2>
          {released ? (
            <>
              <p className="small">Released {dateTime(s.assignment.releasedAt!)}. Marks can no longer change.</p>
              <p>
                <a className="btn btn-sm" href={`/api/assignments/${s.assignment.id}/marks/export`} download>
                  Download released marks (CSV)
                </a>
              </p>
              <p className="tiny muted">One row per person: the official mark, the team mark for team runs{s.rubric ? ', agreed criterion and outcome scores' : ''} and feedback. Suggested scores, first and second marks and internal notes are not included.</p>
            </>
          ) : (
            <>
              <p className="small">
                {s.assignment.policy.individualMarks
                  ? `${s.ready} of ${s.total} run${s.total === 1 ? ' is' : 's are'} ready: an agreed team mark and an individual mark for every member.`
                  : `${s.ready} of ${s.total} run${s.total === 1 ? '' : 's'} have an agreed mark.`}
              </p>
              {s.canRelease ? (
                <ReleaseMarks assignmentId={s.assignment.id} ready={s.ready} total={s.total} />
              ) : (
                <p className="tiny muted">{s.isApprover ? (s.assignment.policy.individualMarks ? 'Release opens when every run is ready.' : 'Release opens when every run has an agreed mark.') : 'An organisation administrator releases marks once every run has an agreed mark.'}</p>
              )}
            </>
          )}
        </div>
      </section>

      <section className="section-tight grid-2" style={{ alignItems: 'start' }}>
        <div className="panel stack">
          <h2 style={{ fontSize: 18 }}>Rubric and learning outcomes</h2>
          <RubricPanel assignmentId={s.assignment.id} rubric={s.rubric} editable={!s.policyLocked && s.isApprover && !released} />
        </div>
        <div className="panel stack">
          <h2 style={{ fontSize: 18 }}>Outcome attainment</h2>
          {s.rubric ? (
            s.outcomes.length ? (
              <>
                <table className="rb-table small">
                  <caption className="sr-only">Mean agreed attainment per learning outcome</caption>
                  <thead>
                    <tr>
                      <th scope="col">Outcome</th>
                      <th scope="col" className="num">Mean</th>
                      <th scope="col">Level</th>
                      <th scope="col" className="num">In lowest level</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.outcomes.map((o) => (
                      <tr key={o.id}>
                        <th scope="row" title={o.text}>{o.code}</th>
                        <td className="num">{o.mean}</td>
                        <td>{o.level ?? '—'}</td>
                        <td className="num" title={o.lowestLevel}>{o.inLowest} of {o.n}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="tiny muted">From agreed marks only ({s.outcomes[0].n} run{s.outcomes[0].n === 1 ? '' : 's'}). Evidence for module review, not an accreditation claim.</p>
              </>
            ) : (
              <p className="small muted">Appears once runs have agreed marks.</p>
            )
          ) : (
            <p className="small muted">Add a rubric with learning outcomes to report attainment per outcome.</p>
          )}
        </div>
      </section>

      <section className="section-tight stack-lg">
        <h2>Runs</h2>
        {s.rows.length ? (
          <ul className="list-ruled">
            {s.rows.map((r) => (
              <li key={r.sessionId} className="grid-2" style={{ alignItems: 'start', gap: 24 }}>
                <div className="stack" style={{ gap: 4 }}>
                  <h3 style={{ fontSize: 17 }}>{r.participant}</h3>
                  <p className="small">
                    <span className="muted">Status:</span> {r.finished ? STAGE[r.stage] : `In progress (${r.progress})`}
                  </p>
                  <p className="small">
                    <span className="muted">Suggested by the simulation:</span>{' '}
                    {r.suggested !== null ? `${r.suggested} / 100` : r.finished ? 'pending calculation (refresh or open the debrief)' : '—'}
                    {r.finished ? (
                      <>
                        {' · '}
                        <Link href={`/runs/${r.sessionId}/debrief`}>Open the debrief and evidence</Link>
                      </>
                    ) : null}
                  </p>
                  {s.assignment.policy.exam ? <ExamEvidence exams={(r as MarkingRow).exams ?? []} finished={r.finished} /> : null}
                  {r.team ? (
                    <TeamEvidence
                      members={r.members as MemberRow[]}
                      individual={Boolean(s.assignment.policy.individualMarks) && r.finished}
                      assignmentId={s.assignment.id}
                      sessionId={r.sessionId}
                      teamMark={r.agreed?.mark ?? null}
                      released={released}
                    />
                  ) : null}
                </div>
                <MarkRowForm key={r.sessionId} assignmentId={s.assignment.id} row={r as MarkingRow} released={released} secondMarking={s.assignment.policy.secondMarking} threshold={s.assignment.policy.threshold} rubric={s.rubric} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">No runs yet.</p>
        )}
      </section>
    </div>
  );
}

function ExamEvidence({ exams, finished }: { exams: NonNullable<MarkingRow['exams']>; finished: boolean }) {
  if (!finished) return null;
  if (!exams.length) return <p className="small"><span className="muted">Board examination:</span> not opened yet.</p>;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <p className="small muted" style={{ margin: 0 }}>Board examination (objective score is a suggestion, not a mark)</p>
      <ul className="list-plain stack" style={{ gap: 6, margin: 0 }}>
        {exams.map((e) => (
          <li key={e.participant}>
            <details>
              <summary className="small">
                {e.participant}: {e.submittedAt ? `submitted ${dateTime(e.submittedAt)} · objective ${e.objectiveScore ?? '—'}%` : 'started, not submitted'}
              </summary>
              {e.submittedAt ? (
                <div className="stack" style={{ gap: 8, paddingTop: 8 }}>
                  {e.written.map((w) => (
                    <div key={w.id}>
                      <p className="tiny muted" style={{ margin: 0 }}>{w.prompt}</p>
                      <p className="small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{w.answer || '(no answer)'}</p>
                    </div>
                  ))}
                </div>
              ) : null}
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TeamEvidence({ members, individual, assignmentId, sessionId, teamMark, released }: { members: MemberRow[]; individual: boolean; assignmentId: string; sessionId: string; teamMark: number | null; released: boolean }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <p className="small muted" style={{ margin: 0 }}>Contribution evidence (an activity record, not a measure of quality)</p>
      <ul className="list-plain stack" style={{ gap: 6, margin: 0 }}>
        {members.map((m) => (
          <li key={m.userId ?? m.name}>
            <details>
              <summary className="small">
                {m.name}
                {m.role ? ` (${m.role})` : ''}: {m.quarters.filter((q) => q.sections.length).length} quarter{m.quarters.filter((q) => q.sections.length).length === 1 ? '' : 's'} with changes · {m.quarters.filter((q) => q.committed).length} committed · reflection {m.reflection ? 'submitted' : 'not submitted'}
                {individual ? ` · individual ${m.individual ? m.individual.mark : '—'}` : ''}
              </summary>
              <div className="stack" style={{ gap: 10, paddingTop: 8 }}>
                <ContributionTable quarters={m.quarters} caption={`Recorded changes by ${m.name}, by quarter`} />
                {m.reflection ? (
                  <div className="stack" style={{ gap: 4 }}>
                    <p className="tiny muted" style={{ margin: 0 }}>Contribution, in their words</p>
                    <p className="small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{m.reflection.contribution}</p>
                    {m.reflection.learning ? (
                      <>
                        <p className="tiny muted" style={{ margin: 0 }}>Learning</p>
                        <p className="small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{m.reflection.learning}</p>
                      </>
                    ) : null}
                  </div>
                ) : null}
                {individual ? <IndividualMarkForm assignmentId={assignmentId} sessionId={sessionId} member={m} teamMark={teamMark} released={released} /> : null}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
