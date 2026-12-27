import type { Metadata } from 'next';
import Link from 'next/link';
import { pageActor, load } from '@/server/pages';
import { getReflection } from '@/server/portfolio';
import { Reflection } from '@/components/Reflection';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Your contribution' };

export default async function ReflectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const next = `/runs/${id}/reflection`;
  const actor = await pageActor(next);
  const data = await load(next, () => getReflection(actor, id));
  return (
    <div className="wrap" style={{ paddingTop: 40, paddingBottom: 80 }}>
      <p className="small">
        <Link href={data.finished ? `/runs/${id}/debrief` : `/runs/${id}`}>{data.finished ? 'Debrief' : 'Run'}</Link> / Your contribution
      </p>
      <h1>Your contribution</h1>
      <p className="measure ink2">
        Your team shares one company, but you are assessed as a person. This page shows what Praxis recorded about your part in the team&rsquo;s decisions, and asks for your own account of it. Your markers see the same record for every member of your team, with your reflection once you submit it.
      </p>
      <Reflection runId={id} data={data} />
    </div>
  );
}
