import type {
  ChecklistTask,
  GuestDataBundle,
  InventoryItem,
  PriceSnapshot,
  UserPreferences,
} from '../types';
import { supabase } from './supabase';
import { DEFAULT_PREFERENCES, createStarterInventory, createStarterTasks } from './starterData';

const GUEST_STORAGE_KEY = 'maple_classic_multi_tool_guest_v1';

// ---------- Guest (localStorage) Persistence ----------

function normalizeTask(raw: Partial<ChecklistTask> & Pick<ChecklistTask, 'id' | 'title'>): ChecklistTask {
  const now = new Date().toISOString();
  return {
    id: raw.id,
    title: raw.title,
    subtext: raw.subtext ?? '',
    category: raw.category ?? 'General',
    resetType: raw.resetType ?? 'daily',
    resetConfig: raw.resetConfig ?? {},
    lastCompletedAt: raw.lastCompletedAt ?? null,
    sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : 0,
    archived: Boolean(raw.archived),
    pinned: Boolean(raw.pinned),
    targetCount: Math.max(1, Math.floor(raw.targetCount ?? 1)),
    currentCount: Math.max(0, Math.floor(raw.currentCount ?? 0)),
    countUpdatedAt: raw.countUpdatedAt ?? null,
    subtasks: Array.isArray(raw.subtasks)
      ? raw.subtasks
          .filter((s) => s && typeof s.title === 'string' && s.title.trim())
          .map((s) => ({
            id: s.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
            title: s.title,
            completedAt: s.completedAt ?? null,
          }))
      : [],
    createdAt: raw.createdAt ?? now,
    updatedAt: raw.updatedAt ?? now,
  };
}

function normalizeItem(raw: Partial<InventoryItem> & Pick<InventoryItem, 'id' | 'name'>): InventoryItem {
  const now = new Date().toISOString();
  return {
    id: raw.id,
    world: raw.world ?? DEFAULT_PREFERENCES.defaultWorld,
    name: raw.name,
    itemId: typeof raw.itemId === 'number' ? raw.itemId : null,
    iconUrl: typeof raw.iconUrl === 'string' && raw.iconUrl.trim() ? raw.iconUrl : null,
    category: raw.category ?? 'Etc',
    quantity: typeof raw.quantity === 'number' ? raw.quantity : 1,
    currentPrice: typeof raw.currentPrice === 'number' ? raw.currentPrice : 0,
    buyPrice: typeof raw.buyPrice === 'number' ? raw.buyPrice : null,
    targetPrice: typeof raw.targetPrice === 'number' ? raw.targetPrice : null,
    notes: raw.notes ?? '',
    externalUrl: raw.externalUrl ?? null,
    priceSource: raw.priceSource ?? 'manual',
    priceUpdatedAt: raw.priceUpdatedAt ?? now,
    createdAt: raw.createdAt ?? now,
    updatedAt: raw.updatedAt ?? now,
  };
}

export function loadGuestData(): GuestDataBundle {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) {
      const starterInv = createStarterInventory(DEFAULT_PREFERENCES.defaultWorld);
      const seeded: GuestDataBundle = {
        tasks: createStarterTasks(),
        items: starterInv.items,
        history: starterInv.history,
        preferences: { ...DEFAULT_PREFERENCES },
      };
      saveGuestData(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw) as Partial<GuestDataBundle>;
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks.map((t) => normalizeTask(t)) : [],
      items: Array.isArray(parsed.items) ? parsed.items.map((i) => normalizeItem(i)) : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      preferences: { ...DEFAULT_PREFERENCES, ...(parsed.preferences ?? {}) },
    };
  } catch {
    return {
      tasks: [],
      items: [],
      history: [],
      preferences: { ...DEFAULT_PREFERENCES },
    };
  }
}

export function saveGuestData(bundle: GuestDataBundle): void {
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(bundle));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function hasGuestLocalData(): boolean {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<GuestDataBundle>;
    return (parsed.tasks?.length ?? 0) > 0 || (parsed.items?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

export function clearGuestData(): void {
  try {
    localStorage.removeItem(GUEST_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// ---------- Cloud Row Mappers ----------

interface DbTaskRow {
  id: string;
  user_id: string;
  title: string;
  subtext: string;
  category: string;
  reset_type: ChecklistTask['resetType'];
  reset_config: ChecklistTask['resetConfig'];
  last_completed_at: string | null;
  sort_order: number;
  archived: boolean;
  pinned: boolean | null;
  target_count: number | null;
  current_count: number | null;
  count_updated_at: string | null;
  subtasks: ChecklistTask['subtasks'] | null;
  created_at: string;
  updated_at: string;
}

interface DbItemRow {
  id: string;
  user_id: string;
  world: string;
  name: string;
  item_id: number | null;
  icon_url: string | null;
  category: InventoryItem['category'];
  quantity: number;
  current_price: number;
  buy_price: number | null;
  target_price: number | null;
  notes: string;
  external_url: string | null;
  price_source: InventoryItem['priceSource'];
  price_updated_at: string;
  created_at: string;
  updated_at: string;
}

interface DbHistoryRow {
  id: string;
  user_id: string;
  item_id: string;
  price: number;
  source: PriceSnapshot['source'];
  recorded_at: string;
}

function mapTaskFromDb(row: DbTaskRow): ChecklistTask {
  return {
    id: row.id,
    title: row.title,
    subtext: row.subtext ?? '',
    category: row.category ?? 'General',
    resetType: row.reset_type,
    resetConfig: row.reset_config ?? {},
    lastCompletedAt: row.last_completed_at,
    sortOrder: row.sort_order ?? 0,
    archived: Boolean(row.archived),
    pinned: Boolean(row.pinned),
    targetCount: Math.max(1, Math.floor(row.target_count ?? 1)),
    currentCount: Math.max(0, Math.floor(row.current_count ?? 0)),
    countUpdatedAt: row.count_updated_at ?? null,
    subtasks: Array.isArray(row.subtasks) ? row.subtasks : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTaskToDb(task: ChecklistTask, userId: string): DbTaskRow {
  return {
    id: task.id,
    user_id: userId,
    title: task.title,
    subtext: task.subtext,
    category: task.category,
    reset_type: task.resetType,
    reset_config: task.resetConfig,
    last_completed_at: task.lastCompletedAt,
    sort_order: task.sortOrder,
    archived: task.archived,
    pinned: task.pinned,
    target_count: Math.max(1, Math.floor(task.targetCount || 1)),
    current_count: Math.max(0, Math.floor(task.currentCount || 0)),
    count_updated_at: task.countUpdatedAt,
    subtasks: task.subtasks ?? [],
    created_at: task.createdAt,
    updated_at: task.updatedAt,
  };
}

function mapItemFromDb(row: DbItemRow): InventoryItem {
  return {
    id: row.id,
    world: row.world,
    name: row.name,
    itemId: typeof row.item_id === 'number' ? row.item_id : null,
    iconUrl: row.icon_url ?? null,
    category: row.category,
    quantity: Number(row.quantity),
    currentPrice: Number(row.current_price),
    buyPrice: row.buy_price === null ? null : Number(row.buy_price),
    targetPrice: row.target_price === null ? null : Number(row.target_price),
    notes: row.notes ?? '',
    externalUrl: row.external_url,
    priceSource: row.price_source,
    priceUpdatedAt: row.price_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapItemToDb(item: InventoryItem, userId: string): DbItemRow {
  return {
    id: item.id,
    user_id: userId,
    world: item.world,
    name: item.name,
    item_id: item.itemId,
    icon_url: item.iconUrl,
    category: item.category,
    quantity: item.quantity,
    current_price: Math.round(item.currentPrice),
    buy_price: item.buyPrice === null ? null : Math.round(item.buyPrice),
    target_price: item.targetPrice === null ? null : Math.round(item.targetPrice),
    notes: item.notes,
    external_url: item.externalUrl,
    price_source: item.priceSource,
    price_updated_at: item.priceUpdatedAt,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

function mapHistoryFromDb(row: DbHistoryRow): PriceSnapshot {
  return {
    id: row.id,
    itemId: row.item_id,
    price: Number(row.price),
    source: row.source,
    recordedAt: row.recorded_at,
  };
}

// ---------- Cloud CRUD ----------

export async function fetchCloudData(userId: string): Promise<GuestDataBundle> {
  if (!supabase) throw new Error('Supabase is not configured');

  const [profileRes, tasksRes, itemsRes, historyRes] = await Promise.all([
    supabase.from('profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('checklist_tasks')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('inventory_items')
      .select('*')
      .eq('user_id', userId)
      .order('name', { ascending: true }),
    supabase
      .from('price_history')
      .select('*')
      .eq('user_id', userId)
      .order('recorded_at', { ascending: true }),
  ]);

  if (tasksRes.error) throw tasksRes.error;
  if (itemsRes.error) throw itemsRes.error;
  if (historyRes.error) throw historyRes.error;

  const p = profileRes.data;
  const preferences: UserPreferences = {
    displayName: p?.display_name || DEFAULT_PREFERENCES.displayName,
    defaultWorld: p?.default_world || DEFAULT_PREFERENCES.defaultWorld,
    theme: p?.theme === 'light' ? 'light' : 'dark',
    resetHourUtc: typeof p?.reset_hour_utc === 'number' ? p.reset_hour_utc : 0,
    leavesEnabled: typeof p?.leaves_enabled === 'boolean' ? p.leaves_enabled : true,
    sfxEnabled: typeof p?.sfx_enabled === 'boolean' ? p.sfx_enabled : false,
    staleDays: typeof p?.stale_days === 'number' ? p.stale_days : 3,
  };

  return {
    tasks: (tasksRes.data as DbTaskRow[]).map(mapTaskFromDb),
    items: (itemsRes.data as DbItemRow[]).map(mapItemFromDb),
    history: (historyRes.data as DbHistoryRow[]).map(mapHistoryFromDb),
    preferences,
  };
}

export async function upsertCloudTask(userId: string, task: ChecklistTask): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('checklist_tasks')
    .upsert(mapTaskToDb(task, userId), { onConflict: 'id' });
  if (error) throw error;
}

export async function upsertCloudTasksBulk(userId: string, tasks: ChecklistTask[]): Promise<void> {
  if (!supabase || tasks.length === 0) return;
  const { error } = await supabase
    .from('checklist_tasks')
    .upsert(tasks.map((t) => mapTaskToDb(t, userId)), { onConflict: 'id' });
  if (error) throw error;
}

export async function deleteCloudTask(userId: string, taskId: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('checklist_tasks')
    .delete()
    .eq('user_id', userId)
    .eq('id', taskId);
  if (error) throw error;
}

export async function upsertCloudItem(userId: string, item: InventoryItem): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('inventory_items')
    .upsert(mapItemToDb(item, userId), { onConflict: 'id' });
  if (error) throw error;
}

export async function deleteCloudItem(userId: string, itemId: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('inventory_items')
    .delete()
    .eq('user_id', userId)
    .eq('id', itemId);
  if (error) throw error;
}

export async function insertCloudPriceSnapshot(userId: string, snapshot: PriceSnapshot): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('price_history').insert({
    id: snapshot.id,
    user_id: userId,
    item_id: snapshot.itemId,
    price: Math.round(snapshot.price),
    source: snapshot.source,
    recorded_at: snapshot.recordedAt,
  });
  if (error) throw error;
}

export async function upsertCloudPreferences(
  userId: string,
  preferences: UserPreferences
): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('profiles').upsert(
    {
      user_id: userId,
      display_name: preferences.displayName,
      default_world: preferences.defaultWorld,
      theme: preferences.theme,
      reset_hour_utc: preferences.resetHourUtc,
      leaves_enabled: preferences.leavesEnabled,
      sfx_enabled: preferences.sfxEnabled,
      stale_days: preferences.staleDays,
    },
    { onConflict: 'user_id' }
  );
  if (error) throw error;
}

export async function migrateGuestBundleToCloud(
  userId: string,
  bundle: GuestDataBundle
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured');

  await upsertCloudPreferences(userId, bundle.preferences);
  if (bundle.tasks.length > 0) {
    await upsertCloudTasksBulk(userId, bundle.tasks);
  }
  if (bundle.items.length > 0) {
    const { error } = await supabase
      .from('inventory_items')
      .upsert(bundle.items.map((i) => mapItemToDb(i, userId)), { onConflict: 'id' });
    if (error) throw error;
  }
  if (bundle.history.length > 0) {
    const { error } = await supabase.from('price_history').upsert(
      bundle.history.map((h) => ({
        id: h.id,
        user_id: userId,
        item_id: h.itemId,
        price: Math.round(h.price),
        source: h.source,
        recorded_at: h.recordedAt,
      })),
      { onConflict: 'id' }
    );
    if (error) throw error;
  }
}

// ---------- Cozy Market Sync via Supabase Edge Function ----------

export interface CozyMarketPriceResult {
  world: string;
  cozy_item_id?: number | null;
  game_id?: number | null;
  item_name: string;
  gender?: string | null;
  usual_price: number | null;
  basis?: string | null;
  price_window?: string | null;
  listings?: number | null;
  sales?: number | null;
  clean_slots?: number | null;
  clean_usual?: number | null;
  avg_stats_usual?: number | null;
  icon_url?: string | null;
  external_url: string | null;
  fetched_at: string;
}

export interface CozySyncResponse {
  configured: boolean;
  message?: string;
  error?: string;
  world?: string;
  refreshed?: boolean;
  source_updated_at?: string | null;
  next_update_at?: string | null;
  attribution?: string;
  prices: CozyMarketPriceResult[];
}

export async function syncCozyMarketPrices(
  items: Array<{ name: string; gameId?: number | null }>,
  world = 'windia',
  force = false
): Promise<CozySyncResponse> {
  if (!supabase) {
    return {
      configured: false,
      message: 'Connect Supabase and deploy cozy-price-sync to auto-fetch Cozy Markets prices.',
      prices: [],
    };
  }

  const { data, error } = await supabase.functions.invoke<CozySyncResponse>('cozy-price-sync', {
    body: { mode: 'sync', world, items, force },
  });

  if (error) {
    throw error;
  }

  return data ?? { configured: false, prices: [] };
}
