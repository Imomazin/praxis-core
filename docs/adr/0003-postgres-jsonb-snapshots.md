# ADR 0003: Postgres with immutable jsonb snapshots

Status: accepted

## Decision

Use PostgreSQL (Neon in hosted environments; a local cluster for development and tests):

- Run state is stored as jsonb, together with an append-only snapshot per period with its SHA-256 hash.
- Decisions carry idempotency keys.
- Writes use optimistic concurrency.

The Supabase project named in the mandate was not used, because its availability and configuration could not be verified from this environment.

## Consequences

- No ORM. Each SQL statement is visible and scoped by organisation.
- Migrations are plain SQL, applied in order and recorded in `praxis_migrations`.
- Neon production (`main`) has not been migrated. Only a preview branch was migrated, and production needs approval.
