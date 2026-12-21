import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { findScenario } from '@/engine/registry';
import { DemoDebrief } from '@/demo/DemoDebrief';

export const metadata: Metadata = { title: 'Demonstration debrief' };

export default async function DemoDebriefPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!findScenario(id)) notFound();
  return <DemoDebrief scenarioKey={id} />;
}
