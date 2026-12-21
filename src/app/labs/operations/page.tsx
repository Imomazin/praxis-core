import type { Metadata } from 'next';
import { LabHero } from '@/components/LabHero';
import { OperationsLab } from '@/operations/OperationsLab';

export const metadata: Metadata = { title: 'PRAXIS OPERATIONS · supply network laboratory' };

export default async function OperationsPage({ searchParams }: { searchParams: Promise<{ scenario?: string }> }) {
  const { scenario } = await searchParams;
  return <>
    <LabHero lab="operations" video="/media/scenarios/ambient-05.mp4" poster="/media/posters/ambient-05.jpg" kicker="PRAXIS OPERATIONS"
      title="Design for disruption, not just efficiency."
      lede="Run a supply network through uncertain demand, delayed material deliveries and capacity constraints. Test the service, cost and emissions consequences of your operating choices.">
      <a href="#operations-workspace" className="btn btn-lab btn-lg">Enter the operating environment</a>
    </LabHero>
    <OperationsLab initialScenarioId={scenario} />
  </>;
}
