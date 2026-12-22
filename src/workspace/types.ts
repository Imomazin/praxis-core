import type { Rights } from '@/engine/roles';
import type { ScenarioMeta } from '@/engine/scenario';
import type { CoreParticipantView, PiParticipantView, CorePublicConfig, PiPublicConfig } from '@/engine/views';
import type { CoreDecisions } from '@/engine/core/types';
import type { PiDecisions } from '@/engine/pi/types';
import type { PreviewResult } from '@/engine/core/analysis';
import type { CapstoneParticipantView, CapstonePublicConfig } from '@/engine/capstone/views';
import type { CapstoneDecisions } from '@/engine/capstone/types';
import type { CapstonePreview } from '@/engine/capstone/analysis';
import type { ScheduleRiskResult } from '@/engine/pi/cpm';
import type { OperationsLabConfig, OperationsLabState, previewOperationsLab } from '@/engine/operations/lab';
import type { OperationsDecision } from '@/engine/operations/model';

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
  lab: 'core' | 'pi' | 'capstone' | 'operations';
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
  /** Shared capstone market: who is in it and who has committed. Never another team's decisions. */
  market?: MarketStatus | null;
  /** Team decision rights (team runs of CORE and CAPSTONE). Enforced by the server. */
  rights?: (Rights & { team: { role: string; name: string }[] }) | null;
}
export interface MarketStatus {
  status: 'forming' | 'running' | 'completed';
  period: number;
  deciding: number;
  teams: { label: string; you: boolean; finished: boolean; committed: boolean }[];
  committed: number;
  playing: number;
  waiting: boolean;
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
export interface OperationsWorkspaceData extends Base {
  config: OperationsLabConfig;
  view: OperationsLabState & { view: 'participant'; effectiveLeadTimes: { primary: number; secondary: number; express: number } };
  draft: OperationsDecision;
}
export type OperationsPreview = ReturnType<typeof previewOperationsLab>;
export type WorkspaceData = CoreWorkspaceData | PiWorkspaceData | CapstoneWorkspaceData | OperationsWorkspaceData;

export type PreviewResponse = { lab: 'core'; preview: PreviewResult } | { lab: 'pi'; scheduleRisk: ScheduleRiskResult } | { lab: 'operations'; preview: OperationsPreview } | { lab: 'capstone'; preview: CapstonePreview };

export interface Adapter {
  mode: 'server' | 'demo';
  /** With team roles, the server returns the merged team draft. */
  saveDraft(decisions: unknown, register: RegisterDraft[], rowVersion: number): Promise<{ rowVersion: number; draft?: unknown; draftRegister?: RegisterDraft[] }>;
  submit(period: number, decisions: unknown, register: RegisterDraft[]): Promise<WorkspaceData>;
  preview(decisions: unknown): Promise<PreviewResponse>;
  /** Re-read the run (server mode): used while a shared-market round waits for other teams. */
  reload?(): Promise<WorkspaceData>;
  debriefHref: string;
}
