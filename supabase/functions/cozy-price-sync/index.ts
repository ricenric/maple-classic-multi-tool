// Supabase Edge Function: cozy-price-sync
// Uses Cozy Markets Data API v1 (https://cozy.markets/trade-api/dev/v1)
//
// How it respects Cozy Markets rules:
// - Keeps COZY_MARKET_API_KEY strictly server-side (never sent to browser)
// - Fetches /usual-prices?world=<world> ONCE per 6-hour update cycle using ETag / If-None-Match
// - Stores cache in Postgres (service_role only; no public anon bulk read)
// - Returns ONLY the specific items requested by the user (or up to 12 search matches)
//
// Deploy:
//   npx supabase functions deploy cozy-price-sync --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const COZY_API_BASE = 'https://cozy.markets/trade-api/dev/v1';
const FALLBACK_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const UPSERT_CHUNK_SIZE = 500;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface RequestedItem {
  name: string;
  gameId?: number | null;
}

interface SyncRequest {
  mode?: 'sync' | 'search';
  world?: string;
  items?: Array<string | RequestedItem>;
  query?: string;
  force?: boolean;
}

interface CozyUsualItem {
  item_id: number;
  game_id: number | null;
  name: string;
  gender: string | null;
  usual: number;
  basis?: string;
  window?: string;
  listings?: number;
  sales?: number;
  clean_slots?: number;
  clean_usual?: number | null;
  avg_stats_usual?: number | null;
  url: string;
}

interface CozyUsualResponse {
  source?: string;
  attribution?: string;
  terms?: string;
  world?: string;
  updated_at?: string;
  next_update_at?: string;
  count?: number;
  items?: CozyUsualItem[];
}

interface CachedMarketRow {
  id: string;
  world: string;
  cozy_item_id: number | null;
  game_id: number | null;
  item_name: string;
  gender: string | null;
  usual_price: number | null;
  basis: string | null;
  price_window: string | null;
  listings: number | null;
  sales: number | null;
  clean_slots: number | null;
  clean_usual: number | null;
  avg_stats_usual: number | null;
  external_url: string | null;
  fetched_at: string;
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function sanitizeWorld(world?: string): 'windia' | 'zenith' {
  return world?.trim().toLowerCase() === 'zenith' ? 'zenith' : 'windia';
}

function formatReturnedPrice(row: CachedMarketRow) {
  return {
    world: row.world,
    cozy_item_id: row.cozy_item_id,
    game_id: row.game_id,
    item_name: row.item_name,
    gender: row.gender,
    usual_price: row.usual_price,
    basis: row.basis,
    price_window: row.price_window,
    listings: row.listings,
    sales: row.sales,
    clean_slots: row.clean_slots,
    clean_usual: row.clean_usual,
    avg_stats_usual: row.avg_stats_usual,
    icon_url:
      typeof row.game_id === 'number'
        ? `https://maplestory.io/api/gms/62/item/${row.game_id}/icon`
        : null,
    external_url: row.external_url,
    fetched_at: row.fetched_at,
  };
}

async function ensureFreshWorldCache(
  // deno-lint-ignore no-explicit-any
  adminClient: any,
  world: 'windia' | 'zenith',
  cozyApiKey: string,
  force = false
): Promise<{
  refreshed: boolean;
  sourceUpdatedAt: string | null;
  nextUpdateAt: string | null;
  attribution: string;
  error?: string;
}> {
  const attribution = 'Prices from Cozy Markets (https://cozy.markets)';
  const { data: meta } = await adminClient
    .from('market_sync_meta')
    .select('world, etag, source_updated_at, next_update_at, last_checked_at')
    .eq('world', world)
    .maybeSingle();

  const nowMs = Date.now();
  const nextUpdateMs = meta?.next_update_at ? Date.parse(meta.next_update_at) : NaN;
  const lastCheckedMs = meta?.last_checked_at ? Date.parse(meta.last_checked_at) : NaN;

  // Respect the 6-hour schedule unless force=true
  const cacheStillFresh =
    !force &&
    ((Number.isFinite(nextUpdateMs) && nowMs < nextUpdateMs) ||
      (Number.isFinite(lastCheckedMs) && nowMs - lastCheckedMs < FALLBACK_TTL_MS && !meta?.next_update_at));

  if (cacheStillFresh) {
    return {
      refreshed: false,
      sourceUpdatedAt: meta?.source_updated_at ?? null,
      nextUpdateAt: meta?.next_update_at ?? null,
      attribution,
    };
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${cozyApiKey}`,
    Accept: 'application/json',
  };
  if (meta?.etag && !force) {
    headers['If-None-Match'] = meta.etag;
  }

  const endpoint =
    world === 'windia'
      ? `${COZY_API_BASE}/usual-prices`
      : `${COZY_API_BASE}/usual-prices?world=${encodeURIComponent(world)}`;

  const res = await fetch(endpoint, { headers });

  if (res.status === 304) {
    await adminClient.from('market_sync_meta').upsert(
      {
        world,
        etag: meta?.etag ?? null,
        source_updated_at: meta?.source_updated_at ?? null,
        next_update_at: meta?.next_update_at ?? new Date(nowMs + FALLBACK_TTL_MS).toISOString(),
        last_checked_at: new Date(nowMs).toISOString(),
      },
      { onConflict: 'world' }
    );
    return {
      refreshed: false,
      sourceUpdatedAt: meta?.source_updated_at ?? null,
      nextUpdateAt: meta?.next_update_at ?? null,
      attribution,
    };
  }

  if (!res.ok) {
    let reason = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (typeof errBody?.error === 'string') reason = errBody.error;
    } catch {
      // ignore non-JSON error body
    }
    return {
      refreshed: false,
      sourceUpdatedAt: meta?.source_updated_at ?? null,
      nextUpdateAt: meta?.next_update_at ?? null,
      attribution,
      error: `Cozy Markets API returned ${res.status}: ${reason}`,
    };
  }

  const data = (await res.json()) as CozyUsualResponse;
  const items = Array.isArray(data.items) ? data.items : [];
  const fetchedAt = new Date().toISOString();

  const rows = items.map((item) => ({
    id: `${world}:${item.item_id}`,
    world,
    cozy_item_id: item.item_id,
    game_id: typeof item.game_id === 'number' ? item.game_id : null,
    item_name: item.name,
    gender: item.gender ?? null,
    usual_price: typeof item.usual === 'number' ? Math.round(item.usual) : null,
    basis: item.basis ?? null,
    price_window: item.window ?? null,
    listings: typeof item.listings === 'number' ? item.listings : null,
    sales: typeof item.sales === 'number' ? item.sales : null,
    clean_slots: typeof item.clean_slots === 'number' ? item.clean_slots : null,
    clean_usual: typeof item.clean_usual === 'number' ? Math.round(item.clean_usual) : null,
    avg_stats_usual: typeof item.avg_stats_usual === 'number' ? Math.round(item.avg_stats_usual) : null,
    external_url: item.url ?? `https://cozy.markets/items/${item.item_id}`,
    fetched_at: fetchedAt,
  }));

  for (let i = 0; i < rows.length; i += UPSERT_CHUNK_SIZE) {
    const chunk = rows.slice(i, i + UPSERT_CHUNK_SIZE);
    const { error: upsertErr } = await adminClient
      .from('market_price_cache')
      .upsert(chunk, { onConflict: 'id' });
    if (upsertErr) {
      return {
        refreshed: false,
        sourceUpdatedAt: meta?.source_updated_at ?? null,
        nextUpdateAt: meta?.next_update_at ?? null,
        attribution,
        error: `Failed to store price cache: ${upsertErr.message}`,
      };
    }
  }

  const etag = res.headers.get('etag');
  const nextUpdateAt = data.next_update_at ?? new Date(nowMs + FALLBACK_TTL_MS).toISOString();
  const sourceUpdatedAt = data.updated_at ?? fetchedAt;

  await adminClient.from('market_sync_meta').upsert(
    {
      world,
      etag,
      source_updated_at: sourceUpdatedAt,
      next_update_at: nextUpdateAt,
      item_count: rows.length,
      last_checked_at: fetchedAt,
    },
    { onConflict: 'world' }
  );

  return {
    refreshed: true,
    sourceUpdatedAt,
    nextUpdateAt,
    attribution: data.attribution || attribution,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let payload: SyncRequest;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const world = sanitizeWorld(payload.world);
  const mode = payload.mode === 'search' ? 'search' : 'sync';

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const cozyApiKey = Deno.env.get('COZY_MARKET_API_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Supabase environment variables are missing.' }, 500);
  }

  if (!cozyApiKey) {
    return jsonResponse({
      configured: false,
      message: 'COZY_MARKET_API_KEY is not configured yet in Edge Function Secrets.',
      world,
      prices: [],
    });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);

  const syncInfo = await ensureFreshWorldCache(adminClient, world, cozyApiKey, Boolean(payload.force));

  // Mode: search (top 12 matches for Add Item autocomplete)
  if (mode === 'search') {
    const q = (payload.query || '').trim();
    if (q.length < 2) {
      return jsonResponse({ configured: true, world, prices: [], ...syncInfo });
    }

    const { data: matches, error } = await adminClient
      .from('market_price_cache')
      .select(
        'id, world, cozy_item_id, game_id, item_name, gender, usual_price, basis, price_window, listings, sales, clean_slots, clean_usual, avg_stats_usual, external_url, fetched_at'
      )
      .eq('world', world)
      .ilike('item_name', `%${q}%`)
      .order('sales', { ascending: false, nullsFirst: false })
      .limit(12);

    if (error) {
      return jsonResponse({ error: `Search failed: ${error.message}` }, 500);
    }

    return jsonResponse({
      configured: true,
      world,
      prices: (matches as CachedMarketRow[]).map(formatReturnedPrice),
      source_updated_at: syncInfo.sourceUpdatedAt,
      next_update_at: syncInfo.nextUpdateAt,
      attribution: syncInfo.attribution,
      error: syncInfo.error,
    });
  }

  // Mode: sync requested inventory items only (never dumps full bulk dataset)
  const requested: RequestedItem[] = (payload.items || [])
    .map((entry) =>
      typeof entry === 'string'
        ? { name: entry.trim(), gameId: null }
        : { name: (entry.name || '').trim(), gameId: typeof entry.gameId === 'number' ? entry.gameId : null }
    )
    .filter((entry) => entry.name.length > 0 || typeof entry.gameId === 'number')
    .slice(0, 100);

  if (requested.length === 0) {
    return jsonResponse({
      configured: true,
      world,
      prices: [],
      source_updated_at: syncInfo.sourceUpdatedAt,
      next_update_at: syncInfo.nextUpdateAt,
      attribution: syncInfo.attribution,
      error: syncInfo.error,
    });
  }

  const selectCols =
    'id, world, cozy_item_id, game_id, item_name, gender, usual_price, basis, price_window, listings, sales, clean_slots, clean_usual, avg_stats_usual, external_url, fetched_at';

  const gameIds = [...new Set(requested.map((r) => r.gameId).filter((id): id is number => typeof id === 'number'))];
  const matchedMap = new Map<string, CachedMarketRow>();

  if (gameIds.length > 0) {
    const { data: byGameId } = await adminClient
      .from('market_price_cache')
      .select(selectCols)
      .eq('world', world)
      .in('game_id', gameIds);

    for (const row of (byGameId as CachedMarketRow[]) ?? []) {
      matchedMap.set(row.id, row);
    }
  }

  const unmatchedNames = requested
    .filter((r) => !(typeof r.gameId === 'number' && Array.from(matchedMap.values()).some((m) => m.game_id === r.gameId)))
    .map((r) => r.name)
    .filter(Boolean);

  if (unmatchedNames.length > 0) {
    const uniqueNames = [...new Set(unmatchedNames)];
    for (const name of uniqueNames) {
      const { data: byName } = await adminClient
        .from('market_price_cache')
        .select(selectCols)
        .eq('world', world)
        .ilike('item_name', normalizeName(name))
        .limit(1);

      for (const row of (byName as CachedMarketRow[]) ?? []) {
        matchedMap.set(row.id, row);
      }
    }
  }

  return jsonResponse({
    configured: true,
    world,
    refreshed: syncInfo.refreshed,
    source_updated_at: syncInfo.sourceUpdatedAt,
    next_update_at: syncInfo.nextUpdateAt,
    attribution: syncInfo.attribution,
    prices: Array.from(matchedMap.values()).map(formatReturnedPrice),
    error: syncInfo.error,
  });
});
