/** Recording team members' draft and commit activity (G-10). No imports from runs.ts, to avoid a cycle. */
import 'server-only';
import type pg from 'pg';
import { changedSections, rolesApply } from '@/engine/roles';

const LABELS: Record<string, string> = {
  board: 'Board',
  intelligence: 'Intelligence',
  commercial: 'Commercial',
  innovation: 'Innovation',
  operations: 'Operations',
  supply: 'Supply',
  people: 'People',
  finance: 'Finance',
  register: 'Decision record',
};
export const sectionLabel = (s: string) => LABELS[s.replace(/^core\./, '')] ?? s.replace(/^core\./, '').replace(/[-_]/g, ' ').replace(/^./, (x) => x.toUpperCase());

/** Sections that differ between two drafts: role sections where they exist, otherwise top-level keys. */
export function draftSections(lab: string, before: unknown, after: unknown, registerBefore: unknown, registerAfter: unknown): string[] {
  let out: string[];
  if (rolesApply(lab)) out = changedSections(lab, before, after);
  else {
    const a = (before ?? {}) as Record<string, unknown>;
    const b = (after ?? {}) as Record<string, unknown>;
    out = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();
  }
  if (JSON.stringify(registerBefore ?? []) !== JSON.stringify(registerAfter ?? [])) out.push('register');
  return out;
}

/** Record a member's draft save or commit in a team run (no-op for individual runs or empty draft saves). */
export async function recordContribution(
  c: pg.PoolClient,
  run: { id: string; organisation_id: string; team_id: string | null },
  userId: string,
  period: number,
  action: 'draft' | 'commit',
  sections: string[],
) {
  if (!run.team_id) return;
  if (action === 'draft' && !sections.length) return;
  await c.query(
    `insert into sim_contributions (organisation_id, session_id, user_id, period, action, sections)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (session_id, user_id, period, action) do update
       set sections = (select array(select distinct unnest(sim_contributions.sections || excluded.sections) order by 1)),
           saves = sim_contributions.saves + 1, last_at = now()`,
    [run.organisation_id, run.id, userId, period, action, sections],
  );
}

