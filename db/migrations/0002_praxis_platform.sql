-- PRAXIS platform schema (redevelopment, migration 0002)
--
-- Additive and idempotent. Builds on 0001 (organisations, roles, users,
-- memberships, auth_sessions, simulations, training_sessions, participants,
-- simulation_runs), which is already applied in production and is left
-- untouched. Legacy tables keep working; new laboratory sessions use the
-- tables below.
--
-- Design notes (see docs/adr/0003-persistence-and-replay.md):
--   * Every simulation session stores the scenario version, engine version,
--     seed and difficulty, so it can be replayed exactly.
--   * Each committed period writes an immutable snapshot (decisions, injected
--     events, state hash). Updates to snapshots are rejected by trigger.
--   * Decision submission is idempotent (idempotency key per session) and
--     uses optimistic concurrency (expected period / row version).
--   * Everything that belongs to an institution carries organisation_id and
--     every query in the API is scoped by it.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Institutions (tenants): extend organisations
-- ---------------------------------------------------------------------------
alter table organisations add column if not exists kind text not null default 'institution';
alter table organisations add column if not exists is_personal boolean not null default false;
alter table organisations add column if not exists research_mode boolean not null default false;
alter table organisations add column if not exists data_retention_days integer;
alter table organisations add column if not exists settings jsonb not null default '{}'::jsonb;

insert into roles (key, name, description) values
  ('researcher', 'Researcher', 'Reads de-identified research exports where consent and approval exist')
on conflict (key) do nothing;

alter table users add column if not exists last_login_at timestamptz;

-- ---------------------------------------------------------------------------
-- Cohorts and teams
-- ---------------------------------------------------------------------------
create table if not exists cohorts (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  name            text not null,
  description     text,
  join_code       text unique not null,
  status          text not null default 'open' check (status in ('open', 'closed', 'archived')),
  created_by      uuid references users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_cohorts_org on cohorts(organisation_id);

create table if not exists teams (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  cohort_id       uuid not null references cohorts(id) on delete cascade,
  name            text not null,
  created_at      timestamptz not null default now(),
  unique (cohort_id, name)
);

create table if not exists cohort_members (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  cohort_id       uuid not null references cohorts(id) on delete cascade,
  user_id         uuid not null references users(id) on delete cascade,
  role            text not null check (role in ('facilitator', 'participant', 'observer')),
  team_id         uuid references teams(id) on delete set null,
  team_role       text,
  joined_at       timestamptz not null default now(),
  unique (cohort_id, user_id)
);
create index if not exists idx_cohort_members_user on cohort_members(user_id);

-- ---------------------------------------------------------------------------
-- Scenario versions (versioned configuration; immutable once published)
-- ---------------------------------------------------------------------------
create table if not exists scenario_versions (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid references organisations(id) on delete cascade, -- null = PRAXIS library
  lab             text not null check (lab in ('core', 'pi', 'strategy', 'operations', 'leadership')),
  scenario_key    text not null,
  version         integer not null,
  title           text not null,
  status          text not null default 'published' check (status in ('draft', 'review', 'published', 'retired')),
  config          jsonb not null,
  meta            jsonb not null,
  config_hash     text not null,
  engine_version  text not null,
  created_by      uuid references users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create unique index if not exists idx_scenario_versions_key
  on scenario_versions (coalesce(organisation_id, '00000000-0000-0000-0000-000000000000'::uuid), lab, scenario_key, version);

-- ---------------------------------------------------------------------------
-- Assignments: a scenario version assigned to a cohort with fixed settings
-- ---------------------------------------------------------------------------
create table if not exists assignments (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null references organisations(id) on delete cascade,
  cohort_id           uuid not null references cohorts(id) on delete cascade,
  scenario_version_id uuid not null references scenario_versions(id),
  title               text not null,
  difficulty          text not null check (difficulty in ('foundation', 'intermediate', 'advanced', 'executive')),
  mode                text not null default 'individual' check (mode in ('individual', 'team')),
  -- Common seed: every participant faces the same uncertainty realisation.
  seed                bigint not null,
  opens_at            timestamptz,
  closes_at           timestamptz,
  status              text not null default 'active' check (status in ('active', 'closed')),
  created_by          uuid references users(id) on delete set null,
  created_at          timestamptz not null default now()
);
create index if not exists idx_assignments_cohort on assignments(cohort_id);

-- ---------------------------------------------------------------------------
-- Simulation sessions (one per participant or team per assignment, or a
-- self-directed practice run)
-- ---------------------------------------------------------------------------
create table if not exists sim_sessions (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null references organisations(id) on delete cascade,
  lab                 text not null check (lab in ('core', 'pi', 'strategy', 'operations', 'leadership')),
  scenario_version_id uuid not null references scenario_versions(id),
  assignment_id       uuid references assignments(id) on delete set null,
  cohort_id           uuid references cohorts(id) on delete set null,
  team_id             uuid references teams(id) on delete set null,
  owner_user_id       uuid not null references users(id) on delete cascade,
  title               text not null,
  seed                bigint not null,
  difficulty          text not null check (difficulty in ('foundation', 'intermediate', 'advanced', 'executive')),
  engine_version      text not null,
  status              text not null default 'active' check (status in ('active', 'completed', 'insolvent', 'terminated', 'abandoned')),
  current_period      integer not null default 0,
  total_periods       integer not null,
  -- Current authoritative state (full; never sent to participants unfiltered).
  state               jsonb not null,
  state_hash          text not null,
  -- Shared working draft for the next period (team collaboration).
  draft               jsonb,
  draft_register      jsonb,
  draft_updated_by    uuid references users(id) on delete set null,
  draft_updated_at    timestamptz,
  row_version         integer not null default 0,
  is_practice         boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  completed_at        timestamptz
);
create index if not exists idx_sim_sessions_owner on sim_sessions(owner_user_id);
create index if not exists idx_sim_sessions_org on sim_sessions(organisation_id);
create index if not exists idx_sim_sessions_assignment on sim_sessions(assignment_id);
create unique index if not exists idx_sim_sessions_one_per_assignment
  on sim_sessions(assignment_id, owner_user_id) where assignment_id is not null and team_id is null;
create unique index if not exists idx_sim_sessions_one_per_team
  on sim_sessions(assignment_id, team_id) where assignment_id is not null and team_id is not null;

-- ---------------------------------------------------------------------------
-- Decision register: one committed decision set per session period
-- ---------------------------------------------------------------------------
create table if not exists sim_decisions (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references organisations(id) on delete cascade,
  session_id       uuid not null references sim_sessions(id) on delete cascade,
  period           integer not null,
  submitted_by     uuid references users(id) on delete set null,
  decisions        jsonb not null,
  register         jsonb not null default '[]'::jsonb,
  idempotency_key  text not null,
  request_hash     text not null,
  created_at       timestamptz not null default now(),
  unique (session_id, period),
  unique (session_id, idempotency_key)
);

-- ---------------------------------------------------------------------------
-- Immutable period snapshots
-- ---------------------------------------------------------------------------
create table if not exists sim_snapshots (
  session_id  uuid not null references sim_sessions(id) on delete cascade,
  period      integer not null,
  state_hash  text not null,
  record      jsonb not null,
  created_at  timestamptz not null default now(),
  primary key (session_id, period)
);

create or replace function praxis_reject_snapshot_update() returns trigger as $$
begin
  raise exception 'sim_snapshots rows are immutable';
end;
$$ language plpgsql;

drop trigger if exists trg_sim_snapshots_immutable on sim_snapshots;
create trigger trg_sim_snapshots_immutable
  before update on sim_snapshots
  for each row execute function praxis_reject_snapshot_update();

-- ---------------------------------------------------------------------------
-- Instructor-injected events
-- ---------------------------------------------------------------------------
create table if not exists sim_injections (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  session_id      uuid not null references sim_sessions(id) on delete cascade,
  event_id        text not null,
  injected_by     uuid references users(id) on delete set null,
  queued_for      integer not null,
  note            text,
  created_at      timestamptz not null default now()
);
create index if not exists idx_sim_injections_session on sim_injections(session_id);

-- ---------------------------------------------------------------------------
-- Assessments and counterfactual branches
-- ---------------------------------------------------------------------------
create table if not exists sim_assessments (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  session_id      uuid not null references sim_sessions(id) on delete cascade,
  rubric_id       text not null,
  engine_version  text not null,
  result          jsonb not null,
  instructor_adjustment jsonb,
  created_at      timestamptz not null default now()
);
create index if not exists idx_sim_assessments_session on sim_assessments(session_id);

create table if not exists sim_counterfactuals (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  session_id      uuid not null references sim_sessions(id) on delete cascade,
  from_period     integer not null,
  alternative     jsonb not null,
  result          jsonb not null,
  created_by      uuid references users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists idx_sim_counterfactuals_session on sim_counterfactuals(session_id);

-- ---------------------------------------------------------------------------
-- Research consent (research mode is off unless an institution enables it)
-- ---------------------------------------------------------------------------
create table if not exists research_consents (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  cohort_id       uuid references cohorts(id) on delete cascade,
  user_id         uuid not null references users(id) on delete cascade,
  consent_version text not null,
  consented       boolean not null,
  recorded_at     timestamptz not null default now(),
  withdrawn_at    timestamptz,
  unique (cohort_id, user_id, consent_version)
);

-- ---------------------------------------------------------------------------
-- Audit log (append-only) and login throttling
-- ---------------------------------------------------------------------------
create table if not exists audit_log (
  id              bigserial primary key,
  organisation_id uuid references organisations(id) on delete set null,
  actor_user_id   uuid references users(id) on delete set null,
  action          text not null,
  entity_type     text,
  entity_id       text,
  detail          jsonb not null default '{}'::jsonb,
  ip              text,
  created_at      timestamptz not null default now()
);
create index if not exists idx_audit_log_org_time on audit_log(organisation_id, created_at desc);

create or replace function praxis_reject_audit_change() returns trigger as $$
begin
  raise exception 'audit_log is append-only';
end;
$$ language plpgsql;

drop trigger if exists trg_audit_log_append_only on audit_log;
create trigger trg_audit_log_append_only
  before update on audit_log
  for each row execute function praxis_reject_audit_change();

create table if not exists auth_attempts (
  id         bigserial primary key,
  key_hash   text not null,
  succeeded  boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_auth_attempts_key_time on auth_attempts(key_hash, created_at desc);
