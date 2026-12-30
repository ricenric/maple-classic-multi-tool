import type { ChecklistTask, ResetConfig, ResetType } from '../types';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

/** Default Sunday 00:00 UTC anchor for biweekly tasks */
const DEFAULT_BIWEEKLY_ANCHOR_MS = Date.UTC(2026, 0, 4, 0, 0, 0, 0);

function getEffectiveHour(config: ResetConfig, defaultResetHourUtc: number): number {
  const hour = config.resetHourUtc ?? defaultResetHourUtc;
  return Math.max(0, Math.min(23, Math.floor(hour)));
}

/**
 * Returns the most recent daily reset boundary at or before `now`.
 * Anchored in UTC so Daylight Saving Time never breaks countdowns:
 * 00:00 UTC = 8:00 PM EDT (summer) / 7:00 PM EST (winter).
 */
export function getLatestDailyBoundary(now: Date, resetHourUtc = 0): number {
  const candidate = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    resetHourUtc,
    0,
    0,
    0
  );
  return now.getTime() >= candidate ? candidate : candidate - DAY_MS;
}

/**
 * Returns the most recent reset boundary (UTC ms) at or before `now`,
 * or `null` for `once` and `interval` tasks (which are relative to completion).
 */
export function getResetWindow(
  resetType: ResetType,
  config: ResetConfig,
  now: Date,
  defaultResetHourUtc = 0
): { lastBoundaryMs: number | null; nextBoundaryMs: number | null } {
  const nowMs = now.getTime();
  const hour = getEffectiveHour(config, defaultResetHourUtc);

  if (resetType === 'once' || resetType === 'interval') {
    return { lastBoundaryMs: null, nextBoundaryMs: null };
  }

  if (resetType === 'daily') {
    const last = getLatestDailyBoundary(now, hour);
    return { lastBoundaryMs: last, nextBoundaryMs: last + DAY_MS };
  }

  if (resetType === 'weekly') {
    const targetDay = config.dayOfWeek ?? 0; // Sunday 00:00 UTC default
    const dailyBase = getLatestDailyBoundary(now, hour);
    const currentDay = new Date(dailyBase).getUTCDay();
    const daysBack = (currentDay - targetDay + 7) % 7;
    const last = dailyBase - daysBack * DAY_MS;
    return { lastBoundaryMs: last, nextBoundaryMs: last + WEEK_MS };
  }

  if (resetType === 'biweekly') {
    const periodMs = 14 * DAY_MS;
    const parsedAnchor = config.anchorIso ? Date.parse(config.anchorIso) : NaN;
    const anchorMs = Number.isFinite(parsedAnchor) ? parsedAnchor : DEFAULT_BIWEEKLY_ANCHOR_MS;
    const diff = nowMs - anchorMs;
    const periodsPassed = Math.floor(diff / periodMs);
    const last = anchorMs + periodsPassed * periodMs;
    return { lastBoundaryMs: last, nextBoundaryMs: last + periodMs };
  }

  // monthly
  const dayOfMonth = Math.max(1, Math.min(28, Math.floor(config.dayOfMonth ?? 1)));
  const thisMonthCandidate = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    dayOfMonth,
    hour,
    0,
    0,
    0
  );

  if (nowMs >= thisMonthCandidate) {
    const nextMonth = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() + 1,
      dayOfMonth,
      hour,
      0,
      0,
      0
    );
    return { lastBoundaryMs: thisMonthCandidate, nextBoundaryMs: nextMonth };
  } else {
    const prevMonth = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() - 1,
      dayOfMonth,
      hour,
      0,
      0,
      0
    );
    return { lastBoundaryMs: prevMonth, nextBoundaryMs: thisMonthCandidate };
  }
}

/**
 * Computes whether a timestamp falls inside the task's currently active reset window.
 */
export function isTimestampInCurrentWindow(
  iso: string | null,
  resetType: ResetType,
  resetConfig: ResetConfig,
  now: Date,
  defaultResetHourUtc = 0
): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return false;

  if (resetType === 'once') return true;

  if (resetType === 'interval') {
    const hours = Math.max(1, resetConfig.intervalHours ?? 24);
    return now.getTime() < ts + hours * HOUR_MS;
  }

  const { lastBoundaryMs } = getResetWindow(
    resetType,
    resetConfig,
    now,
    defaultResetHourUtc
  );
  if (lastBoundaryMs === null) return false;
  return ts >= lastBoundaryMs;
}

/**
 * Computes whether a task is currently complete for the active reset window.
 */
export function isTaskCompleted(
  task: Pick<ChecklistTask, 'resetType' | 'resetConfig' | 'lastCompletedAt'>,
  now: Date,
  defaultResetHourUtc = 0
): boolean {
  return isTimestampInCurrentWindow(
    task.lastCompletedAt,
    task.resetType,
    task.resetConfig,
    now,
    defaultResetHourUtc
  );
}

/**
 * Returns the effective progress count for a repeatable/counter task in the current reset window.
 * Automatically resets to 0 when a new reset boundary begins, and returns targetCount when completed.
 */
export function getEffectiveTaskCount(
  task: Pick<
    ChecklistTask,
    'resetType' | 'resetConfig' | 'lastCompletedAt' | 'targetCount' | 'currentCount' | 'countUpdatedAt'
  >,
  now: Date,
  defaultResetHourUtc = 0
): number {
  const target = Math.max(1, Math.floor(task.targetCount || 1));
  if (isTaskCompleted(task, now, defaultResetHourUtc)) {
    return target;
  }
  if (target <= 1) return 0;
  const inWindow = isTimestampInCurrentWindow(
    task.countUpdatedAt,
    task.resetType,
    task.resetConfig,
    now,
    defaultResetHourUtc
  );
  if (!inWindow) return 0;
  return Math.max(0, Math.min(target, Math.floor(task.currentCount || 0)));
}

/**
 * Returns true if the given remaining ms should show an urgency indicator.
 */
export function isResetUrgent(resetType: ResetType, msLeft: number | null): boolean {
  if (msLeft === null || msLeft <= 0) return false;
  if (resetType === 'daily') return msLeft <= 3 * HOUR_MS;
  if (resetType === 'weekly') return msLeft <= 24 * HOUR_MS;
  if (resetType === 'biweekly' || resetType === 'monthly') return msLeft <= 48 * HOUR_MS;
  return false;
}

/**
 * Returns true if a subtask is completed within its parent task's active reset window.
 */
export function isSubtaskCompleted(
  subtask: { completedAt: string | null },
  parent: Pick<ChecklistTask, 'resetType' | 'resetConfig'>,
  now: Date,
  defaultResetHourUtc = 0
): boolean {
  return isTimestampInCurrentWindow(
    subtask.completedAt,
    parent.resetType,
    parent.resetConfig,
    now,
    defaultResetHourUtc
  );
}

/**
 * Returns a short badge label only when a task uses a non-default reset schedule
 * inside a grouped view (e.g., Thursday weekly task when default is Sunday, or Day 15 monthly).
 */
export function getCustomScheduleBadge(
  task: Pick<ChecklistTask, 'resetType' | 'resetConfig'>
): string | null {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  if ((task.resetType === 'weekly' || task.resetType === 'biweekly') && (task.resetConfig.dayOfWeek ?? 0) !== 0) {
    return days[task.resetConfig.dayOfWeek!];
  }
  if (task.resetType === 'monthly' && (task.resetConfig.dayOfMonth ?? 1) !== 1) {
    return `Day ${task.resetConfig.dayOfMonth}`;
  }
  return null;
}

/**
 * Returns milliseconds until a task resets next, or `null` if it's a one-off or ready interval task.
 */
export function getMsUntilNextReset(
  task: Pick<ChecklistTask, 'resetType' | 'resetConfig' | 'lastCompletedAt'>,
  now: Date,
  defaultResetHourUtc = 0
): number | null {
  if (task.resetType === 'once') return null;

  if (task.resetType === 'interval') {
    if (!task.lastCompletedAt) return null;
    const completedMs = Date.parse(task.lastCompletedAt);
    if (!Number.isFinite(completedMs)) return null;
    const hours = Math.max(1, task.resetConfig.intervalHours ?? 24);
    const remaining = completedMs + hours * HOUR_MS - now.getTime();
    return remaining > 0 ? remaining : null;
  }

  const { nextBoundaryMs } = getResetWindow(
    task.resetType,
    task.resetConfig,
    now,
    defaultResetHourUtc
  );
  if (nextBoundaryMs === null) return null;
  return Math.max(0, nextBoundaryMs - now.getTime());
}

export function formatCountdown(ms: number | null): string {
  if (ms === null) return '—';
  if (ms <= 0) return 'Resetting...';

  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

export function formatResetLabel(task: Pick<ChecklistTask, 'resetType' | 'resetConfig'>): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  switch (task.resetType) {
    case 'daily':
      return 'Daily';
    case 'weekly':
      return `Weekly · ${days[task.resetConfig.dayOfWeek ?? 0]}`;
    case 'biweekly':
      return 'Bi-weekly';
    case 'monthly':
      return `Monthly · Day ${task.resetConfig.dayOfMonth ?? 1}`;
    case 'interval': {
      const h = task.resetConfig.intervalHours ?? 24;
      return h % 24 === 0 ? `Every ${h / 24}d` : `Every ${h}h`;
    }
    case 'once':
      return 'One-off';
  }
}

export function formatLocalResetTime(resetHourUtc = 0): string {
  const now = new Date();
  const sample = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), resetHourUtc, 0, 0));
  return sample.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
