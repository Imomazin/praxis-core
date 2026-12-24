'use client';
import { api, newIdempotencyKey } from './api';
import type { Adapter, PreviewResponse, RegisterDraft, WorkspaceData } from './types';
import { findDemoScenario, demoInit, demoStep, demoView, demoPublicConfig, demoDefaults, type DemoState as AnyState } from '@/engine/demo-registry';
import { previewDecisions } from '@/engine/core/analysis';
import { piScheduleRisk } from '@/engine/pi/analysis';
import type { CoreConfig, CoreDecisions, CoreState } from '@/engine/core/types';
import type { PiConfig, PiState } from '@/engine/pi/types';
import { DIFFICULTY_PROFILES, type Difficulty } from '@/engine/kernel/types';

export function serverAdapter(runId: string): Adapter {
  // Keys survive retries of the same attempt (e.g. a dropped connection).
  const pending = new Map<number, string>();
  return {
    mode: 'server',
    debriefHref: `/runs/${runId}/debrief`,
    async saveDraft(decisions, register, rowVersion) {
      return api(`/api/runs/${runId}/draft`, { method: 'PUT', json: { decisions, register, expectedRowVersion: rowVersion } });
    },
    async submit(period, decisions, register) {
      const key = pending.get(period) ?? newIdempotencyKey(runId, period);
      pending.set(period, key);
      const out = await api<WorkspaceData>(`/api/runs/${runId}/periods`, { method: 'POST', json: { period, decisions, register }, headers: { 'idempotency-key': key } });
      pending.delete(period);
      return out;
    },
    async preview(decisions) {
      return api<PreviewResponse>(`/api/runs/${runId}/preview`, { method: 'POST', json: { decisions } });
    },
    async reload() {
      return api<WorkspaceData>(`/api/runs/${runId}`);
    },
  };
}

// ---------------------------------------------------------------------------
// Demonstration mode: the engine runs in the browser; nothing is stored.
// ---------------------------------------------------------------------------

export interface DemoSession {
  scenarioKey: string;
  difficulty: Difficulty;
  seed: number;
  state: AnyState;
  register: (RegisterDraft & { period: number })[];
}

export function createDemo(scenarioKey: string, difficulty: Difficulty, seed: number): DemoSession {
  const entry = findDemoScenario(scenarioKey);
  if (!entry) throw new Error('Unknown scenario');
  return { scenarioKey, difficulty, seed, state: demoInit(entry, { scenarioId: entry.meta.id, scenarioVersion: entry.meta.version, seed, difficulty }), register: [] };
}

export function demoData(demo: DemoSession, draft?: unknown, draftRegister: RegisterDraft[] = []): WorkspaceData {
  const entry = findDemoScenario(demo.scenarioKey)!;
  const s = demo.state;
  return {
    run: {
      id: `demo-${demo.scenarioKey}`,
      lab: entry.lab,
      title: entry.meta.title,
      difficulty: demo.difficulty,
      status: s.status,
      currentPeriod: s.period,
      totalPeriods: s.totalPeriods,
      seed: demo.seed,
      engineVersion: s.engineVersion,
      isPractice: true,
      assignmentId: null,
      teamId: null,
      rowVersion: s.period,
    },
    access: 'demo',
    meta: entry.meta,
    config: demoPublicConfig(entry),
    view: demoView(entry, s),
    draft: draft ?? demoDefaults(entry, s),
    draftRegister,
    instructorEvents: [],
    finished: s.status !== 'active',
  } as unknown as WorkspaceData;
}

export function demoAdapter(demo: DemoSession, onChange: (d: DemoSession) => void): Adapter {
  const entry = findDemoScenario(demo.scenarioKey)!;
  return {
    mode: 'demo',
    debriefHref: `/demo/${demo.scenarioKey}/debrief`,
    async saveDraft(_d, _r, rowVersion) {
      return { rowVersion };
    },
    async submit(period, decisions, register) {
      if (period !== demo.state.period + 1) throw new Error('Out-of-order submission.');
      // Yield to the browser so the busy state paints before the engine runs.
      await new Promise((r) => setTimeout(r, 0));
      // The engine validates decisions itself, exactly as for persisted runs.
      const next = demoStep(entry, demo.state, decisions);
      demo.state = next;
      demo.register.push(...register.map((r) => ({ ...r, period })));
      onChange(demo);
      return demoData(demo);
    },
    async preview(decisions) {
      await new Promise((r) => setTimeout(r, 0));
      if (entry.lab === 'core' && !DIFFICULTY_PROFILES[demo.difficulty].previewAllowed) throw new Error('Decision previews are not available at this difficulty.');
      if (entry.lab === 'core') return { lab: 'core', preview: previewDecisions(entry.config as CoreConfig, demo.state as CoreState, decisions as CoreDecisions, 120) };
      return { lab: 'pi', scheduleRisk: piScheduleRisk(entry.config as PiConfig, demo.state as PiState, 400) };
    },
  };
}
