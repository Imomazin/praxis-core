import type { ScenarioMeta } from '@/engine/scenario';
import type { CoreParticipantView, PiParticipantView, CorePublicConfig, PiPublicConfig } from '@/engine/views';
import type { CoreDecisions } from '@/engine/core/types';
import type { PiDecisions } from '@/engine/pi/types';
import type { PreviewResult } from '@/engine/core/analysis';
import type { CapstoneParticipantView, CapstonePublicConfig } from '@/engine/capstone/views';
import type { CapstoneDecisions } from '@/engine/capstone/types';
import type { ScheduleRiskResult } from '@/engine/pi/cpm';

export interface RegisterDraft {
  category: string;
  action: Record<string, unknown>;
  rationale?: string;
  assumptions?: string[];
  expectedConsequences?: string;
  rejectedAlternatives?: string[];
  confidence?: number;
  predictions?: { metric: string; direction: 'up' | 'down' | 'flat' }[];
}

export interface RunSummary {
  id: string;
  lab: 'core' | 'pi' | 'capstone';
  title: string;
  difficulty: string;
  status: string;
  currentPeriod: number;
  totalPeriods: number;
  /** Withheld (null) from capstone participants while the run is active. */
  seed: number | null;
  engineVersion: string;
  isPractice: boolean;
  assignmentId: string | null;
  teamId: string | null;
  rowVersion: number;
}

interface Base {
  run: RunSummary;
  access: 'owner' | 'team' | 'facilitator' | 'demo';
  meta: ScenarioMeta;
  draftRegister: RegisterDraft[];
  draftUpdatedAt?: string | null;
  instructorEvents: { id: string; title: string; description: string; tone?: string }[];
  finished: boolean;
}
export interface CoreWorkspaceData extends Base {
  config: CorePublicConfig;
  view: CoreParticipantView;
  draft: CoreDecisions;
}
export interface PiWorkspaceData extends Base {
  config: PiPublicConfig;
  view: PiParticipantView;
  draft: PiDecisions;
}
export interface CapstoneWorkspaceData extends Base {
  config: CapstonePublicConfig;
  view: CapstoneParticipantView;
  draft: CapstoneDecisions;
}
export type WorkspaceData = CoreWorkspaceData | PiWorkspaceData | CapstoneWorkspaceData;

export type PreviewResponse = { lab: 'core'; preview: PreviewResult } | { lab: 'pi'; scheduleRisk: ScheduleRiskResult };

export interface Adapter {
  mode: 'server' | 'demo';
  saveDraft(decisions: unknown, register: RegisterDraft[], rowVersion: number): Promise<{ rowVersion: number }>;
  submit(period: number, decisions: unknown, register: RegisterDraft[]): Promise<WorkspaceData>;
  preview(decisions: unknown): Promise<PreviewResponse>;
  debriefHref: string;
}
