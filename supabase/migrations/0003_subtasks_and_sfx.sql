-- Incremental migration: subtasks per task & toggleable UI SFX preference
alter table public.checklist_tasks
  add column if not exists subtasks jsonb not null default '[]'::jsonb;

alter table public.profiles
  add column if not exists sfx_enabled boolean not null default false;
