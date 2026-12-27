-- 0004: shared markets for capstone teams.
--
-- Additive and non-destructive:
--   * widens assignments.mode to allow 'market' (every existing value stays valid);
--   * adds two nullable columns to sim_sessions (no existing row changes);
--   * adds three new tables.
-- Nothing is dropped, renamed or rewritten.
--
-- Rollback (only if no market rows exist):
--   alter table sim_sessions drop column if exists market_label, drop column if exists market_id;
--   drop table if exists sim_market_submissions, sim_market_rounds, sim_markets;
--   alter table assignments drop constraint assignments_mode_check,
--     add constraint assignments_mode_check check (mode in ('individual', 'team'));

alter table assignments drop constraint if exists assignments_mode_check;
alter table assignments add constraint assignments_mode_check check (mode in ('individual', 'team', 'market'));

-- One market per market-mode assignment. `seed` drives market-level
-- randomness; each team's own seed is derived from it and its team id.
create table if not exists sim_markets (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  assignment_id   uuid not null unique references assignments(id) on delete cascade,
  seed            bigint not null,
  period          integer not null default 0,
  status          text not null default 'forming' check (status in ('forming', 'running', 'completed')),
  -- Market size and share factors, fixed when the first round clears.
  setup           jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_sim_markets_org on sim_markets(organisation_id);

alter table sim_sessions add column if not exists market_id uuid references sim_markets(id) on delete set null;
-- Name other teams see (the team name; never a person's name).
alter table sim_sessions add column if not exists market_label text;
create index if not exists idx_sim_sessions_market on sim_sessions(market_id);

-- Cleared rounds: every offer and sale, so any team's run replays exactly.
create table if not exists sim_market_rounds (
  market_id   uuid not null references sim_markets(id) on delete cascade,
  period      integer not null,
  round       jsonb not null,
  created_at  timestamptz not null default now(),
  primary key (market_id, period)
);

create or replace function praxis_reject_market_round_update() returns trigger as $$
begin
  raise exception 'sim_market_rounds rows are immutable';
end;
$$ language plpgsql;

drop trigger if exists trg_sim_market_rounds_immutable on sim_market_rounds;
create trigger trg_sim_market_rounds_immutable
  before update on sim_market_rounds
  for each row execute function praxis_reject_market_round_update();

-- Committed decisions waiting for the rest of the market. They move to
-- sim_decisions when the round clears.
create table if not exists sim_market_submissions (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references organisations(id) on delete cascade,
  market_id        uuid not null references sim_markets(id) on delete cascade,
  session_id       uuid not null references sim_sessions(id) on delete cascade,
  period           integer not null,
  submitted_by     uuid references users(id) on delete set null,
  decisions        jsonb not null,
  register         jsonb not null default '[]'::jsonb,
  idempotency_key  text not null,
  request_hash     text not null,
  closed_by_facilitator boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (session_id, period),
  unique (session_id, idempotency_key)
);
create index if not exists idx_sim_market_submissions_market on sim_market_submissions(market_id, period);
