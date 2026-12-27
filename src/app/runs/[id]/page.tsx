import type { Metadata } from 'next';
import Link from 'next/link';
import { getRun } from '@/server/runs';
import { load, pageActor } from '@/server/pages';
import { RunClient } from '@/workspace/RunClient';
import { InstructorLens } from '@/debrief/InstructorLens';
import type { WorkspaceData } from '@/workspace/types';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Simulation workspace' };

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const next = `/runs/${id}`;
  const actor = await pageActor(next);
  const data = await load(next, () => getRun(actor, id));
  const lens = 'instructor' in data ? (data as { instructor: unknown }).instructor : null;
  return (
    <>
      {data.access === 'facilitator' ? (
        <div className="wrap-wide" style={{ paddingTop: 16 }}>
          <InstructorLens lab={data.run.lab} lens={lens} runTitle={data.run.title} />
          <p className="small" style={{ marginTop: 8 }}>
            <Link href="/teach">Back to the command centre</Link>
          </p>
        </div>
      ) : null}
      <RunClient data={JSON.parse(JSON.stringify(data)) as WorkspaceData} />
    </>
  );
}
