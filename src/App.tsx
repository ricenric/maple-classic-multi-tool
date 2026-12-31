import { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  Cloud,
  Coins,
  Leaf,
  Settings,
  Undo2,
  Wrench,
  X,
} from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import type {
  ActiveTab,
  ChecklistTask,
  InventoryItem,
  ItemCategory,
  PriceSnapshot,
  PriceSource,
  ResetConfig,
  ResetType,
  Subtask,
  UserPreferences,
} from './types';
import { createId, getEffectiveTaskCount, isSubtaskCompleted, isTaskCompleted } from './lib/resets';
import { playCheckSfx, playSectionCompleteSfx, playUncheckSfx } from './lib/sfx';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  clearGuestData,
  deleteCloudItem,
  deleteCloudTask,
  fetchCloudData,
  hasGuestLocalData,
  insertCloudPriceSnapshot,
  loadGuestData,
  migrateGuestBundleToCloud,
  saveGuestData,
  syncCozyMarketPrices,
  upsertCloudItem,
  upsertCloudPreferences,
  upsertCloudTask,
  upsertCloudTasksBulk,
} from './lib/storage';
import { DEFAULT_PREFERENCES, createStarterInventory, createStarterTasks } from './lib/starterData';
import { MapleLeavesCanvas } from './components/MapleLeavesCanvas';
import { ChecklistView } from './components/ChecklistView';
import { InventoryView } from './components/InventoryView';
import { FutureToolsView } from './components/FutureToolsView';
import { SettingsDrawer } from './components/SettingsDrawer';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('checklist');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [canMigrateGuest, setCanMigrateGuest] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);

  const [tasks, setTasks] = useState<ChecklistTask[]>(() => loadGuestData().tasks);
  const [items, setItems] = useState<InventoryItem[]>(() => loadGuestData().items);
  const [history, setHistory] = useState<PriceSnapshot[]>(() => loadGuestData().history);
  const [preferences, setPreferences] = useState<UserPreferences>(
    () => loadGuestData().preferences
  );

  const [now, setNow] = useState(() => new Date());
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const [toast, setToast] = useState<{ message: string; onUndo?: () => void } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (message: string, onUndo?: () => void) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, onUndo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 5500);
  };

  const dismissToast = () => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  };

  // Live clock for countdowns & reset boundaries
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Apply theme class to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', preferences.theme === 'dark');
  }, [preferences.theme]);

  // Persist guest mode changes automatically
  useEffect(() => {
    if (!user) {
      saveGuestData({ tasks, items, history, preferences });
    }
  }, [user, tasks, items, history, preferences]);

  // Subscribe to Supabase Auth state if configured
  useEffect(() => {
    if (!supabase) return;

    const loadUser = async (nextUser: User | null) => {
      setUser(nextUser);
      if (!nextUser) {
        const guest = loadGuestData();
        setTasks(guest.tasks);
        setItems(guest.items);
        setHistory(guest.history);
        setPreferences(guest.preferences);
        setCanMigrateGuest(false);
        return;
      }

      setLoadingCloud(true);
      try {
        const cloud = await fetchCloudData(nextUser.id);
        setTasks(cloud.tasks);
        setItems(cloud.items);
        setHistory(cloud.history);
        setPreferences(cloud.preferences);
        setCanMigrateGuest(hasGuestLocalData());
      } catch (err) {
        setSyncStatus(
          `Cloud load error: ${err instanceof Error ? err.message : 'Unable to reach Supabase'}`
        );
      } finally {
        setLoadingCloud(false);
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      void loadUser(data.session?.user ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      void loadUser(session?.user ?? null);
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  // ---------- Checklist Handlers ----------

  const maybePlayCompleteSfx = (updatedTask: ChecklistTask, nowDone: boolean, nextTasks: ChecklistTask[]) => {
    if (!preferences.sfxEnabled) return;
    if (!nowDone) {
      playUncheckSfx(true);
      return;
    }
    const group = nextTasks.filter((t) => !t.archived && t.resetType === updatedTask.resetType);
    const allDone =
      group.length > 1 && group.every((t) => isTaskCompleted(t, now, preferences.resetHourUtc));
    if (allDone) {
      playSectionCompleteSfx(true);
    } else {
      playCheckSfx(true);
    }
  };

  const handleToggleComplete = (task: ChecklistTask) => {
    const currentlyDone = isTaskCompleted(task, now, preferences.resetHourUtc);
    const timestamp = new Date().toISOString();
    const updated: ChecklistTask = {
      ...task,
      lastCompletedAt: currentlyDone ? null : timestamp,
      currentCount: currentlyDone ? 0 : Math.max(1, task.targetCount || 1),
      countUpdatedAt: currentlyDone ? null : timestamp,
      subtasks: task.subtasks.map((s) => ({
        ...s,
        completedAt: currentlyDone ? null : timestamp,
      })),
      updatedAt: timestamp,
    };
    const nextTasks = tasks.map((t) => (t.id === task.id ? updated : t));
    setTasks(nextTasks);
    maybePlayCompleteSfx(updated, !currentlyDone, nextTasks);
    if (user) {
      void upsertCloudTask(user.id, updated);
    }
  };

  const handleUpdateTaskCount = (task: ChecklistTask, delta: number) => {
    const target = Math.max(1, Math.floor(task.targetCount || 1));
    const current = getEffectiveTaskCount(task, now, preferences.resetHourUtc);
    const next = Math.max(0, Math.min(target, current + delta));
    const timestamp = new Date().toISOString();
    const wasComplete = isTaskCompleted(task, now, preferences.resetHourUtc);
    const isNowComplete = next >= target;

    const updated: ChecklistTask = {
      ...task,
      currentCount: next,
      countUpdatedAt: next > 0 ? timestamp : null,
      lastCompletedAt: isNowComplete ? timestamp : null,
      updatedAt: timestamp,
    };
    const nextTasks = tasks.map((t) => (t.id === task.id ? updated : t));
    setTasks(nextTasks);
    if (!wasComplete && isNowComplete) {
      maybePlayCompleteSfx(updated, true, nextTasks);
    } else if (wasComplete && !isNowComplete) {
      playUncheckSfx(preferences.sfxEnabled);
    }
    if (user) {
      void upsertCloudTask(user.id, updated);
    }
  };

  const handleToggleSubtask = (task: ChecklistTask, subtaskId: string) => {
    const timestamp = new Date().toISOString();
    const updatedSubtasks: Subtask[] = task.subtasks.map((s) => {
      if (s.id !== subtaskId) return s;
      const done = isSubtaskCompleted(s, task, now, preferences.resetHourUtc);
      return { ...s, completedAt: done ? null : timestamp };
    });

    const allDone =
      updatedSubtasks.length > 0 &&
      updatedSubtasks.every((s) => isSubtaskCompleted(s, task, now, preferences.resetHourUtc));
    const wasComplete = isTaskCompleted(task, now, preferences.resetHourUtc);

    const updated: ChecklistTask = {
      ...task,
      subtasks: updatedSubtasks,
      lastCompletedAt: allDone ? timestamp : null,
      updatedAt: timestamp,
    };
    const nextTasks = tasks.map((t) => (t.id === task.id ? updated : t));
    setTasks(nextTasks);
    if (!wasComplete && allDone) {
      maybePlayCompleteSfx(updated, true, nextTasks);
    } else if (wasComplete && !allDone) {
      playUncheckSfx(preferences.sfxEnabled);
    } else {
      const toggled = updatedSubtasks.find((s) => s.id === subtaskId);
      if (toggled?.completedAt) playCheckSfx(preferences.sfxEnabled);
      else playUncheckSfx(preferences.sfxEnabled);
    }
    if (user) void upsertCloudTask(user.id, updated);
  };

  const handleAddSubtask = (task: ChecklistTask, title: string) => {
    const clean = title.trim();
    if (!clean) return;
    const timestamp = new Date().toISOString();
    const updated: ChecklistTask = {
      ...task,
      subtasks: [...task.subtasks, { id: createId(), title: clean, completedAt: null }],
      // Adding a fresh unchecked subtask unchecks parent completion
      lastCompletedAt: null,
      updatedAt: timestamp,
    };
    setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
    if (user) void upsertCloudTask(user.id, updated);
  };

  const handleDeleteSubtask = (task: ChecklistTask, subtaskId: string) => {
    const timestamp = new Date().toISOString();
    const nextSubs = task.subtasks.filter((s) => s.id !== subtaskId);
    const allDone =
      nextSubs.length > 0 &&
      nextSubs.every((s) => isSubtaskCompleted(s, task, now, preferences.resetHourUtc));
    const updated: ChecklistTask = {
      ...task,
      subtasks: nextSubs,
      lastCompletedAt: nextSubs.length > 0 ? (allDone ? task.lastCompletedAt ?? timestamp : null) : task.lastCompletedAt,
      updatedAt: timestamp,
    };
    setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
    if (user) void upsertCloudTask(user.id, updated);
  };

  const handleTogglePin = (taskId: string) => {
    const existing = tasks.find((t) => t.id === taskId);
    if (!existing) return;
    const updated: ChecklistTask = {
      ...existing,
      pinned: !existing.pinned,
      updatedAt: new Date().toISOString(),
    };
    setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
    if (user) void upsertCloudTask(user.id, updated);
  };

  const handleSaveTask = (draft: {
    id?: string;
    title: string;
    subtext: string;
    category: string;
    resetType: ResetType;
    resetConfig: ResetConfig;
    pinned?: boolean;
    targetCount?: number;
    subtasks?: Subtask[];
  }) => {
    const timestamp = new Date().toISOString();
    const targetCount = Math.max(1, Math.floor(draft.targetCount ?? 1));

    if (draft.id) {
      const existing = tasks.find((t) => t.id === draft.id);
      if (!existing) return;
      const clampedCount = Math.min(existing.currentCount, targetCount);
      const updated: ChecklistTask = {
        ...existing,
        title: draft.title,
        subtext: draft.subtext,
        category: draft.category,
        resetType: draft.resetType,
        resetConfig: draft.resetConfig,
        pinned: draft.pinned ?? existing.pinned,
        targetCount,
        currentCount: clampedCount,
        subtasks: draft.subtasks ?? existing.subtasks,
        updatedAt: timestamp,
      };
      setTasks((prev) => prev.map((t) => (t.id === existing.id ? updated : t)));
      if (user) void upsertCloudTask(user.id, updated);
    } else {
      const maxOrder = tasks.reduce((max, t) => Math.max(max, t.sortOrder), -1);
      const created: ChecklistTask = {
        id: createId(),
        title: draft.title,
        subtext: draft.subtext,
        category: draft.category,
        resetType: draft.resetType,
        resetConfig: draft.resetConfig,
        lastCompletedAt: null,
        sortOrder: maxOrder + 1,
        archived: false,
        pinned: Boolean(draft.pinned),
        targetCount,
        currentCount: 0,
        countUpdatedAt: null,
        subtasks: draft.subtasks ?? [],
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      setTasks((prev) => [...prev, created]);
      if (user) void upsertCloudTask(user.id, created);
    }
  };

  const handleDeleteTask = (taskId: string) => {
    const deleted = tasks.find((t) => t.id === taskId);
    if (!deleted) return;
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    if (user) void deleteCloudTask(user.id, taskId);

    showToast(`Deleted "${deleted.title}"`, () => {
      setTasks((prev) => [...prev, deleted]);
      if (user) void upsertCloudTask(user.id, deleted);
      dismissToast();
    });
  };

  const handleArchiveTask = (taskId: string, archived: boolean) => {
    const existing = tasks.find((t) => t.id === taskId);
    if (!existing) return;
    const updated: ChecklistTask = {
      ...existing,
      archived,
      updatedAt: new Date().toISOString(),
    };
    setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
    if (user) void upsertCloudTask(user.id, updated);
    showToast(archived ? `Archived "${existing.title}"` : `Restored "${existing.title}"`, () => {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? existing : t)));
      if (user) void upsertCloudTask(user.id, existing);
      dismissToast();
    });
  };

  const handleMoveTask = (
    draggedId: string,
    targetId: string | null,
    position: 'before' | 'after' | 'end',
    patch?: { resetType?: ResetType; category?: string }
  ) => {
    const dragged = tasks.find((t) => t.id === draggedId);
    if (!dragged) return;
    if (targetId === draggedId && !patch) return;

    const timestamp = new Date().toISOString();
    const nextResetConfig: ResetConfig =
      patch?.resetType && patch.resetType !== dragged.resetType
        ? patch.resetType === 'weekly' || patch.resetType === 'biweekly'
          ? { dayOfWeek: dragged.resetConfig.dayOfWeek ?? 0 }
          : patch.resetType === 'monthly'
            ? { dayOfMonth: dragged.resetConfig.dayOfMonth ?? 1 }
            : patch.resetType === 'interval'
              ? { intervalHours: dragged.resetConfig.intervalHours ?? 24 }
              : {}
        : dragged.resetConfig;

    const updatedDragged: ChecklistTask = {
      ...dragged,
      resetType: patch?.resetType ?? dragged.resetType,
      resetConfig: nextResetConfig,
      category: patch?.category ?? dragged.category,
      updatedAt: timestamp,
    };

    const sortedActive = [...tasks]
      .filter((t) => !t.archived && t.id !== draggedId)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    if (targetId && position !== 'end') {
      const targetIdx = sortedActive.findIndex((t) => t.id === targetId);
      if (targetIdx >= 0) {
        const insertIdx = position === 'after' ? targetIdx + 1 : targetIdx;
        sortedActive.splice(insertIdx, 0, updatedDragged);
      } else {
        sortedActive.push(updatedDragged);
      }
    } else {
      sortedActive.push(updatedDragged);
    }

    const reindexed = sortedActive.map((t, i) => ({
      ...t,
      sortOrder: i,
    }));
    const byId = new Map(reindexed.map((t) => [t.id, t]));
    setTasks((prev) => prev.map((t) => byId.get(t.id) ?? t));
    if (user) void upsertCloudTasksBulk(user.id, reindexed);
  };

  const handleReorderTask = (taskId: string, direction: 'up' | 'down') => {
    const sorted = [...tasks].filter((t) => !t.archived).sort((a, b) => a.sortOrder - b.sortOrder);
    const idx = sorted.findIndex((t) => t.id === taskId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return;

    [sorted[idx], sorted[swapIdx]] = [sorted[swapIdx], sorted[idx]];
    const reindexed = sorted.map((t, i) => ({
      ...t,
      sortOrder: i,
      updatedAt: new Date().toISOString(),
    }));

    const byId = new Map(reindexed.map((t) => [t.id, t]));
    setTasks((prev) => prev.map((t) => byId.get(t.id) ?? t));
    if (user) void upsertCloudTasksBulk(user.id, reindexed);
  };

  const handleResetFiltered = (taskIds: string[], label = 'tasks') => {
    const idSet = new Set(taskIds);
    const previousSnapshots = tasks.filter((t) => idSet.has(t.id));
    if (previousSnapshots.length === 0) return;
    const timestamp = new Date().toISOString();
    const updatedList: ChecklistTask[] = [];
    setTasks((prev) =>
      prev.map((t) => {
        if (!idSet.has(t.id)) return t;
        const u: ChecklistTask = {
          ...t,
          lastCompletedAt: null,
          currentCount: 0,
          countUpdatedAt: null,
          subtasks: t.subtasks.map((s) => ({ ...s, completedAt: null })),
          updatedAt: timestamp,
        };
        updatedList.push(u);
        return u;
      })
    );
    if (user && updatedList.length > 0) void upsertCloudTasksBulk(user.id, updatedList);
    showToast(`Unchecked ${updatedList.length} ${label}`, () => {
      const prevMap = new Map(previousSnapshots.map((t) => [t.id, t]));
      setTasks((prev) => prev.map((t) => prevMap.get(t.id) ?? t));
      if (user) void upsertCloudTasksBulk(user.id, previousSnapshots);
      dismissToast();
    });
  };

  const handleImportStarters = () => {
    const maxOrder = tasks.reduce((max, t) => Math.max(max, t.sortOrder), -1);
    const starters = createStarterTasks().map((t, i) => ({
      ...t,
      sortOrder: maxOrder + 1 + i,
    }));
    setTasks((prev) => [...prev, ...starters]);
    if (user) void upsertCloudTasksBulk(user.id, starters);
  };

  // ---------- Inventory Handlers ----------

  const recordSnapshot = (itemId: string, price: number, source: PriceSource) => {
    const snapshot: PriceSnapshot = {
      id: createId(),
      itemId,
      price,
      source,
      recordedAt: new Date().toISOString(),
    };
    setHistory((prev) => [...prev, snapshot]);
    if (user) void insertCloudPriceSnapshot(user.id, snapshot);
  };

  const handleSaveItem = (draft: {
    id?: string;
    name: string;
    world: string;
    itemId: number | null;
    iconUrl: string | null;
    category: ItemCategory;
    quantity: number;
    currentPrice: number;
    buyPrice: number | null;
    targetPrice: number | null;
    notes: string;
    externalUrl: string | null;
    priceSource: PriceSource;
  }) => {
    const timestamp = new Date().toISOString();
    if (draft.id) {
      const existing = items.find((i) => i.id === draft.id);
      if (!existing) return;
      const priceChanged = existing.currentPrice !== draft.currentPrice;
      const updated: InventoryItem = {
        ...existing,
        ...draft,
        priceSource: priceChanged ? draft.priceSource : existing.priceSource,
        priceUpdatedAt: priceChanged ? timestamp : existing.priceUpdatedAt,
        updatedAt: timestamp,
      };
      setItems((prev) => prev.map((i) => (i.id === existing.id ? updated : i)));
      if (user) void upsertCloudItem(user.id, updated);
      if (priceChanged) recordSnapshot(updated.id, updated.currentPrice, draft.priceSource);
    } else {
      const created: InventoryItem = {
        id: createId(),
        ...draft,
        priceUpdatedAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      setItems((prev) => [...prev, created]);
      if (user) void upsertCloudItem(user.id, created);
      if (created.currentPrice > 0) recordSnapshot(created.id, created.currentPrice, draft.priceSource);
    }
  };

  const handleQuickPriceUpdate = (
    itemId: string,
    newPrice: number,
    source: PriceSource = 'manual'
  ) => {
    const existing = items.find((i) => i.id === itemId);
    if (!existing) return;
    const timestamp = new Date().toISOString();
    const updated: InventoryItem = {
      ...existing,
      currentPrice: newPrice,
      priceSource: source,
      priceUpdatedAt: timestamp,
      updatedAt: timestamp,
    };
    setItems((prev) => prev.map((i) => (i.id === itemId ? updated : i)));
    if (user) void upsertCloudItem(user.id, updated);
    recordSnapshot(itemId, newPrice, source);
  };

  const handleQuickQtyUpdate = (itemId: string, newQty: number) => {
    const existing = items.find((i) => i.id === itemId);
    if (!existing) return;
    const updated: InventoryItem = {
      ...existing,
      quantity: newQty,
      updatedAt: new Date().toISOString(),
    };
    setItems((prev) => prev.map((i) => (i.id === itemId ? updated : i)));
    if (user) void upsertCloudItem(user.id, updated);
  };

  const handleDeleteItem = (itemId: string) => {
    setItems((prev) => prev.filter((i) => i.id !== itemId));
    setHistory((prev) => prev.filter((h) => h.itemId !== itemId));
    if (user) void deleteCloudItem(user.id, itemId);
  };

  const handleSyncCozyMarket = async () => {
    if (items.length === 0) return;
    setIsSyncing(true);
    setSyncStatus(null);
    try {
      const res = await syncCozyMarketPrices(
        items.map((i) => ({ name: i.name, gameId: i.itemId })),
        preferences.defaultWorld
      );
      if (res.error) {
        setSyncStatus(`Cozy Markets notice: ${res.error}`);
        return;
      }
      if (!res.configured && res.prices.length === 0) {
        setSyncStatus(
          res.message ||
            'Cozy Markets API key is not configured yet. Use the Cozy quick-links or click any price to update manually.'
        );
        return;
      }

      const byGameId = new Map<number, (typeof res.prices)[number]>();
      const byName = new Map<string, (typeof res.prices)[number]>();
      for (const p of res.prices) {
        if (typeof p.game_id === 'number') byGameId.set(p.game_id, p);
        byName.set(p.item_name.trim().toLowerCase(), p);
      }

      let updatedCount = 0;
      const timestamp = new Date().toISOString();
      const updatedItemsList: InventoryItem[] = [];
      const newSnapshots: PriceSnapshot[] = [];

      for (const item of items) {
        const hit =
          (typeof item.itemId === 'number' ? byGameId.get(item.itemId) : undefined) ??
          byName.get(item.name.trim().toLowerCase());
        if (hit && typeof hit.usual_price === 'number') {
          const nextItem: InventoryItem = {
            ...item,
            itemId: item.itemId ?? hit.game_id ?? null,
            iconUrl: item.iconUrl ?? hit.icon_url ?? null,
            externalUrl: item.externalUrl ?? hit.external_url ?? null,
            currentPrice: hit.usual_price,
            priceSource: 'cozy_market',
            priceUpdatedAt: hit.fetched_at || timestamp,
            updatedAt: timestamp,
          };
          updatedItemsList.push(nextItem);
          newSnapshots.push({
            id: createId(),
            itemId: item.id,
            price: hit.usual_price,
            source: 'cozy_market',
            recordedAt: timestamp,
          });
          updatedCount += 1;
        }
      }

      if (updatedItemsList.length > 0) {
        const byId = new Map(updatedItemsList.map((i) => [i.id, i]));
        setItems((prev) => prev.map((i) => byId.get(i.id) ?? i));
        setHistory((prev) => [...prev, ...newSnapshots]);
        if (user) {
          for (const updated of updatedItemsList) {
            void upsertCloudItem(user.id, updated);
          }
          for (const snap of newSnapshots) {
            void insertCloudPriceSnapshot(user.id, snap);
          }
        }
      }

      const freshNote = res.source_updated_at
        ? ` (market snapshot ${new Date(res.source_updated_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })})`
        : '';

      setSyncStatus(
        updatedCount > 0
          ? `Updated ${updatedCount} item${updatedCount === 1 ? '' : 's'} with Prices from Cozy Markets (${preferences.defaultWorld})${freshNote}.`
          : `Synced with Cozy Markets (${preferences.defaultWorld}) — no matching prices found for current item names.`
      );
    } catch (err) {
      setSyncStatus(
        `Sync failed: ${err instanceof Error ? err.message : 'Edge Function unreachable'}`
      );
    } finally {
      setIsSyncing(false);
    }
  };

  // ---------- Preferences & Auth ----------

  const handleUpdatePreferences = (patch: Partial<UserPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      if (user) void upsertCloudPreferences(user.id, next);
      return next;
    });
  };

  const handleSignInOAuth = async (provider: 'discord' | 'google') => {
    if (!supabase) return;
    const redirectTo = `${window.location.origin}${window.location.pathname}`;
    await supabase.auth.signInWithOAuth({ provider, options: { redirectTo } });
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSettingsOpen(false);
  };

  const handleMigrateGuest = async () => {
    if (!user) return;
    setIsMigrating(true);
    try {
      const guest = loadGuestData();
      await migrateGuestBundleToCloud(user.id, guest);
      clearGuestData();
      const refreshed = await fetchCloudData(user.id);
      setTasks(refreshed.tasks);
      setItems(refreshed.items);
      setHistory(refreshed.history);
      setPreferences(refreshed.preferences);
      setCanMigrateGuest(false);
      setSyncStatus('Local guest data migrated to your account!');
    } catch (err) {
      setSyncStatus(
        `Migration failed: ${err instanceof Error ? err.message : 'Please try again'}`
      );
    } finally {
      setIsMigrating(false);
    }
  };

  const handleResetGuestData = () => {
    const starterInv = createStarterInventory(DEFAULT_PREFERENCES.defaultWorld);
    setTasks(createStarterTasks());
    setItems(starterInv.items);
    setHistory(starterInv.history);
    setPreferences({ ...DEFAULT_PREFERENCES });
  };

  return (
    <div className="min-h-screen relative flex flex-col">
      <MapleLeavesCanvas
        enabled={preferences.leavesEnabled}
        dark={preferences.theme === 'dark'}
      />

      {/* Header */}
      <header
        className="sticky top-0 z-30 backdrop-blur-md"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-page) 82%, transparent)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shadow-sm shrink-0"
              style={{
                background: 'linear-gradient(135deg, #f97316, #f59e0b)',
                color: '#ffffff',
              }}
            >
              <Leaf className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-base sm:text-lg leading-tight truncate">
                Maple Classic Multi Tool
              </h1>
              <div className="text-[11px] flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                <span className="uppercase tracking-wider font-semibold" style={{ color: 'var(--accent-gold)' }}>
                  {preferences.defaultWorld}
                </span>
                <span>·</span>
                <span className="tabular-nums">
                  {now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold surface-subtle flex items-center gap-1.5 cursor-pointer hover:opacity-90"
            >
              <Cloud
                className="w-3.5 h-3.5"
                style={{
                  color: user
                    ? 'var(--accent-leaf)'
                    : isSupabaseConfigured
                      ? 'var(--accent-gold)'
                      : 'var(--text-muted)',
                }}
              />
              <span className="hidden sm:inline">
                {user ? 'Synced' : 'Guest Mode'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open settings"
              className="p-2 rounded-xl surface-subtle cursor-pointer hover:opacity-90"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pb-2.5 flex items-center gap-2 overflow-x-auto">
          {(
            [
              { id: 'checklist', label: 'Checklist', icon: CheckSquare },
              { id: 'inventory', label: 'Inventory Tracker', icon: Coins },
              { id: 'tools', label: 'More Tools', icon: Wrench },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className="px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'var(--accent-maple)' : 'var(--bg-surface-alt)',
                  color: active ? '#ffffff' : 'var(--text-secondary)',
                }}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6">
        {loadingCloud ? (
          <div className="surface-card rounded-2xl p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            Loading your cloud data...
          </div>
        ) : activeTab === 'checklist' ? (
          <ChecklistView
            tasks={tasks}
            now={now}
            resetHourUtc={preferences.resetHourUtc}
            onToggleComplete={handleToggleComplete}
            onUpdateCount={handleUpdateTaskCount}
            onToggleSubtask={handleToggleSubtask}
            onAddSubtask={handleAddSubtask}
            onDeleteSubtask={handleDeleteSubtask}
            onTogglePin={handleTogglePin}
            onSaveTask={handleSaveTask}
            onDeleteTask={handleDeleteTask}
            onArchiveTask={handleArchiveTask}
            onMoveTask={handleMoveTask}
            onReorderTask={handleReorderTask}
            onResetFiltered={handleResetFiltered}
            onImportStarters={handleImportStarters}
          />
        ) : activeTab === 'inventory' ? (
          <InventoryView
            items={items}
            history={history}
            defaultWorld={preferences.defaultWorld}
            staleDays={preferences.staleDays}
            syncStatus={syncStatus}
            isSyncing={isSyncing}
            onSaveItem={handleSaveItem}
            onQuickPriceUpdate={handleQuickPriceUpdate}
            onQuickQtyUpdate={handleQuickQtyUpdate}
            onDeleteItem={handleDeleteItem}
            onSyncCozyMarket={() => void handleSyncCozyMarket()}
          />
        ) : (
          <FutureToolsView />
        )}
      </main>

      {/* Footer */}
      <footer
        className="relative z-10 mt-auto py-4 px-4 sm:px-6 text-xs"
        style={{
          borderTop: '1px solid var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>
            Built by{' '}
            <a
              href="https://ricenric.github.io"
              className="underline hover:opacity-80"
              style={{ color: 'var(--accent-maple)' }}
            >
              Ricenric
            </a>
            {' · '}
            <a
              href="https://cozy.markets"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:opacity-80"
              style={{ color: 'var(--accent-gold)' }}
            >
              Prices from Cozy Markets
            </a>
          </span>
          <span>
            Daily reset: {String(preferences.resetHourUtc).padStart(2, '0')}:00 UTC · Windia companion
          </span>
        </div>
      </footer>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        user={user}
        preferences={preferences}
        canMigrateGuest={canMigrateGuest}
        isMigrating={isMigrating}
        onUpdatePreferences={handleUpdatePreferences}
        onSignInOAuth={(p) => void handleSignInOAuth(p)}
        onSignOut={() => void handleSignOut()}
        onMigrateGuest={() => void handleMigrateGuest()}
        onResetGuestData={handleResetGuestData}
      />

      {/* Undo Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 surface-card rounded-2xl px-4 py-3 flex items-center gap-3 animate-panel"
          style={{ borderColor: 'var(--border-strong)' }}
        >
          <span className="text-sm font-medium">{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              onClick={toast.onUndo}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-maple-soft)',
                color: 'var(--accent-maple)',
              }}
            >
              <Undo2 className="w-3.5 h-3.5" />
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="p-0.5 rounded cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
