import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import type { PriceSnapshot } from '../types';
import { formatMesosCompact } from '../lib/format';

interface PriceSparklineProps {
  snapshots: PriceSnapshot[];
}

export function PriceSparkline({ snapshots }: PriceSparklineProps) {
  if (snapshots.length < 2) {
    return (
      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
        No trend yet
      </span>
    );
  }

  const ordered = [...snapshots].sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
  const first = ordered[0].price;
  const last = ordered[ordered.length - 1].price;
  const diff = last - first;
  const pct = first > 0 ? (diff / first) * 100 : 0;

  const stroke =
    diff > 0 ? 'var(--accent-leaf)' : diff < 0 ? 'var(--accent-danger)' : 'var(--accent-gold)';

  const data = ordered.map((s) => ({
    price: s.price,
    date: new Date(s.recordedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
  }));

  return (
    <div className="flex items-center gap-2 min-w-[125px]">
      <div className="w-20 h-8">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data}>
            <YAxis domain={['dataMin', 'dataMax']} hide />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const pt = payload[0].payload as { price: number; date: string };
                return (
                  <div
                    className="rounded-lg px-2 py-1 text-[11px] font-medium shadow-md"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <div>{pt.date}</div>
                    <div className="tabular-nums font-bold" style={{ color: 'var(--accent-gold)' }}>
                      {formatMesosCompact(pt.price)}
                    </div>
                  </div>
                );
              }}
            />
            <Line
              type="monotone"
              dataKey="price"
              stroke={stroke}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <span
        className="text-[11px] font-semibold tabular-nums"
        style={{ color: stroke }}
        title={`${ordered.length} recorded snapshots`}
      >
        {diff > 0 ? '+' : ''}
        {pct.toFixed(0)}%
      </span>
    </div>
  );
}
