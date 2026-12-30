import { describe, expect, it } from 'vitest';
import {
  formatCountdown,
  getCustomScheduleBadge,
  getEffectiveTaskCount,
  getLatestDailyBoundary,
  getMsUntilNextReset,
  getResetWindow,
  isResetUrgent,
  isSubtaskCompleted,
  isTaskCompleted,
} from './resets';

describe('reset engine (00:00 UTC anchored, DST-safe)', () => {
  it('computes daily boundary at 00:00 UTC before and after midnight', () => {
    const before = new Date('2026-07-15T23:59:59Z'); // 7:59 PM EDT
    const after = new Date('2026-07-16T00:00:01Z'); // 8:00 PM EDT

    expect(new Date(getLatestDailyBoundary(before, 0)).toISOString()).toBe('2026-07-15T00:00:00.000Z');
    expect(new Date(getLatestDailyBoundary(after, 0)).toISOString()).toBe('2026-07-16T00:00:00.000Z');
  });

  it('automatically resets daily tasks across 00:00 UTC in both summer and winter', () => {
    const task = {
      resetType: 'daily' as const,
      resetConfig: {},
      lastCompletedAt: '2026-12-29T23:30:00.000Z', // 6:30 PM EST
    };

    expect(isTaskCompleted(task, new Date('2026-12-29T23:59:00Z'), 0)).toBe(true);
    expect(isTaskCompleted(task, new Date('2026-12-30T00:00:00Z'), 0)).toBe(false);
  });

  it('handles weekly reset for a configurable weekday (Sunday 00:00 UTC default)', () => {
    // 2026-12-27 is Sunday, 2026-12-30 is Wednesday
    const wednesday = new Date('2026-12-30T05:00:00Z');
    const sunWindow = getResetWindow('weekly', { dayOfWeek: 0 }, wednesday, 0);
    expect(new Date(sunWindow.lastBoundaryMs!).toISOString()).toBe('2026-12-27T00:00:00.000Z');
    expect(new Date(sunWindow.nextBoundaryMs!).toISOString()).toBe('2027-01-03T00:00:00.000Z');

    const completedBeforeSunday = {
      resetType: 'weekly' as const,
      resetConfig: { dayOfWeek: 0 },
      lastCompletedAt: '2026-12-26T22:00:00.000Z',
    };
    const completedOnMonday = {
      resetType: 'weekly' as const,
      resetConfig: { dayOfWeek: 0 },
      lastCompletedAt: '2026-12-28T03:00:00.000Z',
    };
    expect(isTaskCompleted(completedBeforeSunday, wednesday, 0)).toBe(false);
    expect(isTaskCompleted(completedOnMonday, wednesday, 0)).toBe(true);
  });

  it('handles biweekly 14-day windows from anchor', () => {
    const anchor = '2026-01-04T00:00:00.000Z';
    const check = new Date('2026-01-20T12:00:00Z'); // 16.5 days later => second window started Jan 18
    const win = getResetWindow('biweekly', { anchorIso: anchor }, check, 0);
    expect(new Date(win.lastBoundaryMs!).toISOString()).toBe('2026-01-18T00:00:00.000Z');
    expect(new Date(win.nextBoundaryMs!).toISOString()).toBe('2026-02-01T00:00:00.000Z');
  });

  it('handles monthly reset on configurable day-of-month', () => {
    const beforeReset = new Date('2026-05-04T10:00:00Z');
    const win = getResetWindow('monthly', { dayOfMonth: 5 }, beforeReset, 0);
    expect(new Date(win.lastBoundaryMs!).toISOString()).toBe('2026-04-05T00:00:00.000Z');
    expect(new Date(win.nextBoundaryMs!).toISOString()).toBe('2026-05-05T00:00:00.000Z');
  });

  it('handles custom interval cooldowns relative to completion time', () => {
    const task = {
      resetType: 'interval' as const,
      resetConfig: { intervalHours: 12 },
      lastCompletedAt: '2026-12-30T00:00:00.000Z',
    };
    expect(isTaskCompleted(task, new Date('2026-12-30T11:59:59Z'), 0)).toBe(true);
    expect(getMsUntilNextReset(task, new Date('2026-12-30T06:00:00Z'), 0)).toBe(6 * 3600 * 1000);
    expect(isTaskCompleted(task, new Date('2026-12-30T12:00:01Z'), 0)).toBe(false);
    expect(getMsUntilNextReset(task, new Date('2026-12-30T12:00:01Z'), 0)).toBeNull();
  });

  it('keeps one-off goals permanently checked', () => {
    const task = {
      resetType: 'once' as const,
      resetConfig: {},
      lastCompletedAt: '2026-01-01T00:00:00.000Z',
    };
    expect(isTaskCompleted(task, new Date('2028-01-01T00:00:00Z'), 0)).toBe(true);
    expect(getMsUntilNextReset(task, new Date('2028-01-01T00:00:00Z'), 0)).toBeNull();
  });

  it('formats countdown durations cleanly', () => {
    expect(formatCountdown(null)).toBe('—');
    expect(formatCountdown(0)).toBe('Resetting...');
    expect(formatCountdown(2 * 86400_000 + 5 * 3600_000)).toBe('2d 5h');
    expect(formatCountdown(3 * 3600_000 + 14 * 60_000)).toBe('3h 14m');
    expect(formatCountdown(9 * 60_000 + 7_000)).toBe('9m 07s');
  });

  it('tracks partial counter progress and resets it after boundary', () => {
    const task = {
      resetType: 'daily' as const,
      resetConfig: {},
      lastCompletedAt: null,
      targetCount: 3,
      currentCount: 2,
      countUpdatedAt: '2026-12-29T22:00:00.000Z',
    };
    expect(getEffectiveTaskCount(task, new Date('2026-12-29T23:59:00Z'), 0)).toBe(2);
    expect(getEffectiveTaskCount(task, new Date('2026-12-30T00:00:01Z'), 0)).toBe(0);

    const doneTask = { ...task, lastCompletedAt: '2026-12-29T23:00:00.000Z' };
    expect(getEffectiveTaskCount(doneTask, new Date('2026-12-29T23:59:00Z'), 0)).toBe(3);
    expect(getEffectiveTaskCount(doneTask, new Date('2026-12-30T00:00:01Z'), 0)).toBe(0);
  });

  it('flags urgent reset windows appropriately', () => {
    expect(isResetUrgent('daily', 2 * 3600_000)).toBe(true);
    expect(isResetUrgent('daily', 5 * 3600_000)).toBe(false);
    expect(isResetUrgent('weekly', 12 * 3600_000)).toBe(true);
    expect(isResetUrgent('weekly', 36 * 3600_000)).toBe(false);
    expect(isResetUrgent('once', 1000)).toBe(false);
  });

  it('tracks subtask completion inside parent reset window and custom weekday badges', () => {
    const weeklyThu = { resetType: 'weekly' as const, resetConfig: { dayOfWeek: 4 } };
    expect(getCustomScheduleBadge(weeklyThu)).toBe('Thu');
    expect(getCustomScheduleBadge({ resetType: 'weekly', resetConfig: { dayOfWeek: 0 } })).toBeNull();
    expect(getCustomScheduleBadge({ resetType: 'monthly', resetConfig: { dayOfMonth: 15 } })).toBe('Day 15');
    expect(getCustomScheduleBadge({ resetType: 'monthly', resetConfig: { dayOfMonth: 1 } })).toBeNull();

    const dailyParent = { resetType: 'daily' as const, resetConfig: {} };
    const sub = { completedAt: '2026-12-29T23:00:00.000Z' };
    expect(isSubtaskCompleted(sub, dailyParent, new Date('2026-12-29T23:55:00Z'), 0)).toBe(true);
    expect(isSubtaskCompleted(sub, dailyParent, new Date('2026-12-30T00:05:00Z'), 0)).toBe(false);
  });
});
