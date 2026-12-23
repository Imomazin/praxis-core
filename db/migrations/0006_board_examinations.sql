-- 0006: individual board examinations built from each participant's own run.
--
-- Additive and non-destructive: one new table and one trigger function.
-- Nothing existing is altered, dropped or rewritten. Whether an assignment
-- uses the examination is a key in the existing assignments.marking JSON.
--
-- Rollback (only if no attempts exist):
--   drop table if exists exam_attempts;
--   drop function if exists praxis_freeze_exam_attempt();

create table if not exists exam_attempts (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  assignment_id   uuid not null references assignments(id) on delete cascade,
  session_id      uuid not null references sim_sessions(id) on delete cascade,
  user_id         uuid references users(id) on delete set null,
  exam_version    text not null,
  -- The paper as shown (questions and exhibits). Never contains answers.
  questions       jsonb not null,
  -- Answer keys. Server-only: returned to the participant only after release.
  keys            jsonb not null,
  answers         jsonb not null default '{}'::jsonb,
  -- Share of objective questions answered correctly: a suggestion for markers, never a mark.
  objective_score numeric(5, 1),
  started_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  submitted_at    timestamptz
);
create unique index if not exists uq_exam_attempts_session_user on exam_attempts(session_id, user_id);
create index if not exists idx_exam_attempts_assignment on exam_attempts(assignment_id);

-- Once submitted, an attempt never changes, except that a deleted user's id becomes null.
create or replace function praxis_freeze_exam_attempt() returns trigger as $$
begin
  if old.submitted_at is null then
    if new.questions is distinct from old.questions or new.keys is distinct from old.keys then
      raise exception 'exam papers are fixed once issued';
    end if;
    return new;
  end if;
  if new.user_id is null and old.user_id is not null
     and (to_jsonb(new) - 'user_id') = (to_jsonb(old) - 'user_id') then
    return new;
  end if;
  raise exception 'submitted exam attempts are immutable';
end;
$$ language plpgsql;

drop trigger if exists trg_exam_attempts_freeze on exam_attempts;
create trigger trg_exam_attempts_freeze
  before update on exam_attempts
  for each row execute function praxis_freeze_exam_attempt();
