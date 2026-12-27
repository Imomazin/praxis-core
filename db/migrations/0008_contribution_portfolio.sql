-- 0008: contribution and evidence portfolio for team runs (gap G-10).
--
-- Additive: two new tables and two new nullable/defaulted columns. The mark
-- immutability function is replaced (create or replace) to also permit the
-- on-delete-set-null of the new member_id column; it rejects every other change
-- exactly as before. Nothing is dropped, renamed or rewritten.
--
-- Rollback (only before any individual mark, contribution or reflection exists):
--   drop table if exists sim_reflections; drop table if exists sim_contributions;
--   drop function if exists praxis_freeze_reflection();
--   alter table assessment_marks drop column if exists individual, drop column if exists member_id;
--   then re-run the praxis_reject_mark_change definition from 0005.

-- What each team member did, per quarter: one summary row per member, quarter
-- and action (autosave would otherwise write a row every few seconds). Written
-- only by the server; an activity record, not a measure of quality.
create table if not exists sim_contributions (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  session_id      uuid not null references sim_sessions(id) on delete cascade,
  user_id         uuid references users(id) on delete set null,
  period          integer not null check (period >= 1),
  action          text not null check (action in ('draft', 'commit')),
  sections        text[] not null default '{}',
  saves           integer not null default 1 check (saves >= 1),
  first_at        timestamptz not null default now(),
  last_at         timestamptz not null default now()
);
create unique index if not exists uq_sim_contributions on sim_contributions(session_id, user_id, period, action);

-- Individual reflection by each team member after the run.
create table if not exists sim_reflections (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  session_id      uuid not null references sim_sessions(id) on delete cascade,
  user_id         uuid references users(id) on delete set null,
  contribution    text not null default '',
  learning        text not null default '',
  updated_at      timestamptz not null default now(),
  submitted_at    timestamptz
);
create unique index if not exists uq_sim_reflections_session_user on sim_reflections(session_id, user_id);

create or replace function praxis_freeze_reflection() returns trigger as $$
begin
  if old.submitted_at is null then
    return new;
  end if;
  if new.user_id is null and old.user_id is not null
     and (to_jsonb(new) - 'user_id') = (to_jsonb(old) - 'user_id') then
    return new;
  end if;
  raise exception 'submitted reflections are immutable';
end;
$$ language plpgsql;

drop trigger if exists trg_sim_reflections_freeze on sim_reflections;
create trigger trg_sim_reflections_freeze
  before update on sim_reflections
  for each row execute function praxis_freeze_reflection();

-- Individual marks within a team run: agreed-stage rows with individual = true
-- for one member. `individual` stays true if the member's account is deleted.
alter table assessment_marks add column if not exists individual boolean not null default false;
alter table assessment_marks add column if not exists member_id uuid references users(id) on delete set null;
create index if not exists idx_assessment_marks_member on assessment_marks(session_id, member_id) where individual;

-- Same rule as 0005, extended: the only permitted changes are a deleted
-- marker's or member's id becoming null.
create or replace function praxis_reject_mark_change() returns trigger as $$
begin
  if (to_jsonb(new) - 'marker_id' - 'member_id') = (to_jsonb(old) - 'marker_id' - 'member_id')
     and (new.marker_id is not distinct from old.marker_id or (new.marker_id is null and old.marker_id is not null))
     and (new.member_id is not distinct from old.member_id or (new.member_id is null and old.member_id is not null))
     and (new.marker_id is distinct from old.marker_id or new.member_id is distinct from old.member_id) then
    return new;
  end if;
  raise exception 'assessment_marks rows are immutable';
end;
$$ language plpgsql;
