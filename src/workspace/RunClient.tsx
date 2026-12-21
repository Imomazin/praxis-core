'use client';
import { useMemo } from 'react';
import { serverAdapter } from './adapters';
import { CoreWorkspace } from './CoreWorkspace';
import { PiWorkspace } from './PiWorkspace';
import { CommandCentre } from '@/capstone/CommandCentre';
import type { CapstoneWorkspaceData, CoreWorkspaceData, PiWorkspaceData, WorkspaceData } from './types';

export function RunClient({ data }: { data: WorkspaceData }) {
  const adapter = useMemo(() => serverAdapter(data.run.id), [data.run.id]);
  switch (data.run.lab) {
    case 'core':
      return <CoreWorkspace initial={data as CoreWorkspaceData} adapter={adapter} />;
    case 'pi':
      return <PiWorkspace initial={data as PiWorkspaceData} adapter={adapter} />;
    case 'capstone':
      return <CommandCentre initial={data as CapstoneWorkspaceData} adapter={adapter} />;
  }
}
