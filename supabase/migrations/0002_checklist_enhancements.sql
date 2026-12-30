-- Incremental migration if 0001_initial_schema.sql was already executed
alter table public.checklist_tasks
  add column if not exists pinned boolean not null default false,
  add column if not exists target_count integer not null default 1 check (target_count >= 1),
  add column if not exists current_count integer not null default 0 check (current_count >= 0),
  add column if not exists count_updated_at timestamptz;
