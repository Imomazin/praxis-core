import 'server-only';
import type pg from 'pg';
import { q } from './db';

export interface AuditEntry {
  organisationId?: string | null;
  actorUserId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  detail?: Record<string, unknown>;
  ip?: string;
}

/** Append to the audit log. Never include passwords, tokens or free-text personal data in detail. */
export async function audit(e: AuditEntry, db?: pg.PoolClient) {
  await q(
    `insert into audit_log (organisation_id, actor_user_id, action, entity_type, entity_id, detail, ip) values ($1, $2, $3, $4, $5, $6, $7)`,
    [e.organisationId ?? null, e.actorUserId ?? null, e.action, e.entityType ?? null, e.entityId ?? null, JSON.stringify(e.detail ?? {}), e.ip ?? null],
    db,
  );
}
