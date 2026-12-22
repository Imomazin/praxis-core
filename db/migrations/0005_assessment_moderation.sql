-- 0005: marking, second marking, moderation and release.
--
-- Additive and non-destructive: three nullable or defaulted columns on
-- assignments and one new table. Nothing is dropped, renamed or rewritten.
--
-- Rollback (only if no marks exist):
--   drop table if exists assessment_marks;
--   alter table assignments drop column if exists marking,
--     drop column if exists marks_released_at, drop column if exists marks_released_by;

-- Marking policy per assignment: independent (blind) second marking and the
-- gap between first and second marks above which the agreed mark needs a
-- written rationale.
alter table assignments add column if not exists marking jsonb not null default '{"secondMarking": false, "threshold": 10}'::jsonb;
-- Release is the academic approval step. Until it is set, participants see no mark.
alter table assignments add column if not exists marks_released_at timestamptz;
alter table assignments add column if not exists marks_released_by uuid references users(id) on delete set null;

-- Every mark ever recorded. Rows are never edited: a revised agreed mark is a
-- new row, and the latest one counts. (Rows go only when their run,
-- assignment or organisation is deleted.)
create table if not exists assessment_marks (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  assignment_id   uuid not null references assignments(id) on delete cascade,
  session_id      uuid not null references sim_sessions(id) on delete cascade,
  stage           text not null check (stage in ('first', 'second', 'agreed')),
  marker_id       uuid references users(id) on delete set null,
  mark            numeric(5, 1) not null check (mark >= 0 and mark <= 100),
  -- Shown to the participant with the released (agreed) mark.
  feedback        text,
  -- Internal to markers: reasons, moderation rationale.
  note            text,
  -- The simulation's suggested score when this mark was recorded, for the record.
  suggested       numeric(5, 1),
  created_at      timestamptz not null default now()
);
create unique index if not exists uq_assessment_marks_single_stage on assessment_marks(session_id, stage) where stage in ('first', 'second');
create index if not exists idx_assessment_marks_assignment on assessment_marks(assignment_id, session_id);

create or replace function praxis_reject_mark_change() returns trigger as $$
begin
  -- The one permitted change: a deleted marker's id becomes null (on delete set null).
  if new.marker_id is null and old.marker_id is not null
     and (to_jsonb(new) - 'marker_id') = (to_jsonb(old) - 'marker_id') then
    return new;
  end if;
  raise exception 'assessment_marks rows are immutable';
end;
$$ language plpgsql;

drop trigger if exists trg_assessment_marks_immutable on assessment_marks;
create trigger trg_assessment_marks_immutable
  before update on assessment_marks
  for each row execute function praxis_reject_mark_change();
