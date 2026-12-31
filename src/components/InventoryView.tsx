import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Coins,
  Download,
  ExternalLink,
  Gem,
  Image as ImageIcon,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Shield,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  ITEM_CATEGORIES,
  type InventoryItem,
  type ItemCategory,
  type PriceSnapshot,
  type PriceSource,
} from '../types';
import {
  buildInventoryCsv,
  calculateInventorySummary,
  downloadFile,
  formatMesos,
  formatMesosCompact,
  formatRelativeTime,
  getMarketLinks,
  isPriceStale,
  parseMesoInput,
} from '../lib/format';
import { searchMapleClassicItems, type ItemLookupResult } from '../lib/itemIcons';
import { PriceSparkline } from './PriceSparkline';

interface InventoryViewProps {
  items: InventoryItem[];
  history: PriceSnapshot[];
  defaultWorld: string;
  staleDays: number;
  syncStatus: string | null;
  isSyncing: boolean;
  onSaveItem: (draft: {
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
  }) => void;
  onQuickPriceUpdate: (itemId: string, newPrice: number, source?: PriceSource) => void;
  onQuickQtyUpdate: (itemId: string, newQty: number) => void;
  onDeleteItem: (itemId: string) => void;
  onSyncCozyMarket: () => void;
}

interface ItemFormState {
  id?: string;
  name: string;
  world: string;
  itemId: number | null;
  iconUrl: string;
  category: ItemCategory;
  quantity: string;
  currentPrice: string;
  buyPrice: string;
  targetPrice: string;
  notes: string;
  externalUrl: string;
}

type SortKey = 'nameAsc' | 'addedAsc' | 'stackDesc' | 'priceDesc' | 'updatedAsc';

const SORT_PREF_KEY = 'maple_asset_sort_v1';

function loadSortPref(): SortKey {
  try {
    const raw = localStorage.getItem(SORT_PREF_KEY);
    if (
      raw === 'nameAsc' ||
      raw === 'addedAsc' ||
      raw === 'stackDesc' ||
      raw === 'priceDesc' ||
      raw === 'updatedAsc'
    ) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'nameAsc';
}

function CategoryFallbackIcon({ category }: { category: ItemCategory }) {
  switch (category) {
    case 'Scroll':
      return <ScrollText className="w-4 h-4" />;
    case 'Equip':
      return <Shield className="w-4 h-4" />;
    case 'Ore':
      return <Gem className="w-4 h-4" />;
    case 'Cash':
      return <Sparkles className="w-4 h-4" />;
    default:
      return <Package className="w-4 h-4" />;
  }
}

function ItemIconSlot({
  name,
  category,
  iconUrl,
  size = 'md',
}: {
  name: string;
  category: ItemCategory;
  iconUrl: string | null;
  size?: 'sm' | 'md';
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [iconUrl]);

  const dim = size === 'sm' ? 'w-7 h-7' : 'w-10 h-10';

  return (
    <div
      className={`${dim} rounded-xl shrink-0 flex items-center justify-center overflow-hidden`}
      style={{
        backgroundColor: 'var(--bg-surface-alt)',
        border: '1px solid var(--border-subtle)',
        color: 'var(--text-muted)',
      }}
    >
      {iconUrl && !failed ? (
        <img
          src={iconUrl}
          alt={name}
          onError={() => setFailed(true)}
          className="max-w-[82%] max-h-[82%] object-contain"
          style={{ imageRendering: 'pixelated' }}
          loading="lazy"
        />
      ) : (
        <CategoryFallbackIcon category={category} />
      )}
    </div>
  );
}

export function InventoryView({
  items,
  history,
  defaultWorld,
  staleDays,
  syncStatus,
  isSyncing,
  onSaveItem,
  onQuickPriceUpdate,
  onQuickQtyUpdate,
  onDeleteItem,
  onSyncCozyMarket,
}: InventoryViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ItemCategory>('all');
  const [sortBy, setSortBy] = useState<SortKey>(() => loadSortPref());
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editingPriceValue, setEditingPriceValue] = useState('');

  // Classic item icon lookup state inside modal
  const [lookupResults, setLookupResults] = useState<ItemLookupResult[]>([]);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [showLookup, setShowLookup] = useState(false);

  const [form, setForm] = useState<ItemFormState>({
    name: '',
    world: defaultWorld,
    itemId: null,
    iconUrl: '',
    category: 'Scroll',
    quantity: '1',
    currentPrice: '',
    buyPrice: '',
    targetPrice: '',
    notes: '',
    externalUrl: '',
  });

  useEffect(() => {
    try {
      localStorage.setItem(SORT_PREF_KEY, sortBy);
    } catch {
      // ignore
    }
  }, [sortBy]);

  // Debounced lookup against free maplestory.io GMS v62 icon API when editing name in modal
  useEffect(() => {
    if (!modalOpen || !showLookup) return;
    const query = form.name.trim();
    if (query.length < 2) {
      setLookupResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setIsLookingUp(true);
      searchMapleClassicItems(query, controller.signal)
        .then((res) => setLookupResults(res))
        .catch(() => {
          if (!controller.signal.aborted) setLookupResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsLookingUp(false);
        });
    }, 320);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [form.name, modalOpen, showLookup]);

  const historyByItem = useMemo(() => {
    const map = new Map<string, PriceSnapshot[]>();
    for (const snap of history) {
      const list = map.get(snap.itemId) ?? [];
      list.push(snap);
      map.set(snap.itemId, list);
    }
    return map;
  }, [history]);

  const summary = useMemo(() => calculateInventorySummary(items), [items]);
  const staleCount = useMemo(
    () => items.filter((item) => isPriceStale(item.priceUpdatedAt, staleDays)).length,
    [items, staleDays]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...items]
      .filter((item) => categoryFilter === 'all' || item.category === categoryFilter)
      .filter(
        (item) =>
          !q ||
          item.name.toLowerCase().includes(q) ||
          item.notes.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        switch (sortBy) {
          case 'addedAsc':
            return Date.parse(a.createdAt) - Date.parse(b.createdAt);
          case 'priceDesc':
            return b.currentPrice - a.currentPrice;
          case 'updatedAsc':
            return Date.parse(a.priceUpdatedAt) - Date.parse(b.priceUpdatedAt);
          case 'stackDesc':
            return b.quantity * b.currentPrice - a.quantity * a.currentPrice;
          case 'nameAsc':
          default:
            return a.name.localeCompare(b.name);
        }
      });
  }, [items, search, categoryFilter, sortBy]);

  const openCreateModal = () => {
    setForm({
      name: '',
      world: defaultWorld,
      itemId: null,
      iconUrl: '',
      category: 'Scroll',
      quantity: '1',
      currentPrice: '',
      buyPrice: '',
      targetPrice: '',
      notes: '',
      externalUrl: '',
    });
    setLookupResults([]);
    setShowLookup(true);
    setModalOpen(true);
  };

  const openEditModal = (item: InventoryItem) => {
    setForm({
      id: item.id,
      name: item.name,
      world: item.world,
      itemId: item.itemId,
      iconUrl: item.iconUrl ?? '',
      category: item.category,
      quantity: String(item.quantity),
      currentPrice: String(item.currentPrice),
      buyPrice: item.buyPrice === null ? '' : String(item.buyPrice),
      targetPrice: item.targetPrice === null ? '' : String(item.targetPrice),
      notes: item.notes,
      externalUrl: item.externalUrl ?? '',
    });
    setLookupResults([]);
    setShowLookup(false);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;

    const currentPrice = parseMesoInput(form.currentPrice) ?? 0;
    const quantity = Math.max(0, Math.round(Number(form.quantity) || 0));

    onSaveItem({
      id: form.id,
      name: form.name.trim(),
      world: form.world.trim().toLowerCase() || defaultWorld,
      itemId: form.itemId,
      iconUrl: form.iconUrl.trim() || null,
      category: form.category,
      quantity,
      currentPrice,
      buyPrice: parseMesoInput(form.buyPrice),
      targetPrice: parseMesoInput(form.targetPrice),
      notes: form.notes.trim(),
      externalUrl: form.externalUrl.trim() || null,
      priceSource: 'manual',
    });
    setModalOpen(false);
  };

  const commitInlinePrice = (itemId: string) => {
    const parsed = parseMesoInput(editingPriceValue);
    if (parsed !== null) {
      onQuickPriceUpdate(itemId, parsed, 'manual');
    }
    setEditingPriceId(null);
  };

  const handleExportCsv = () => {
    const csv = buildInventoryCsv(items);
    downloadFile(csv, `maple-classic-${defaultWorld}-assets.csv`, 'text/csv;charset=utf-8;');
  };

  const handleExportJson = () => {
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), items, history }, null, 2);
    downloadFile(payload, `maple-classic-${defaultWorld}-assets.json`, 'application/json');
  };

  return (
    <div className="space-y-5 animate-panel">
      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="surface-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
            <span>Total Inventory Value</span>
            <Coins className="w-4 h-4" style={{ color: 'var(--accent-gold)' }} />
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums font-display" style={{ color: 'var(--accent-gold)' }}>
            {formatMesosCompact(summary.totalValue)}
          </div>
          <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {formatMesos(summary.totalValue)} mesos
          </div>
        </div>

        <div className="surface-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
            <span>Unrealized P&amp;L</span>
            {summary.unrealizedPnl >= 0 ? (
              <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent-leaf)' }} />
            ) : (
              <TrendingDown className="w-4 h-4" style={{ color: 'var(--accent-danger)' }} />
            )}
          </div>
          <div
            className="mt-1.5 text-2xl font-bold tabular-nums font-display"
            style={{
              color: !summary.hasCostBasis
                ? 'var(--text-muted)'
                : summary.unrealizedPnl >= 0
                  ? 'var(--accent-leaf)'
                  : 'var(--accent-danger)',
            }}
          >
            {summary.hasCostBasis
              ? `${summary.unrealizedPnl >= 0 ? '+' : ''}${formatMesosCompact(summary.unrealizedPnl)}`
              : '—'}
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
            {summary.hasCostBasis ? 'vs. logged buy prices' : 'Add buy price to track P&L'}
          </div>
        </div>

        <div className="surface-card rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
            Items Tracked
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums font-display">
            {items.length}
          </div>
          <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {summary.totalUnits.toLocaleString()} total units · {defaultWorld.toUpperCase()}
          </div>
        </div>

        <div className="surface-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
            <span>Stale Prices (&gt;{staleDays}d)</span>
            <AlertTriangle
              className="w-4 h-4"
              style={{ color: staleCount > 0 ? 'var(--accent-maple)' : 'var(--accent-leaf)' }}
            />
          </div>
          <div
            className="mt-1.5 text-2xl font-bold tabular-nums font-display"
            style={{ color: staleCount > 0 ? 'var(--accent-maple)' : 'var(--accent-leaf)' }}
          >
            {staleCount}
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
            {staleCount > 0 ? 'Click any price to update' : 'Everything looks fresh'}
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="surface-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items, notes, categories..."
              className="input-maple w-full rounded-xl pl-9 pr-3 py-2 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort items"
              className="input-maple rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer"
            >
              <option value="nameAsc">Sort: Name (A–Z)</option>
              <option value="addedAsc">Sort: Order Added</option>
              <option value="stackDesc">Sort: Highest Stack Value</option>
              <option value="priceDesc">Sort: Highest Unit Price</option>
              <option value="updatedAsc">Sort: Oldest Price First</option>
            </select>

            <button
              type="button"
              onClick={onSyncCozyMarket}
              disabled={isSyncing}
              className="px-3 py-2 rounded-xl text-xs font-semibold surface-subtle flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              style={{ color: 'var(--accent-gold)' }}
              title="Pull cached Windia prices from Cozy Market Edge Function"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              Sync Cozy Market
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-2 rounded-xl text-xs font-semibold surface-subtle flex items-center gap-1.5 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              title="Export CSV"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="px-3 py-2 rounded-xl text-xs font-semibold surface-subtle flex items-center gap-1.5 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              title="Export JSON backup"
            >
              JSON
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer hover:opacity-90"
              style={{ backgroundColor: 'var(--accent-maple)' }}
            >
              <Plus className="w-4 h-4" />
              Add Item
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
            style={{
              backgroundColor: categoryFilter === 'all' ? 'var(--accent-maple)' : 'var(--bg-surface-alt)',
              color: categoryFilter === 'all' ? '#fff' : 'var(--text-secondary)',
            }}
          >
            All
          </button>
          {ITEM_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
              style={{
                backgroundColor: categoryFilter === cat ? 'var(--accent-maple)' : 'var(--bg-surface-alt)',
                color: categoryFilter === cat ? '#fff' : 'var(--text-secondary)',
              }}
            >
              {cat}
            </button>
          ))}
        </div>

        {syncStatus && (
          <div
            className="text-xs px-3 py-2 rounded-xl"
            style={{
              backgroundColor: 'var(--accent-gold-soft)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            {syncStatus}
          </div>
        )}
      </div>

      {/* Asset Table */}
      {filteredItems.length === 0 ? (
        <div className="surface-card rounded-2xl p-10 text-center space-y-3">
          <p className="font-display text-lg font-semibold">No items tracked yet</p>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Add scrolls, ores, equips, or throwing stars with classic icons to track their Windia value in one place.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl text-sm font-semibold text-white cursor-pointer"
            style={{ backgroundColor: 'var(--accent-maple)' }}
          >
            + Add First Item
          </button>
        </div>
      ) : (
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr
                  className="text-[11px] uppercase tracking-wider font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-surface-alt)',
                    color: 'var(--text-muted)',
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-3 text-center">Qty</th>
                  <th className="py-3 px-3 text-right">Unit Price</th>
                  <th className="py-3 px-3 text-right">Stack Value</th>
                  <th className="py-3 px-3">Trend</th>
                  <th className="py-3 px-3">Updated</th>
                  <th className="py-3 px-3">Lookup</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => {
                  const stackValue = item.quantity * item.currentPrice;
                  const stale = isPriceStale(item.priceUpdatedAt, staleDays);
                  const links = getMarketLinks(item.name, item.world);
                  const hitTarget =
                    item.targetPrice !== null && item.currentPrice >= item.targetPrice;

                  return (
                    <tr
                      key={item.id}
                      className="transition-colors"
                      style={{ borderBottom: '1px solid var(--border-subtle)' }}
                    >
                      <td className="py-3 px-4 min-w-[250px]">
                        <div className="flex items-center gap-3">
                          <ItemIconSlot
                            name={item.name}
                            category={item.category}
                            iconUrl={item.iconUrl}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold">{item.name}</span>
                              <span
                                className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                                style={{
                                  backgroundColor: 'var(--bg-surface-alt)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {item.category}
                              </span>
                              {hitTarget && (
                                <span
                                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                                  style={{
                                    backgroundColor: 'var(--accent-leaf-soft)',
                                    color: 'var(--accent-leaf)',
                                  }}
                                >
                                  Target hit!
                                </span>
                              )}
                            </div>
                            {(item.notes || item.targetPrice !== null || item.buyPrice !== null) && (
                              <div className="text-[11px] mt-0.5 flex flex-wrap gap-2" style={{ color: 'var(--text-muted)' }}>
                                {item.buyPrice !== null && (
                                  <span className="tabular-nums">Buy: {formatMesosCompact(item.buyPrice)}</span>
                                )}
                                {item.targetPrice !== null && (
                                  <span className="tabular-nums">Target: {formatMesosCompact(item.targetPrice)}</span>
                                )}
                                {item.notes && <span className="truncate max-w-[220px]">{item.notes}</span>}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1 surface-subtle rounded-lg px-1 py-0.5">
                          <button
                            type="button"
                            onClick={() => onQuickQtyUpdate(item.id, Math.max(0, item.quantity - 1))}
                            className="w-5 h-5 rounded text-xs font-bold cursor-pointer hover:opacity-70"
                            aria-label={`Decrease quantity for ${item.name}`}
                          >
                            −
                          </button>
                          <span className="min-w-[2ch] text-center text-xs font-semibold tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onQuickQtyUpdate(item.id, item.quantity + 1)}
                            className="w-5 h-5 rounded text-xs font-bold cursor-pointer hover:opacity-70"
                            aria-label={`Increase quantity for ${item.name}`}
                          >
                            +
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {editingPriceId === item.id ? (
                          <input
                            type="text"
                            autoFocus
                            value={editingPriceValue}
                            placeholder="e.g. 2.5m"
                            onChange={(e) => setEditingPriceValue(e.target.value)}
                            onBlur={() => commitInlinePrice(item.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitInlinePrice(item.id);
                              if (e.key === 'Escape') setEditingPriceId(null);
                            }}
                            className="input-maple w-28 rounded-lg px-2 py-1 text-right text-xs tabular-nums"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPriceId(item.id);
                              setEditingPriceValue(String(item.currentPrice));
                            }}
                            className="tabular-nums font-semibold hover:underline cursor-pointer"
                            style={{ color: 'var(--accent-gold)' }}
                            title="Click to edit (supports 250k, 2.5m, 1.2b shorthand)"
                          >
                            {formatMesos(item.currentPrice)}
                          </button>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums font-bold">
                        {formatMesos(stackValue)}
                      </td>

                      <td className="py-3 px-3">
                        <PriceSparkline snapshots={historyByItem.get(item.id) ?? []} />
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className="text-xs inline-flex items-center gap-1"
                          style={{ color: stale ? 'var(--accent-maple)' : 'var(--text-muted)' }}
                          title={`Source: ${item.priceSource}`}
                        >
                          {stale && <AlertTriangle className="w-3 h-3" />}
                          {formatRelativeTime(item.priceUpdatedAt)}
                        </span>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                          <a
                            href={item.externalUrl || links.cozyMarket}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg surface-subtle hover:opacity-80"
                            style={{ color: 'var(--accent-gold)' }}
                            title="Search on Cozy Market"
                          >
                            Cozy <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                          <a
                            href={links.niaMeow}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg surface-subtle hover:opacity-80"
                            style={{ color: 'var(--text-secondary)' }}
                            title="Search on NiaMeowDB"
                          >
                            DB
                          </a>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          aria-label={`Edit ${item.name}`}
                          className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Remove "${item.name}" from Inventory Tracker?`)) {
                              onDeleteItem(item.id);
                            }
                          }}
                          aria-label={`Delete ${item.name}`}
                          className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
                          style={{ color: 'var(--accent-danger)' }}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div
            className="px-4 py-2.5 text-[11px] flex flex-wrap items-center justify-between gap-2"
            style={{ backgroundColor: 'var(--bg-surface-alt)', color: 'var(--text-muted)' }}
          >
            <span>Tip: Click any unit price to edit inline — supports shorthand like 250k, 2.5m, or 1.2b.</span>
            <span>
              Classic item icons via{' '}
              <a
                href="https://maplestory.io"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:opacity-80"
                style={{ color: 'var(--text-secondary)' }}
              >
                maplestory.io
              </a>
              {' · '}
              Market prices via{' '}
              <a
                href="https://cozy.markets"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:opacity-80"
                style={{ color: 'var(--accent-gold)' }}
              >
                Cozy Market
              </a>
              {' & manual logs.'}
            </span>
          </div>
        </div>
      )}

      {/* Add / Edit Item Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="surface-card rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 space-y-4 animate-panel"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">
                {form.id ? 'Edit Tracked Item' : 'Add Item'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Name + Live Icon Picker */}
              <div className="flex items-start gap-3">
                <ItemIconSlot
                  name={form.name || 'Item'}
                  category={form.category}
                  iconUrl={form.iconUrl.trim() || null}
                />
                <div className="flex-1 min-w-0 relative">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      Item Name *
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowLookup((prev) => !prev)}
                      className="text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer hover:opacity-80"
                      style={{ color: 'var(--accent-maple)' }}
                    >
                      <ImageIcon className="w-3 h-3" />
                      {showLookup ? 'Hide icon search' : 'Search icon'}
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, name: e.target.value }));
                      if (!showLookup && e.target.value.trim().length >= 2 && !form.iconUrl) {
                        setShowLookup(true);
                      }
                    }}
                    placeholder="e.g., Scroll for Gloves for ATT 60%"
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                  />

                  {showLookup && form.name.trim().length >= 2 && (
                    <div
                      className="mt-1.5 rounded-xl overflow-hidden max-h-48 overflow-y-auto"
                      style={{
                        backgroundColor: 'var(--bg-surface-alt)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      {isLookingUp ? (
                        <div className="px-3 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                          Searching classic icons...
                        </div>
                      ) : lookupResults.length === 0 ? (
                        <div className="px-3 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                          No v62 icon match — you can still paste a custom Icon URL below.
                        </div>
                      ) : (
                        lookupResults.map((hit) => (
                          <button
                            key={hit.id}
                            type="button"
                            onClick={() => {
                              setForm((f) => ({
                                ...f,
                                name: hit.name,
                                itemId: hit.id,
                                iconUrl: hit.iconUrl,
                              }));
                              setShowLookup(false);
                              setLookupResults([]);
                            }}
                            className="w-full px-2.5 py-1.5 flex items-center gap-2.5 text-left text-xs hover:opacity-85 cursor-pointer"
                            style={{ borderBottom: '1px solid var(--border-subtle)' }}
                          >
                            <ItemIconSlot
                              name={hit.name}
                              category={form.category}
                              iconUrl={hit.iconUrl}
                              size="sm"
                            />
                            <span className="flex-1 truncate font-medium">{hit.name}</span>
                            <span className="tabular-nums text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              #{hit.id}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Category
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as ItemCategory }))}
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                  >
                    {ITEM_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    World
                  </label>
                  <input
                    type="text"
                    value={form.world}
                    onChange={(e) => setForm((f) => ({ ...f, world: e.target.value }))}
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Quantity
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.quantity}
                    onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Unit Price
                  </label>
                  <input
                    type="text"
                    value={form.currentPrice}
                    onChange={(e) => setForm((f) => ({ ...f, currentPrice: e.target.value }))}
                    placeholder="2.5m"
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Buy Price
                  </label>
                  <input
                    type="text"
                    value={form.buyPrice}
                    onChange={(e) => setForm((f) => ({ ...f, buyPrice: e.target.value }))}
                    placeholder="Optional"
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Target Sell
                  </label>
                  <input
                    type="text"
                    value={form.targetPrice}
                    onChange={(e) => setForm((f) => ({ ...f, targetPrice: e.target.value }))}
                    placeholder="Optional"
                    className="input-maple w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Notes
                </label>
                <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Optional stats, scroll notes, mule reminder..."
                  className="input-maple w-full rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Icon URL (auto-filled when you pick a search match)
                </label>
                <input
                  type="url"
                  value={form.iconUrl}
                  onChange={(e) => setForm((f) => ({ ...f, iconUrl: e.target.value, itemId: null }))}
                  placeholder="https://maplestory.io/api/gms/62/item/.../icon"
                  className="input-maple w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Custom Price Link (optional)
                </label>
                <input
                  type="url"
                  value={form.externalUrl}
                  onChange={(e) => setForm((f) => ({ ...f, externalUrl: e.target.value }))}
                  placeholder="https://cozy.markets/..."
                  className="input-maple w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl text-sm font-semibold surface-subtle cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-sm font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent-maple)' }}
              >
                {form.id ? 'Save Item' : 'Add Item'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
