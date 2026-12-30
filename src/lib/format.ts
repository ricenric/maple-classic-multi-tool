import type { InventoryItem } from '../types';

export function formatMesos(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Math.round(value).toLocaleString('en-US');
}

/**
 * Parses numeric meso input including shorthand suffixes like "2.5m", "250k", or "1.2b".
 * Returns null if blank or invalid.
 */
export function parseMesoInput(raw: string): number | null {
  const cleaned = raw.replace(/[,_\s]/g, '').trim().toLowerCase();
  if (!cleaned) return null;
  const match = cleaned.match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num < 0) return null;
  const mult =
    match[2] === 'b'
      ? 1_000_000_000
      : match[2] === 'm'
        ? 1_000_000
        : match[2] === 'k'
          ? 1_000
          : 1;
  return Math.round(num * mult);
}

export function formatMesosCompact(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${Math.round(abs)}`;
}

export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'never';
  const diff = Math.max(0, nowMs - ts);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function isPriceStale(iso: string, staleDays: number, nowMs = Date.now()): boolean {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return true;
  return nowMs - ts > staleDays * 24 * 60 * 60 * 1000;
}

export function calculateInventorySummary(items: InventoryItem[]): {
  totalValue: number;
  totalCostBasis: number;
  unrealizedPnl: number;
  hasCostBasis: boolean;
  totalUnits: number;
} {
  let totalValue = 0;
  let totalCostBasis = 0;
  let hasCostBasis = false;
  let totalUnits = 0;

  for (const item of items) {
    const qty = Math.max(0, item.quantity);
    totalUnits += qty;
    totalValue += qty * Math.max(0, item.currentPrice);
    if (item.buyPrice !== null && item.buyPrice >= 0) {
      hasCostBasis = true;
      totalCostBasis += qty * item.buyPrice;
    } else {
      totalCostBasis += qty * Math.max(0, item.currentPrice);
    }
  }

  return {
    totalValue,
    totalCostBasis,
    unrealizedPnl: hasCostBasis ? totalValue - totalCostBasis : 0,
    hasCostBasis,
    totalUnits,
  };
}

export function getMarketLinks(itemName: string, world = 'windia') {
  const q = encodeURIComponent(itemName.trim());
  const w = encodeURIComponent(world.trim().toLowerCase());
  return {
    cozyMarket: `https://cozy.markets/?q=${q}&world=${w}`,
    niaMeow: `https://meowdb.com/db/maplestory-classic/items/?q=${q}`,
    mesoWatch: `https://mesos.watch/?q=${q}`,
  };
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildInventoryCsv(items: InventoryItem[]): string {
  const header = [
    'Name',
    'Category',
    'World',
    'Quantity',
    'Unit Price',
    'Stack Value',
    'Buy Price',
    'Target Price',
    'Source',
    'Updated At',
    'Notes',
  ];
  const rows = items.map((item) => [
    item.name,
    item.category,
    item.world,
    item.quantity,
    item.currentPrice,
    item.quantity * item.currentPrice,
    item.buyPrice ?? '',
    item.targetPrice ?? '',
    item.priceSource,
    item.priceUpdatedAt,
    item.notes,
  ]);
  return [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
