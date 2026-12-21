import type { Metadata } from 'next';
import Link from 'next/link';
import { debrief } from '@/server/runs';
import { HttpError } from '@/server/errors';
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
  if (data.lab === 'operations') return <OperationsDebriefView data={JSON.parse(JSON.stringify(data)) as OperationsDebriefData} />;
  if (data.lab === 'capstone') return <CapstoneDebriefView data={JSON.parse(JSON.stringify(data)) as CapstoneDebriefData} />;
  return <ServerDebrief data={JSON.parse(JSON.stringify(data)) as DebriefData} />;
}
