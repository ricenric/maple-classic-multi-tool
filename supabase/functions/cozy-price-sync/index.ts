// Supabase Edge Function: cozy-price-sync
// Securely queries the Cozy Market API using COZY_MARKET_API_KEY (server-side secret)
// and caches Windia item prices in public.market_price_cache for 6 hours.
//
// Deploy:
//   supabase secrets set COZY_MARKET_API_KEY=your_key_here
//   supabase secrets set COZY_MARKET_API_BASE=https://cozy.markets/api   # verify from OpenAPI docs
//   supabase functions deploy cozy-price-sync

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours (matches Cozy Market refresh cadence)

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface SyncRequest {
  world?: string;
  items: string[];
  force?: boolean;
}

interface CachedPrice {
  world: string;
  item_name: string;
  usual_price: number | null;
  low_price: number | null;
  high_price: number | null;
  sample_count: number | null;
  icon_url: string | null;
  external_url: string | null;
  fetched_at: string;
}

function cacheKey(world: string, name: string): string {
  return `${world.trim().toLowerCase()}:${name.trim().toLowerCase()}`;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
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

  const world = (payload.world || 'windia').trim().toLowerCase();
  const uniqueItems = [...new Set((payload.items || []).map((i) => i.trim()).filter(Boolean))].slice(0, 50);

  if (uniqueItems.length === 0) {
    return jsonResponse({ prices: [], configured: Boolean(Deno.env.get('COZY_MARKET_API_KEY')) });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const cozyApiKey = Deno.env.get('COZY_MARKET_API_KEY');
  const cozyApiBase = (Deno.env.get('COZY_MARKET_API_BASE') || 'https://cozy.markets/api').replace(/\/+$/, '');

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Supabase environment variables are missing.' }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  const keys = uniqueItems.map((name) => cacheKey(world, name));

  // 1. Check shared 6-hour Postgres cache first
  const { data: existingRows, error: cacheError } = await adminClient
    .from('market_price_cache')
    .select('id, world, item_name, usual_price, low_price, high_price, sample_count, icon_url, external_url, fetched_at')
    .in('id', keys);

  if (cacheError) {
    return jsonResponse({ error: `Cache lookup failed: ${cacheError.message}` }, 500);
  }

  const now = Date.now();
  const freshByKey = new Map<string, CachedPrice>();
  const staleNames: string[] = [];

  for (const name of uniqueItems) {
    const key = cacheKey(world, name);
    const hit = existingRows?.find((row) => row.id === key);
    if (hit && !payload.force && now - new Date(hit.fetched_at).getTime() < CACHE_TTL_MS) {
      freshByKey.set(key, hit as CachedPrice);
    } else {
      staleNames.push(name);
    }
  }

  // 2. If Cozy Market API key isn't configured yet, return cached entries + unconfigured flag
  if (!cozyApiKey) {
    return jsonResponse({
      configured: false,
      message: 'COZY_MARKET_API_KEY is not configured yet. Using cached/manual prices.',
      world,
      prices: Array.from(freshByKey.values()),
      missing: staleNames,
    });
  }

  // 3. Fetch stale items from Cozy Market API (adapt path/field names to match the OpenAPI spec once key is issued)
  const fetchedRows: CachedPrice[] = [];
  const errors: Array<{ item: string; reason: string }> = [];

  for (const itemName of staleNames) {
    try {
      const searchUrl = `${cozyApiBase}/items?world=${encodeURIComponent(world)}&q=${encodeURIComponent(itemName)}`;
      const res = await fetch(searchUrl, {
        headers: {
          Authorization: `Bearer ${cozyApiKey}`,
          Accept: 'application/json',
        },
      });

      if (!res.ok) {
        errors.push({ item: itemName, reason: `HTTP ${res.status}` });
        continue;
      }

      const data = await res.json();
      const firstMatch = Array.isArray(data) ? data[0] : data?.items?.[0] ?? data?.data?.[0] ?? data;

      const usualPrice =
        typeof firstMatch?.usual_price === 'number'
          ? Math.round(firstMatch.usual_price)
          : typeof firstMatch?.median_price === 'number'
            ? Math.round(firstMatch.median_price)
            : typeof firstMatch?.price === 'number'
              ? Math.round(firstMatch.price)
              : null;

      if (usualPrice === null) {
        errors.push({ item: itemName, reason: 'No price match found' });
        continue;
      }

      const row = {
        id: cacheKey(world, itemName),
        world,
        item_name: itemName,
        usual_price: usualPrice,
        low_price: typeof firstMatch?.low_price === 'number' ? Math.round(firstMatch.low_price) : null,
        high_price: typeof firstMatch?.high_price === 'number' ? Math.round(firstMatch.high_price) : null,
        sample_count: typeof firstMatch?.sample_count === 'number' ? firstMatch.sample_count : null,
        icon_url:
          typeof firstMatch?.icon_url === 'string'
            ? firstMatch.icon_url
            : typeof firstMatch?.image_url === 'string'
              ? firstMatch.image_url
              : null,
        external_url:
          typeof firstMatch?.url === 'string'
            ? firstMatch.url
            : `https://cozy.markets/?q=${encodeURIComponent(itemName)}`,
        raw_payload: firstMatch,
        fetched_at: new Date().toISOString(),
      };

      await adminClient.from('market_price_cache').upsert(row, { onConflict: 'id' });
      fetchedRows.push(row);
    } catch (err) {
      errors.push({ item: itemName, reason: err instanceof Error ? err.message : 'Network error' });
    }
  }

  return jsonResponse({
    configured: true,
    world,
    prices: [...freshByKey.values(), ...fetchedRows],
    errors,
  });
});
