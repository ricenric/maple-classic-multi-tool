-- Incremental migration: store MapleStory item IDs and icon URLs for Inventory Tracker
alter table public.inventory_items
  add column if not exists item_id integer,
  add column if not exists icon_url text;

alter table public.market_price_cache
  add column if not exists icon_url text;
