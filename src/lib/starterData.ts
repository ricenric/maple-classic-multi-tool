import type { ChecklistTask, InventoryItem, PriceSnapshot, UserPreferences } from '../types';
import { createId } from './resets';
import { getMapleIconUrl } from './itemIcons';
import { DEFAULT_WORLD } from './supabase';

export const DEFAULT_PREFERENCES: UserPreferences = {
  displayName: 'Guest Mapler',
  defaultWorld: DEFAULT_WORLD,
  theme: 'dark',
  resetHourUtc: 0, // 00:00 UTC = 8:00 PM EDT / 7:00 PM EST
  leavesEnabled: true,
  sfxEnabled: false,
  staleDays: 3,
};

export function createStarterTasks(): ChecklistTask[] {
  const now = new Date().toISOString();
  const defs: Array<
    Pick<ChecklistTask, 'title' | 'subtext' | 'category' | 'resetType' | 'resetConfig'> & {
      pinned?: boolean;
      targetCount?: number;
      subtasks?: string[];
    }
  > = [
    {
      title: 'Daily Check-in & Quests',
      subtext: 'Claim daily rewards before 00:00 UTC reset',
      category: 'Dailies',
      resetType: 'daily',
      resetConfig: {},
      pinned: true,
    },
    {
      title: 'Party Quest Runs',
      subtext: 'KPQ / LPQ / OPQ daily bonus runs',
      category: 'Dailies',
      resetType: 'daily',
      resetConfig: {},
      targetCount: 3,
    },
    {
      title: 'Check Free Market Shop',
      subtext: 'Restock sold slots & compare prices on https://cozy.markets',
      category: 'Economy',
      resetType: 'daily',
      resetConfig: {},
    },
    {
      title: 'Daily Bosses',
      subtext: 'Check off each boss cleared today',
      category: 'Bosses',
      resetType: 'daily',
      resetConfig: {},
      subtasks: ['Balrog', 'Papulatus'],
    },
    {
      title: 'Weekly Citizenship & Quests',
      subtext: 'Resets Sunday 00:00 UTC',
      category: 'Weeklies',
      resetType: 'weekly',
      resetConfig: { dayOfWeek: 0 },
      pinned: true,
    },
    {
      title: 'Weekly Boss Run',
      subtext: 'Coordinate party before weekly reset',
      category: 'Bosses',
      resetType: 'weekly',
      resetConfig: { dayOfWeek: 0 },
    },
    {
      title: 'Monthly Restock / Shop Review',
      subtext: 'Review long-term scroll & ore holds on the 1st',
      category: 'Economy',
      resetType: 'monthly',
      resetConfig: { dayOfMonth: 1 },
    },
  ];

  return defs.map((d, i) => ({
    id: createId(),
    title: d.title,
    subtext: d.subtext,
    category: d.category,
    resetType: d.resetType,
    resetConfig: d.resetConfig,
    lastCompletedAt: null,
    sortOrder: i,
    archived: false,
    pinned: Boolean(d.pinned),
    targetCount: d.targetCount ?? 1,
    currentCount: 0,
    countUpdatedAt: null,
    subtasks: (d.subtasks ?? []).map((title) => ({
      id: createId(),
      title,
      completedAt: null,
    })),
    createdAt: now,
    updatedAt: now,
  }));
}

export function createStarterInventory(world = DEFAULT_WORLD): {
  items: InventoryItem[];
  history: PriceSnapshot[];
} {
  const now = Date.now();
  const iso = (daysAgo: number) => new Date(now - daysAgo * 86_400_000).toISOString();

  const gloveScrollId = createId();
  const diamondOreId = createId();
  const steelyId = createId();

  const items: InventoryItem[] = [
    {
      id: gloveScrollId,
      world,
      name: 'Scroll for Gloves for ATT 60%',
      itemId: 2040804,
      iconUrl: getMapleIconUrl(2040804),
      category: 'Scroll',
      quantity: 2,
      currentPrice: 2_500_000,
      buyPrice: 2_100_000,
      targetPrice: 3_000_000,
      notes: 'Example item — edit or delete anytime',
      externalUrl: null,
      priceSource: 'manual',
      priceUpdatedAt: iso(0),
      createdAt: iso(5),
      updatedAt: iso(0),
    },
    {
      id: diamondOreId,
      world,
      name: 'Steel Ore',
      itemId: 4010001,
      iconUrl: getMapleIconUrl(4010001),
      category: 'Ore',
      quantity: 80,
      currentPrice: 2_500,
      buyPrice: 2_000,
      targetPrice: 3_200,
      notes: 'Bulk crafting material stack',
      externalUrl: null,
      priceSource: 'manual',
      priceUpdatedAt: iso(4),
      createdAt: iso(7),
      updatedAt: iso(4),
    },
    {
      id: steelyId,
      world,
      name: 'Steely Throwing-Knives',
      itemId: 2070005,
      iconUrl: getMapleIconUrl(2070005),
      category: 'Use',
      quantity: 1,
      currentPrice: 4_800_000,
      buyPrice: null,
      targetPrice: 5_500_000,
      notes: 'Watching FM usual price',
      externalUrl: null,
      priceSource: 'manual',
      priceUpdatedAt: iso(1),
      createdAt: iso(4),
      updatedAt: iso(1),
    },
  ];

  const history: PriceSnapshot[] = [
    { id: createId(), itemId: gloveScrollId, price: 2_100_000, source: 'manual', recordedAt: iso(5) },
    { id: createId(), itemId: gloveScrollId, price: 2_250_000, source: 'manual', recordedAt: iso(3) },
    { id: createId(), itemId: gloveScrollId, price: 2_400_000, source: 'manual', recordedAt: iso(1) },
    { id: createId(), itemId: gloveScrollId, price: 2_500_000, source: 'manual', recordedAt: iso(0) },
    { id: createId(), itemId: diamondOreId, price: 2_000, source: 'manual', recordedAt: iso(7) },
    { id: createId(), itemId: diamondOreId, price: 2_500, source: 'manual', recordedAt: iso(4) },
    { id: createId(), itemId: steelyId, price: 5_100_000, source: 'manual', recordedAt: iso(4) },
    { id: createId(), itemId: steelyId, price: 4_800_000, source: 'manual', recordedAt: iso(1) },
  ];

  return { items, history };
}
