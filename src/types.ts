export type ResetType =
  | 'daily'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'interval'
  | 'once';

export interface ResetConfig {
  /** 0 = Sunday ... 6 = Saturday (for weekly/biweekly) */
  dayOfWeek?: number;
  /** 1..28 (for monthly) */
  dayOfMonth?: number;
  /** ISO date anchor for biweekly parity (defaults to 2026-01-04T00:00:00Z Sunday) */
  anchorIso?: string;
  /** Cooldown length in hours (for interval tasks) */
  intervalHours?: number;
  /** Optional override for reset hour UTC (0..23). Falls back to user setting (default 0 = 00:00 UTC). */
  resetHourUtc?: number;
}

export interface Subtask {
  id: string;
  title: string;
  completedAt: string | null;
}

export interface ChecklistTask {
  id: string;
  title: string;
  subtext: string;
  category: string;
  resetType: ResetType;
  resetConfig: ResetConfig;
  lastCompletedAt: string | null;
  sortOrder: number;
  archived: boolean;
  /** Pin to the top of its section */
  pinned: boolean;
  /** 1 = standard checkbox, >1 = repeatable counter (e.g., 0/3 PQ runs) */
  targetCount: number;
  /** Partial progress within the active reset window */
  currentCount: number;
  /** Timestamp of the most recent count increment, used to reset partial counts at reset boundaries */
  countUpdatedAt: string | null;
  /** Optional individual sub-tasks that reset alongside the parent task */
  subtasks: Subtask[];
  createdAt: string;
  updatedAt: string;
}

export type ItemCategory =
  | 'Equip'
  | 'Use'
  | 'Setup'
  | 'Etc'
  | 'Scroll'
  | 'Ore'
  | 'Cash'
  | 'Other';

export type PriceSource = 'manual' | 'cozy_market' | 'import';

export interface PriceSnapshot {
  id: string;
  itemId: string;
  price: number;
  source: PriceSource;
  recordedAt: string;
}

export interface InventoryItem {
  id: string;
  world: string;
  name: string;
  /** Optional MapleStory item ID (used for classic icon URLs & market lookups) */
  itemId: number | null;
  /** Optional explicit or cached icon URL */
  iconUrl: string | null;
  category: ItemCategory;
  quantity: number;
  currentPrice: number;
  buyPrice: number | null;
  targetPrice: number | null;
  notes: string;
  externalUrl: string | null;
  priceSource: PriceSource;
  priceUpdatedAt: string;
  createdAt: string;
  updatedAt: string;
}

export type ThemeMode = 'dark' | 'light';

export interface UserPreferences {
  displayName: string;
  defaultWorld: string;
  theme: ThemeMode;
  /** Base daily reset hour in UTC (0 = 00:00 UTC = 8 PM EDT / 7 PM EST). */
  resetHourUtc: number;
  leavesEnabled: boolean;
  sfxEnabled: boolean;
  staleDays: number;
}

export interface GuestDataBundle {
  tasks: ChecklistTask[];
  items: InventoryItem[];
  history: PriceSnapshot[];
  preferences: UserPreferences;
}

export type ActiveTab = 'checklist' | 'inventory' | 'tools';

export const ITEM_CATEGORIES: ItemCategory[] = [
  'Scroll',
  'Equip',
  'Ore',
  'Use',
  'Etc',
  'Setup',
  'Cash',
  'Other',
];

export const RESET_TYPES: Array<{ value: ResetType; label: string; short: string }> = [
  { value: 'daily', label: 'Daily', short: 'Daily' },
  { value: 'weekly', label: 'Weekly', short: 'Weekly' },
  { value: 'biweekly', label: 'Bi-weekly', short: 'Bi-weekly' },
  { value: 'monthly', label: 'Monthly', short: 'Monthly' },
  { value: 'interval', label: 'Custom Cooldown', short: 'Cooldown' },
  { value: 'once', label: 'One-off Goal', short: 'Once' },
];

export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
