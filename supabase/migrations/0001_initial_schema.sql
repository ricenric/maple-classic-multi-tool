-- Maple Classic Multi Tool — Initial Schema & Row Level Security
-- Run in your new Supabase project's SQL Editor.

create extension if not exists "pgcrypto";

-- Helper trigger to keep updated_at fresh
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- 1. User preferences / profiles
create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  default_world text not null default 'windia',
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  reset_hour_utc smallint not null default 0 check (reset_hour_utc between 0 and 23),
  leaves_enabled boolean not null default true,
  sfx_enabled boolean not null default false,
  stale_days smallint not null default 3 check (stale_days between 1 and 90),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = user_id);
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = user_id);
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "profiles_delete_own" on public.profiles
  for delete using (auth.uid() = user_id);

-- Auto-create profile row on new user signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (user_id, display_name)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      new.raw_user_meta_data ->> 'user_name',
      split_part(new.email, '@', 1)
    )
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Dynamic Checklist Tasks
create table if not exists public.checklist_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0),
  subtext text not null default '',
  category text not null default 'General',
  reset_type text not null default 'daily'
    check (reset_type in ('daily', 'weekly', 'biweekly', 'monthly', 'interval', 'once')),
  reset_config jsonb not null default '{}'::jsonb,
  last_completed_at timestamptz,
  sort_order integer not null default 0,
  archived boolean not null default false,
  pinned boolean not null default false,
  target_count integer not null default 1 check (target_count >= 1),
  current_count integer not null default 0 check (current_count >= 0),
  count_updated_at timestamptz,
  subtasks jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_checklist_tasks_user_order
  on public.checklist_tasks (user_id, archived, sort_order);

drop trigger if exists trg_checklist_tasks_updated_at on public.checklist_tasks;
create trigger trg_checklist_tasks_updated_at
  before update on public.checklist_tasks
  for each row execute function public.set_updated_at();

alter table public.checklist_tasks enable row level security;

create policy "tasks_select_own" on public.checklist_tasks
  for select using (auth.uid() = user_id);
create policy "tasks_insert_own" on public.checklist_tasks
  for insert with check (auth.uid() = user_id);
create policy "tasks_update_own" on public.checklist_tasks
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "tasks_delete_own" on public.checklist_tasks
  for delete using (auth.uid() = user_id);

-- 3. Inventory / Watchlist Items (Account-Wide)
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  world text not null default 'windia',
  name text not null check (char_length(trim(name)) > 0),
  item_id integer,
  icon_url text,
  category text not null default 'Etc'
    check (category in ('Equip', 'Use', 'Setup', 'Etc', 'Scroll', 'Ore', 'Cash', 'Other')),
  quantity integer not null default 1 check (quantity >= 0),
  current_price bigint not null default 0 check (current_price >= 0),
  buy_price bigint check (buy_price is null or buy_price >= 0),
  target_price bigint check (target_price is null or target_price >= 0),
  notes text not null default '',
  external_url text,
  price_source text not null default 'manual'
    check (price_source in ('manual', 'cozy_market', 'import')),
  price_updated_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_inventory_items_user_world
  on public.inventory_items (user_id, world);

drop trigger if exists trg_inventory_items_updated_at on public.inventory_items;
create trigger trg_inventory_items_updated_at
  before update on public.inventory_items
  for each row execute function public.set_updated_at();

alter table public.inventory_items enable row level security;

create policy "items_select_own" on public.inventory_items
  for select using (auth.uid() = user_id);
create policy "items_insert_own" on public.inventory_items
  for insert with check (auth.uid() = user_id);
create policy "items_update_own" on public.inventory_items
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "items_delete_own" on public.inventory_items
  for delete using (auth.uid() = user_id);

-- 4. Per-User Item Price History Snapshots
create table if not exists public.price_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.inventory_items (id) on delete cascade,
  price bigint not null check (price >= 0),
  source text not null default 'manual'
    check (source in ('manual', 'cozy_market', 'import')),
  recorded_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_price_history_item_time
  on public.price_history (item_id, recorded_at desc);

alter table public.price_history enable row level security;

create policy "history_select_own" on public.price_history
  for select using (auth.uid() = user_id);
create policy "history_insert_own" on public.price_history
  for insert with check (auth.uid() = user_id);
create policy "history_delete_own" on public.price_history
  for delete using (auth.uid() = user_id);

-- 5. Shared Cozy Market Price Cache (6-hour TTL, written only by Edge Function service role)
create table if not exists public.market_price_cache (
  id text primary key, -- format: "<world>:<normalized_item_name>"
  world text not null,
  item_name text not null,
  usual_price bigint,
  low_price bigint,
  high_price bigint,
  sample_count integer,
  icon_url text,
  external_url text,
  raw_payload jsonb,
  fetched_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_market_cache_world_fetched
  on public.market_price_cache (world, fetched_at desc);

alter table public.market_price_cache enable row level security;

-- Authenticated and anon clients may read cached market prices; writes require service_role.
create policy "market_cache_read_all" on public.market_price_cache
  for select using (true);
