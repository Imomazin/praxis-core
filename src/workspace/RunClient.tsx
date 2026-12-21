'use client';
import { useMemo } from 'react';
import { serverAdapter } from './adapters';
import { CoreWorkspace } from './CoreWorkspace';
import { PiWorkspace } from './PiWorkspace';
import type { CoreWorkspaceData, PiWorkspaceData, WorkspaceData } from './types';

export function RunClient({ data }: { data: WorkspaceData }) {
  const adapter = useMemo(() => serverAdapter(data.run.id), [data.run.id]);
  return data.run.lab === 'core' ? <CoreWorkspace initial={data as CoreWorkspaceData} adapter={adapter} /> : <PiWorkspace initial={data as PiWorkspaceData} adapter={adapter} />;
}
