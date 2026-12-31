-- Incremental migration: align Cozy Markets cache with /trade-api/dev/v1/usual-prices
-- and tighten RLS so the bulk dataset cannot be scraped via the public anon key.

create table if not exists public.market_sync_meta (
  world text primary key,
  etag text,
  source_updated_at timestamptz,
  next_update_at timestamptz,
  item_count integer not null default 0,
  last_checked_at timestamptz not null default timezone('utc', now())
);

alter table public.market_sync_meta enable row level security;
-- No public policies: only the Edge Function service_role reads/writes this table.

alter table public.market_price_cache
  add column if not exists cozy_item_id integer,
  add column if not exists game_id integer,
  add column if not exists gender text,
  add column if not exists basis text,
  add column if not exists price_window text,
  add column if not exists listings integer,
  add column if not exists sales integer,
  add column if not exists clean_slots integer,
  add column if not exists clean_usual bigint,
  add column if not exists avg_stats_usual bigint;

create index if not exists idx_market_cache_world_game_id
  on public.market_price_cache (world, game_id);

-- Tighten RLS to honor Cozy Markets rule #4 (no bulk dataset download via anon REST)
drop policy if exists "market_cache_read_all" on public.market_price_cache;
