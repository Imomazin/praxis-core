/**
 * Executive roles and decision rights for team runs (CORE and CAPSTONE).
 *
 * Each decision section has exactly one owning role. Rights apply only when a
 * team has a chief executive; otherwise every member may edit everything, as
 * before. Sections of roles nobody holds fall to the chief executive, so a
 * small team can still play. Only the chief executive commits the quarter.
 *
 * Pure and dependency-free: used by the server (enforcement) and the browser
 * (which sections to show as read-only). The browser view is a convenience;
 * the server is the authority.
 */

export type ExecRole = 'chief-executive' | 'finance' | 'operations' | 'commercial' | 'people';
export type RoleLab = 'core' | 'capstone';

export const EXEC_ROLES: { id: ExecRole; label: string; duty: string }[] = [
  { id: 'chief-executive', label: 'Chief executive', duty: 'Competitive posture, initiatives, programme decisions and investigations; commits each quarter' },
  { id: 'finance', label: 'Finance director', duty: 'Debt, equity, dividends and payment terms' },
  { id: 'operations', label: 'Operations director', duty: 'Production, maintenance, process, overtime and supply' },
  { id: 'commercial', label: 'Commercial director', duty: 'Prices, marketing, credit terms, channels and innovation' },
  { id: 'people', label: 'People director', duty: 'Hiring, pay and training' },
];

const CORE_OWNERS: Record<string, ExecRole> = {
  commercial: 'commercial',
  innovation: 'commercial',
  operations: 'operations',
  supply: 'operations',
  people: 'people',
  finance: 'finance',
};

/** Section path (dot-separated) → owning role. */
export function sectionOwners(lab: RoleLab): Record<string, ExecRole> {
  if (lab === 'core') return { ...CORE_OWNERS };
  const out: Record<string, ExecRole> = { board: 'chief-executive', intelligence: 'chief-executive' };
  for (const [k, v] of Object.entries(CORE_OWNERS)) out[`core.${k}`] = v;
  return out;
}

export const rolesApply = (lab: string): lab is RoleLab => lab === 'core' || lab === 'capstone';

/** Accepts the role id or its label, in any case (team roles were free text before). */
export function parseRole(v: string | null | undefined): ExecRole | null {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  return EXEC_ROLES.find((r) => r.id === s || r.label.toLowerCase() === s)?.id ?? null;
}

export interface Rights {
  /** False: no chief executive in the team, so everyone edits everything. */
  enforced: boolean;
  role: ExecRole | null;
  /** Section paths this member may change. */
  sections: string[];
  canCommit: boolean;
}

/** What one member may do, given the roles held in the team. */
export function rightsFor(lab: RoleLab, role: ExecRole | null, held: (ExecRole | null)[]): Rights {
  const owners = sectionOwners(lab);
  const all = Object.keys(owners);
  if (!held.includes('chief-executive')) return { enforced: false, role, sections: all, canCommit: true };
  const filled = new Set(held.filter(Boolean));
  const sections = role ? all.filter((s) => owners[s] === role || (role === 'chief-executive' && !filled.has(owners[s]))) : [];
  return { enforced: true, role, sections, canCommit: role === 'chief-executive' };
}

const get = (o: unknown, path: string) => path.split('.').reduce<unknown>((a, k) => (a && typeof a === 'object' ? (a as Record<string, unknown>)[k] : undefined), o);
function set(o: Record<string, unknown>, path: string, v: unknown) {
  const ks = path.split('.');
  let cur = o;
  for (const k of ks.slice(0, -1)) {
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[ks.at(-1)!] = v;
}

/** `base` with the given sections taken from `input`. Everything else stays as in `base`. */
export function mergeSections<T>(base: T, input: unknown, sections: string[]): T {
  const out = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
  for (const s of sections) {
    const v = get(input, s);
    if (v !== undefined) set(out, s, JSON.parse(JSON.stringify(v)));
  }
  return out as T;
}

/** Sections whose value differs between two decision sets. */
export function changedSections(lab: RoleLab, a: unknown, b: unknown): string[] {
  return Object.keys(sectionOwners(lab)).filter((s) => JSON.stringify(get(a, s)) !== JSON.stringify(get(b, s)));
}
