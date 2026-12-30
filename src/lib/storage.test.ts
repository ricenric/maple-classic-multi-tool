import { describe, expect, it } from 'vitest';
import {
  buildInventoryCsv,
  calculateInventorySummary,
  escapeCsvCell,
  formatMesosCompact,
  isPriceStale,
  parseMesoInput,
} from './format';
import type { InventoryItem } from '../types';

const sampleItems: InventoryItem[] = [
  {
    id: '1',
    world: 'windia',
    name: 'Scroll, Gloves ATT 60%',
    itemId: 2040804,
    iconUrl: null,
    category: 'Scroll',
    quantity: 2,
    currentPrice: 2_500_000,
    buyPrice: 2_000_000,
    targetPrice: 3_000_000,
    notes: 'Hold',
    externalUrl: null,
    priceSource: 'manual',
    priceUpdatedAt: '2026-12-29T00:00:00.000Z',
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
  },
  {
    id: '2',
    world: 'windia',
    name: 'Steel Ore',
    itemId: 4010001,
    iconUrl: null,
    category: 'Ore',
    quantity: 100,
    currentPrice: 2_000,
    buyPrice: null,
    targetPrice: null,
    notes: '',
    externalUrl: null,
    priceSource: 'manual',
    priceUpdatedAt: '2026-12-20T00:00:00.000Z',
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
  },
];

describe('inventory format & valuation helpers', () => {
  it('computes total stack value, units, and unrealized P&L', () => {
    const summary = calculateInventorySummary(sampleItems);
    expect(summary.totalValue).toBe(5_200_000);
    expect(summary.unrealizedPnl).toBe(1_000_000);
    expect(summary.hasCostBasis).toBe(true);
    expect(summary.totalUnits).toBe(102);
  });

  it('formats compact meso strings accurately', () => {
    expect(formatMesosCompact(950)).toBe('950');
    expect(formatMesosCompact(12_500)).toBe('12.5K');
    expect(formatMesosCompact(2_450_000)).toBe('2.45M');
    expect(formatMesosCompact(-1_500_000)).toBe('-1.50M');
    expect(formatMesosCompact(1_250_000_000)).toBe('1.25B');
  });

  it('flags stale prices past threshold', () => {
    const now = Date.parse('2026-12-30T00:00:00Z');
    expect(isPriceStale('2026-12-29T00:00:00Z', 3, now)).toBe(false);
    expect(isPriceStale('2026-12-20T00:00:00Z', 3, now)).toBe(true);
  });

  it('escapes CSV cells and generates valid inventory CSV', () => {
    expect(escapeCsvCell('Scroll, "ATT"')).toBe('"Scroll, ""ATT"""');
    const csv = buildInventoryCsv(sampleItems);
    const lines = csv.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('"Scroll, Gloves ATT 60%"');
    expect(lines[1]).toContain('5000000');
  });

  it('parses meso shorthand strings (k/m/b)', () => {
    expect(parseMesoInput('2.5m')).toBe(2_500_000);
    expect(parseMesoInput('250k')).toBe(250_000);
    expect(parseMesoInput('1.2B')).toBe(1_200_000_000);
    expect(parseMesoInput('1,250,000')).toBe(1_250_000);
    expect(parseMesoInput('')).toBeNull();
    expect(parseMesoInput('abc')).toBeNull();
  });
});
