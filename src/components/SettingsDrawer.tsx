import { Cloud, CloudUpload, LogOut, Moon, Sun, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import type { UserPreferences } from '../types';
import { isSupabaseConfigured } from '../lib/supabase';
import { formatLocalResetTime } from '../lib/resets';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  preferences: UserPreferences;
  canMigrateGuest: boolean;
  isMigrating: boolean;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onSignInOAuth: (provider: 'discord' | 'google') => void;
  onSignOut: () => void;
  onMigrateGuest: () => void;
  onResetGuestData: () => void;
}

export function SettingsDrawer({
  open,
  onClose,
  user,
  preferences,
  canMigrateGuest,
  isMigrating,
  onUpdatePreferences,
  onSignInOAuth,
  onSignOut,
  onMigrateGuest,
  onResetGuestData,
}: SettingsDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className="relative z-10 w-full max-w-sm h-full overflow-y-auto p-6 space-y-6 animate-panel"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderLeft: '1px solid var(--border-subtle)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">Settings &amp; Account</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-lg cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Account & Sync */}
        <section className="space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Account &amp; Cloud Sync
          </div>

          {!isSupabaseConfigured ? (
            <div className="surface-subtle rounded-2xl p-4 text-xs space-y-1.5" style={{ color: 'var(--text-secondary)' }}>
              <div className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--accent-gold)' }}>
                <Cloud className="w-4 h-4" /> Guest Mode (Local Browser)
              </div>
              <p>
                Everything saves automatically in your browser. Once you add your Supabase URL and publishable key to{' '}
                <code>.env.local</code> (and GitHub Actions secrets), Discord &amp; Google sign-in will activate here.
              </p>
            </div>
          ) : user ? (
            <div className="surface-subtle rounded-2xl p-4 space-y-3">
              <div>
                <div className="text-xs font-semibold" style={{ color: 'var(--accent-leaf)' }}>
                  Signed in · Cloud Sync Active
                </div>
                <div className="font-semibold text-sm truncate mt-0.5">
                  {user.user_metadata?.full_name || user.user_metadata?.name || user.email}
                </div>
              </div>

              {canMigrateGuest && (
                <button
                  type="button"
                  disabled={isMigrating}
                  onClick={onMigrateGuest}
                  className="w-full py-2 px-3 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent-maple)' }}
                >
                  <CloudUpload className="w-4 h-4" />
                  {isMigrating ? 'Migrating...' : 'Import Local Guest Data to Account'}
                </button>
              )}

              <button
                type="button"
                onClick={onSignOut}
                className="w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>
          ) : (
            <div className="surface-subtle rounded-2xl p-4 space-y-2.5">
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Currently in <strong>Guest Mode</strong> (saved on this device). Sign in to sync across devices and back up your lists.
              </p>
              <button
                type="button"
                onClick={() => onSignInOAuth('discord')}
                className="w-full py-2.5 px-3 rounded-xl text-xs font-semibold text-white cursor-pointer hover:opacity-90"
                style={{ backgroundColor: '#5865F2' }}
              >
                Continue with Discord
              </button>
              <button
                type="button"
                onClick={() => onSignInOAuth('google')}
                className="w-full py-2.5 px-3 rounded-xl text-xs font-semibold cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                Continue with Google
              </button>
            </div>
          )}
        </section>

        {/* Appearance */}
        <section className="space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Appearance
          </div>

          <div className="surface-subtle rounded-2xl p-3.5 flex items-center justify-between">
            <span className="text-sm font-medium flex items-center gap-2">
              {preferences.theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              {preferences.theme === 'dark' ? 'Maple Dark Theme' : 'Classic Parchment'}
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdatePreferences({ theme: preferences.theme === 'dark' ? 'light' : 'dark' })
              }
              className="px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent-maple-soft)', color: 'var(--accent-maple)' }}
            >
              Switch
            </button>
          </div>

          <label className="surface-subtle rounded-2xl p-3.5 flex items-center justify-between cursor-pointer">
            <span className="text-sm font-medium">Floating Maple Leaves</span>
            <input
              type="checkbox"
              checked={preferences.leavesEnabled}
              onChange={(e) => onUpdatePreferences({ leavesEnabled: e.target.checked })}
              className="w-4 h-4 accent-orange-500 cursor-pointer"
            />
          </label>

          <label className="surface-subtle rounded-2xl p-3.5 flex items-center justify-between cursor-pointer">
            <span className="text-sm font-medium flex items-center gap-2">
              {preferences.sfxEnabled ? (
                <Volume2 className="w-4 h-4" style={{ color: 'var(--accent-maple)' }} />
              ) : (
                <VolumeX className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
              )}
              Checklist Sound Effects
            </span>
            <input
              type="checkbox"
              checked={preferences.sfxEnabled}
              onChange={(e) => onUpdatePreferences({ sfxEnabled: e.target.checked })}
              className="w-4 h-4 accent-orange-500 cursor-pointer"
            />
          </label>
        </section>

        {/* Defaults */}
        <section className="space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Game Defaults
          </div>

          <div className="surface-subtle rounded-2xl p-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Default World
              </label>
              <input
                type="text"
                value={preferences.defaultWorld}
                onChange={(e) =>
                  onUpdatePreferences({ defaultWorld: e.target.value.trim().toLowerCase() || 'windia' })
                }
                className="input-maple w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Base Daily Reset Hour (UTC)
              </label>
              <select
                value={preferences.resetHourUtc}
                onChange={(e) => onUpdatePreferences({ resetHourUtc: Number(e.target.value) })}
                className="input-maple w-full rounded-xl px-3 py-2 text-sm"
              >
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={hour}>
                    {String(hour).padStart(2, '0')}:00 UTC ({formatLocalResetTime(hour)})
                  </option>
                ))}
              </select>
              <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                MapleStory Classic World resets at 00:00 UTC (8 PM EDT / 7 PM EST).
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Stale Price Warning (days)
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={preferences.staleDays}
                onChange={(e) =>
                  onUpdatePreferences({ staleDays: Math.max(1, Math.min(90, Number(e.target.value) || 3)) })
                }
                className="input-maple w-full rounded-xl px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
        </section>

        {/* Local Data Controls */}
        {!user && (
          <section className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Reset local guest data back to starter examples?')) {
                  onResetGuestData();
                }
              }}
              className="w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer surface-subtle"
              style={{ color: 'var(--accent-danger)' }}
            >
              <Trash2 className="w-3.5 h-3.5" /> Reset Local Guest Data
            </button>
          </section>
        )}
      </aside>
    </div>
  );
}
