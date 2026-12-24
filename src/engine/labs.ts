/**
 * Laboratory keys and labels. Dependency-free, safe for client components.
 */
export type LabKey = 'core' | 'pi' | 'capstone' | 'operations';
export const LAB_KEYS: readonly LabKey[] = ['capstone', 'core', 'pi', 'operations'];
export const LAB_LABEL: Record<LabKey, string> = { core: 'CORE', pi: 'PI', capstone: 'CAPSTONE', operations: 'OPERATIONS' };
export const LAB_NAME: Record<LabKey, string> = { core: 'PRAXIS CORE', pi: 'PRAXIS PI', capstone: 'PRAXIS CAPSTONE', operations: 'PRAXIS OPERATIONS' };
export const LAB_TAGLINE: Record<LabKey, string> = { core: 'enterprise management', pi: 'project intelligence', capstone: 'integrated enterprise campaign', operations: 'operations and supply chain' };

export function assertNever(x: never, what = 'value'): never {
  throw new Error(`Unhandled ${what}: ${String(x)}`);
}

export function isLabKey(x: unknown): x is LabKey {
  return typeof x === 'string' && (LAB_KEYS as readonly string[]).includes(x);
}
