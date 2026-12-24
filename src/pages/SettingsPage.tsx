import { useEffect, useState } from 'react';
import { Archive, FolderOpen, KeyRound, RotateCcw, Save, Trash2 } from 'lucide-react';
import { GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import type { LauncherSettings, StorageSummary } from '@/types';

const FALLBACK_SETTINGS: LauncherSettings = {
  theme: 'dark-glass',
  language: 'en',
  startup_behavior: 'dashboard',
  auto_check_updates: true,
  release_channel: 'stable',
  notifications_enabled: true,
  download_dir: '',
  minecraft_dir: '',
  max_concurrent_downloads: 6,
  default_java_path: '',
  default_ram_min_mb: 2048,
  default_ram_max_mb: 4096,
  default_resolution_width: 1280,
  default_resolution_height: 720,
  default_fullscreen: false,
  default_jvm_args: '',
  glass_intensity: 75,
  background_effects: true,
  accent_color: 'cyan',
  sidebar_collapsed: false,
  animation_intensity: 'full',
  reduce_motion: false,
  update_manifest_url: '',
};

export function SettingsPage() {
  const stored = useLauncherStore((s) => s.settings);
  const setStored = useLauncherStore((s) => s.setSettings);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [tab, setTab] = useState<'general' | 'launcher' | 'game' | 'appearance' | 'advanced'>('general');
  const [draft, setDraft] = useState<LauncherSettings>(stored ?? FALLBACK_SETTINGS);
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [hasCfKey, setHasCfKey] = useState(false);
  const [cfKeyInput, setCfKeyInput] = useState('');

  useEffect(() => {
    if (stored) setDraft(stored);
  }, [stored]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.getStorageSummary().then(setStorage).catch(() => {});
    api.hasCurseforgeApiKey().then(setHasCfKey).catch(() => {});
  }, []);

  async function save() {
    if (!isTauriRuntime()) {
      setStored(draft);
      pushToast({ kind: 'info', title: 'Appearance preview applied' });
      return;
    }
    try {
      const saved = await api.saveSettings(draft);
      setStored(saved);
      pushToast({ kind: 'success', title: 'Settings saved' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Save failed', message: extractErrorMessage(err) });
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        subtitle="Configure launcher defaults, appearance, integrations, storage cache, and database backups."
        actions={
          <button onClick={() => void save()} className="btn-primary text-xs">
            <Save className="h-3.5 w-3.5" /> Save Settings
          </button>
        }
      />

      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5 w-fit">
        {(['general', 'launcher', 'game', 'appearance', 'advanced'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-xl px-4 py-1.5 text-xs font-medium capitalize transition ${
              tab === t ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'general' && (
        <GlassCard className="grid gap-4 md:grid-cols-2 text-xs">
          <div>
            <label className="mb-1 block text-slate-300">Release Channel</label>
            <select
              value={draft.release_channel}
              onChange={(e) => setDraft({ ...draft, release_channel: e.target.value })}
              className="input-glass"
            >
              <option value="stable" className="bg-obsidian-900">Stable</option>
              <option value="beta" className="bg-obsidian-900">Beta</option>
              <option value="developer" className="bg-obsidian-900">Developer</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-slate-300">Startup Behavior</label>
            <select
              value={draft.startup_behavior}
              onChange={(e) => setDraft({ ...draft, startup_behavior: e.target.value })}
              className="input-glass"
            >
              <option value="dashboard" className="bg-obsidian-900">Open Home Dashboard</option>
              <option value="last_profile" className="bg-obsidian-900">Jump to Play View</option>
              <option value="minimized" className="bg-obsidian-900">Start Minimized</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-slate-300">Signed Update Manifest URL (optional HTTPS)</label>
            <input
              value={draft.update_manifest_url}
              onChange={(e) => setDraft({ ...draft, update_manifest_url: e.target.value })}
              placeholder="https://updates.yourdomain.example/jabaz/latest.json"
              className="input-glass font-mono text-xs"
            />
          </div>
          <label className="flex items-center gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={draft.auto_check_updates}
              onChange={(e) => setDraft({ ...draft, auto_check_updates: e.target.checked })}
            />
            Check for launcher updates automatically
          </label>
          <label className="flex items-center gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={draft.notifications_enabled}
              onChange={(e) => setDraft({ ...draft, notifications_enabled: e.target.checked })}
            />
            Enable desktop toast notifications
          </label>
        </GlassCard>
      )}

      {tab === 'launcher' && (
        <GlassCard className="space-y-4 text-xs">
          <div>
            <label className="mb-1 block text-slate-300">Minecraft Root Directory (isolated)</label>
            <input
              value={draft.minecraft_dir}
              onChange={(e) => setDraft({ ...draft, minecraft_dir: e.target.value })}
              className="input-glass font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-slate-300">Download Directory</label>
            <input
              value={draft.download_dir}
              onChange={(e) => setDraft({ ...draft, download_dir: e.target.value })}
              className="input-glass font-mono text-xs"
            />
          </div>
          <label className="block space-y-1 max-w-sm">
            <span className="flex justify-between text-slate-300">
              <span>Max Concurrent Downloads</span>
              <span className="font-mono">{draft.max_concurrent_downloads}</span>
            </span>
            <input
              type="range"
              min={1}
              max={16}
              value={draft.max_concurrent_downloads}
              onChange={(e) =>
                setDraft({ ...draft, max_concurrent_downloads: Number(e.target.value) })
              }
              className="w-full accent-cyan-400"
            />
          </label>

          <div className="border-t border-white/[0.08] pt-4 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-200">
              <KeyRound className="h-4 w-4 text-cyan-300" />
              CurseForge Core API Integration ({hasCfKey ? 'Configured' : 'Not configured'})
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                value={cfKeyInput}
                onChange={(e) => setCfKeyInput(e.target.value)}
                placeholder="Paste CurseForge API key (stored encrypted in OS vault)"
                className="input-glass flex-1 font-mono text-xs"
              />
              <button
                onClick={async () => {
                  try {
                    await api.setCurseforgeApiKey(cfKeyInput);
                    setHasCfKey(await api.hasCurseforgeApiKey());
                    setCfKeyInput('');
                    pushToast({ kind: 'success', title: 'CurseForge API key saved securely' });
                  } catch (err) {
                    pushToast({ kind: 'error', title: 'Failed to save key', message: extractErrorMessage(err) });
                  }
                }}
                className="btn-secondary text-xs"
              >
                Save Key
              </button>
            </div>
          </div>
        </GlassCard>
      )}

      {tab === 'game' && (
        <GlassCard className="grid gap-4 md:grid-cols-2 text-xs">
          <div>
            <label className="mb-1 block text-slate-300">Default Min RAM (MB)</label>
            <input
              type="number"
              value={draft.default_ram_min_mb}
              onChange={(e) => setDraft({ ...draft, default_ram_min_mb: Number(e.target.value) })}
              className="input-glass"
            />
          </div>
          <div>
            <label className="mb-1 block text-slate-300">Default Max RAM (MB)</label>
            <input
              type="number"
              value={draft.default_ram_max_mb}
              onChange={(e) => setDraft({ ...draft, default_ram_max_mb: Number(e.target.value) })}
              className="input-glass"
            />
          </div>
          <div>
            <label className="mb-1 block text-slate-300">Default Resolution Width</label>
            <input
              type="number"
              value={draft.default_resolution_width}
              onChange={(e) =>
                setDraft({ ...draft, default_resolution_width: Number(e.target.value) })
              }
              className="input-glass"
            />
          </div>
          <div>
            <label className="mb-1 block text-slate-300">Default Resolution Height</label>
            <input
              type="number"
              value={draft.default_resolution_height}
              onChange={(e) =>
                setDraft({ ...draft, default_resolution_height: Number(e.target.value) })
              }
              className="input-glass"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-slate-300">Default JVM Arguments</label>
            <textarea
              rows={3}
              value={draft.default_jvm_args}
              onChange={(e) => setDraft({ ...draft, default_jvm_args: e.target.value })}
              className="input-glass font-mono text-xs"
            />
          </div>
        </GlassCard>
      )}

      {tab === 'appearance' && (
        <GlassCard className="space-y-4 text-xs">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-slate-300">Accent Lighting</label>
              <div className="flex gap-2">
                {(['cyan', 'blue', 'violet'] as const).map((color) => (
                  <button
                    key={color}
                    onClick={() => {
                      const next = { ...draft, accent_color: color };
                      setDraft(next);
                      setStored(next);
                    }}
                    className={`rounded-xl border px-4 py-2 capitalize ${
                      draft.accent_color === color
                        ? 'border-cyan-400/50 bg-cyan-400/15 text-cyan-200'
                        : 'border-white/10 bg-white/[0.04] text-slate-300'
                    }`}
                  >
                    {color}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-slate-300">Animation Intensity</label>
              <select
                value={draft.animation_intensity}
                onChange={(e) => setDraft({ ...draft, animation_intensity: e.target.value })}
                className="input-glass"
              >
                <option value="full" className="bg-obsidian-900">Full</option>
                <option value="subtle" className="bg-obsidian-900">Subtle</option>
                <option value="off" className="bg-obsidian-900">Off</option>
              </select>
            </div>
          </div>

          <label className="block space-y-1 max-w-sm">
            <span className="flex justify-between text-slate-300">
              <span>Glass Intensity</span>
              <span className="font-mono">{draft.glass_intensity}%</span>
            </span>
            <input
              type="range"
              min={15}
              max={100}
              value={draft.glass_intensity}
              onChange={(e) => {
                const next = { ...draft, glass_intensity: Number(e.target.value) };
                setDraft(next);
                setStored(next);
              }}
              className="w-full accent-cyan-400"
            />
          </label>

          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={draft.background_effects}
                onChange={(e) => setDraft({ ...draft, background_effects: e.target.checked })}
              />
              Ambient lighting & backdrop
            </label>
            <label className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={draft.reduce_motion}
                onChange={(e) => setDraft({ ...draft, reduce_motion: e.target.checked })}
              />
              Reduce motion (accessibility)
            </label>
          </div>
        </GlassCard>
      )}

      {tab === 'advanced' && (
        <div className="grid gap-4 md:grid-cols-2">
          <GlassCard className="space-y-3 text-xs">
            <h3 className="font-display text-sm font-semibold text-slate-100">Storage Usage</h3>
            {storage ? (
              <div className="space-y-1.5 text-slate-300">
                <p className="flex justify-between"><span>Cache</span><span className="font-mono">{formatBytes(storage.cache_bytes)}</span></p>
                <p className="flex justify-between"><span>Downloads</span><span className="font-mono">{formatBytes(storage.downloads_bytes)}</span></p>
                <p className="flex justify-between"><span>Backups</span><span className="font-mono">{formatBytes(storage.backups_bytes)}</span></p>
                <p className="flex justify-between"><span>Instances</span><span className="font-mono">{formatBytes(storage.instances_bytes)}</span></p>
                <p className="flex justify-between border-t border-white/10 pt-2 font-semibold text-slate-100">
                  <span>Total</span><span className="font-mono">{formatBytes(storage.total_bytes)}</span>
                </p>
                <button
                  onClick={() => void api.openFolderInOs(storage.root_dir).catch(() => {})}
                  className="btn-secondary mt-2 w-full text-xs"
                >
                  <FolderOpen className="h-3.5 w-3.5" /> Open Launcher Data Folder
                </button>
              </div>
            ) : (
              <p className="text-slate-400">Available inside desktop runtime.</p>
            )}
          </GlassCard>

          <GlassCard className="space-y-3 text-xs">
            <h3 className="font-display text-sm font-semibold text-slate-100">Maintenance & Recovery</h3>
            <button
              onClick={async () => {
                const freed = await api.clearLauncherCache();
                setStorage(await api.getStorageSummary());
                pushToast({ kind: 'success', title: `Cleared ${formatBytes(freed)} cache` });
              }}
              className="btn-secondary w-full text-xs"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear Metadata Cache
            </button>
            <button
              onClick={async () => {
                const path = await api.backupLauncherDatabase();
                pushToast({ kind: 'success', title: 'Database backed up', message: path });
              }}
              className="btn-secondary w-full text-xs"
            >
              <Archive className="h-3.5 w-3.5" /> Backup SQLite Database
            </button>
            <button
              onClick={async () => {
                const reset = await api.resetSettings();
                setDraft(reset);
                setStored(reset);
                pushToast({ kind: 'info', title: 'Settings reset to defaults' });
              }}
              className="btn-danger w-full text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Launcher Settings
            </button>
          </GlassCard>
        </div>
      )}
    </div>
  );
}
