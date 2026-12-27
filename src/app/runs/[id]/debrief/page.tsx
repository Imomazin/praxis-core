import type { Metadata } from 'next';
import Link from 'next/link';
import { debrief } from '@/server/runs';
import { examAvailable } from '@/server/exams';
import { HttpError } from '@/server/errors';
import { dateTime } from '@/lib/format';
import { load, pageActor } from '@/server/pages';
import { ServerDebrief } from '@/debrief/ServerDebrief';
import type { DebriefData } from '@/debrief/DebriefView';
import { CapstoneDebriefView, type CapstoneDebriefData } from '@/capstone/CapstoneDebriefView';
import { OperationsDebriefView, type OperationsDebriefData } from '@/debrief/OperationsDebriefView';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Debrief' };

export default async function DebriefPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const next = `/runs/${id}/debrief`;
  const actor = await pageActor(next);
  const data = await load(next, async () => {
    try {
      return await debrief(actor, id);
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) return null;
      throw e;
    }
  });
  if (!data) {
    return (
      <div className="wrap" style={{ paddingTop: 64, paddingBottom: 64 }}>
        <div className="panel stack">
          <h1 style={{ fontSize: 28 }}>The debrief opens when the run ends</h1>
          <p className="measure">The debrief reveals hidden conditions and alternative branches, so it stays closed while decisions can still be made.</p>
          <p>
            <Link className="btn btn-primary" href={`/runs/${id}`}>
              Return to the run
            </Link>
          </p>
        </div>
      </div>
    );
  }
  const body =
    data.lab === 'operations' ? (
      <OperationsDebriefView data={JSON.parse(JSON.stringify(data)) as OperationsDebriefData} />
    ) : data.lab === 'capstone' ? (
      <CapstoneDebriefView data={JSON.parse(JSON.stringify(data)) as CapstoneDebriefData} />
    ) : (
      <ServerDebrief data={JSON.parse(JSON.stringify(data)) as DebriefData} />
    );
  const participant = data.access === 'owner' || data.access === 'team';
  const exam = participant && (data.lab === 'core' || data.lab === 'capstone') ? await examAvailable(data.run.assignmentId ?? null) : false;
  return (
    <>
      {data.officialMark ? <OfficialMark mark={data.officialMark} /> : null}
      {data.access === 'team' ? (
        <div className="wrap" style={{ paddingTop: 24 }}>
          <section className="panel row-between" aria-labelledby="refl-link-h">
            <div className="stack" style={{ gap: 4 }}>
              <h2 id="refl-link-h" style={{ fontSize: 18, margin: 0 }}>Your contribution</h2>
              <p className="small" style={{ margin: 0 }}>See what Praxis recorded about your part in the team&rsquo;s decisions, and write your individual reflection for your markers.</p>
            </div>
            <Link className="btn" href={`/runs/${id}/reflection`}>Open your contribution</Link>
          </section>
        </div>
      ) : null}
      {exam ? (
        <div className="wrap" style={{ paddingTop: 24 }}>
          <section className="panel row-between" aria-labelledby="exam-link-h">
            <div className="stack" style={{ gap: 4 }}>
              <h2 id="exam-link-h" style={{ fontSize: 18, margin: 0 }}>Board examination</h2>
              <p className="small" style={{ margin: 0 }}>Your course includes an individual examination on these results. Your answers go to your markers.</p>
            </div>
            <Link className="btn btn-primary" href={`/runs/${id}/exam`}>Open the examination</Link>
          </section>
        </div>
      ) : null}
      {body}
    </>
  );
}

type Breakdown = {
  title: string;
  criteria: { id: string; title: string; description: string; weight: number; score: number; level: string | null; outcomes: string[] }[];
  outcomes: { code: string; text: string; score: number; level: string | null }[];
};
function OfficialMark({ mark }: { mark: { mark: number; feedback: string | null; releasedAt: string; breakdown?: Breakdown | null; team?: { mark: number; feedback: string | null } | null } }) {
  return (
    <div className="wrap" style={{ paddingTop: 24 }}>
      <section className="panel stack" aria-labelledby="official-mark-h">
        <div className="row-between">
          <h2 id="official-mark-h" style={{ fontSize: 20 }}>
            Your mark
          </h2>
          <span className="tiny muted">Released {dateTime(mark.releasedAt)}</span>
        </div>
        <p style={{ fontSize: 32, fontWeight: 700, margin: 0 }}>
          {mark.mark} <span className="small muted">/ 100</span>
        </p>
        {mark.team ? (
          <p className="small" style={{ margin: 0 }}>
            <span className="muted">Your individual mark. Your team&rsquo;s agreed mark:</span> {mark.team.mark} / 100
          </p>
        ) : null}
        {mark.feedback ? <p className="measure" style={{ whiteSpace: 'pre-wrap' }}>{mark.feedback}</p> : null}
        {mark.breakdown ? (
          <div className="grid-2" style={{ alignItems: 'start', gap: 24 }}>
            <table className="rb-table small">
              <caption className="small" style={{ textAlign: 'left', fontWeight: 600 }}>{mark.team ? 'Team mark by criterion' : 'By criterion'}</caption>
              <thead>
                <tr>
                  <th scope="col">Criterion</th>
                  <th scope="col" className="num">Weight</th>
                  <th scope="col" className="num">Score</th>
                  <th scope="col">Level</th>
                </tr>
              </thead>
              <tbody>
                {mark.breakdown.criteria.map((c) => (
                  <tr key={c.id}>
                    <th scope="row" title={c.description}>{c.title}</th>
                    <td className="num">{c.weight}%</td>
                    <td className="num">{c.score}</td>
                    <td>{c.level ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="rb-table small">
              <caption className="small" style={{ textAlign: 'left', fontWeight: 600 }}>{mark.team ? 'Team mark by learning outcome' : 'By learning outcome'}</caption>
              <thead>
                <tr>
                  <th scope="col">Outcome</th>
                  <th scope="col" className="num">Score</th>
                  <th scope="col">Level</th>
                </tr>
              </thead>
              <tbody>
                {mark.breakdown.outcomes.map((o) => (
                  <tr key={o.code}>
                    <th scope="row">
                      {o.code} <span className="tiny muted" style={{ fontWeight: 400 }}>{o.text}</span>
                    </th>
                    <td className="num">{o.score}</td>
                    <td>{o.level ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <p className="tiny muted">Agreed by your markers and released by your institution. The suggested scores further down come from the simulation&rsquo;s rules and are not your mark.</p>
      </section>
    </div>
  );
}
