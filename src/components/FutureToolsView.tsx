import { Calculator, Clock, ScrollText, Sparkles, TrendingUp } from 'lucide-react';

const PLANNED_TOOLS = [
  {
    title: 'EXP & Meso/Hr Tracker',
    desc: 'Log grinding sessions with start/end EXP, mesos looted, and potion costs to compare training maps.',
    icon: TrendingUp,
    tag: 'Planned',
  },
  {
    title: 'Scroll & Upgrade Log',
    desc: 'Track 10% / 60% / 100% scroll attempts, pass rates, and total mesos spent per equip slot.',
    icon: ScrollText,
    tag: 'Planned',
  },
  {
    title: 'Boss & PQ Timer Board',
    desc: 'Quick countdown cards for channel spawns, party quests, and respawn windows shared with friends.',
    icon: Clock,
    tag: 'Planned',
  },
  {
    title: 'FM Flip Calculator',
    desc: 'Instant tax/fee-adjusted profit math when buying low and relisting scrolls or ores in Windia.',
    icon: Calculator,
    tag: 'Planned',
  },
];

export function FutureToolsView() {
  return (
    <div className="space-y-5 animate-panel">
      <div className="surface-card rounded-2xl p-6">
        <div className="flex items-center gap-2 mb-1">
          <Sparkles className="w-5 h-5" style={{ color: 'var(--accent-gold)' }} />
          <h2 className="font-display text-xl font-semibold">More Tools Coming Soon</h2>
        </div>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          This multi-tool shell is built to add new tabs cleanly without touching your existing checklist or inventory data.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {PLANNED_TOOLS.map(({ title, desc, icon: Icon, tag }) => (
          <div key={title} className="surface-card rounded-2xl p-5 flex flex-col gap-3 opacity-90">
            <div className="flex items-center justify-between">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center"
                style={{ backgroundColor: 'var(--accent-maple-soft)', color: 'var(--accent-maple)' }}
              >
                <Icon className="w-5 h-5" />
              </div>
              <span
                className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full"
                style={{ backgroundColor: 'var(--bg-surface-alt)', color: 'var(--text-muted)' }}
              >
                {tag}
              </span>
            </div>
            <div>
              <h3 className="font-semibold text-base">{title}</h3>
              <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                {desc}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
