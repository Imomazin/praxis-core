import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { findScenario, demoAllowed } from '@/engine/registry';
import { currentActor } from '@/server/actor';
import { DemoClient } from '@/demo/DemoClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const e = findScenario((await params).id);
  return { title: e ? `${e.meta.title} · demonstration` : 'Demonstration' };
}

export default async function DemoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const entry = findScenario(id);
  if (!entry || !demoAllowed(entry) || (entry.lab !== 'core' && entry.lab !== 'pi')) notFound();
  const actor = await currentActor();
  return <DemoClient scenarioKey={id} title={entry.meta.title} lab={entry.lab} defaultDifficulty={entry.meta.defaultDifficulty} signedIn={Boolean(actor)} />;
}
