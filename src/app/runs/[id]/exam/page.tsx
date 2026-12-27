import type { Metadata } from 'next';
import Link from 'next/link';
import { pageActor, load } from '@/server/pages';
import { getExam } from '@/server/exams';
import { HttpError } from '@/server/errors';
import { BoardExam } from '@/components/BoardExam';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Board examination' };

export default async function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const next = `/runs/${id}/exam`;
  const actor = await pageActor(next);
  const result = await load(next, async () => {
    try {
      return { exam: await getExam(actor, id), closed: null as string | null };
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) return { exam: null, closed: e.message };
      throw e;
    }
  });
  return (
    <div className="wrap" style={{ paddingTop: 40, paddingBottom: 80 }}>
      <p className="small">
        <Link href={`/runs/${id}/debrief`}>Debrief</Link> / Board examination
      </p>
      <h1>Board examination</h1>
      {result.exam ? (
        <BoardExam runId={id} exam={result.exam} />
      ) : (
        <div className="panel stack">
          <p>{result.closed}</p>
          <p>
            <Link className="btn" href={`/runs/${id}`}>Return to the run</Link>
          </p>
        </div>
      )}
    </div>
  );
}
