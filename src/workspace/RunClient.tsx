'use client';
import { useMemo } from 'react';
import { serverAdapter } from './adapters';
import { CoreWorkspace } from './CoreWorkspace';
import { PiWorkspace } from './PiWorkspace';
import { CommandCentre } from '@/capstone/CommandCentre';
import { OperationsWorkspace } from './OperationsWorkspace';
import { assertNever } from '@/engine/labs';
import type { CapstoneWorkspaceData, CoreWorkspaceData, OperationsWorkspaceData, PiWorkspaceData, WorkspaceData } from './types';

export function RunClient({ data }: { data: WorkspaceData }) {
  const adapter = useMemo(() => serverAdapter(data.run.id), [data.run.id]);
  switch (data.run.lab) {
    case 'core':
      return <CoreWorkspace initial={data as CoreWorkspaceData} adapter={adapter} />;
    case 'pi':
      return <PiWorkspace initial={data as PiWorkspaceData} adapter={adapter} />;
    case 'capstone':
      return <CommandCentre initial={data as CapstoneWorkspaceData} adapter={adapter} />;
    case 'operations':
      return <OperationsWorkspace initial={data as OperationsWorkspaceData} adapter={adapter} />;
    default:
      return assertNever(data.run.lab, 'lab');
  }
}
