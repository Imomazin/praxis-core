'use client';
import { DebriefView, type DebriefData } from './DebriefView';
import { api } from '@/workspace/api';

export function ServerDebrief({ data }: { data: DebriefData }) {
  const run = async (fromPeriod: number, decisions: unknown) => {
    const out = await api<{ id: string; result: unknown }>(`/api/runs/${data.run.id}/counterfactuals`, { method: 'POST', json: { fromPeriod, decisions } });
    return out.result;
  };
  return <DebriefView data={data} runCounterfactual={run} backHref={`/runs/${data.run.id}`} />;
}
