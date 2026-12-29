import { useEffect, useState } from 'react';
import {
  Archive,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  Info,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Trash2,
  User,
} from 'lucide-react';
import jabazLogo from '@/assets/jabaz-logo.png';
import { FloatingSubDock, GlassCard, GlassSwitch, GlassTabs, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime, openExternalUrl } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import type { DiscordRpcStatus, LauncherSettings, StorageSummary } from '@/types';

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
  accent_color: 'ember',
  sidebar_collapsed: false,
  animation_intensity: 'full',
  reduce_motion: false,
  update_manifest_url: '',
  discord_rpc_enabled: true,
  discord_rpc_app_id: '',
  discord_rpc_show_profile: true,
  discord_rpc_show_idle: true,
  discord_rpc_large_image_key: 'jabaz_logo',
};

type SettingsTab = 'general' | 'launcher' | 'game' | 'discord' | 'appearance' | 'advanced';

export function SettingsPage() {
  const stored = useLauncherStore((s) => s.settings);
  const setStored = useLauncherStore((s) => s.setSettings);
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [tab, setTab] = useState<SettingsTab>('general');
  const [draft, setDraft] = useState<LauncherSettings>(stored ?? FALLBACK_SETTINGS);
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [hasCfKey, setHasCfKey] = useState(false);
  const [cfKeyInput, setCfKeyInput] = useState('');
  const [rpcStatus, setRpcStatus] = useState<DiscordRpcStatus | null>(null);
  const [rpcBusy, setRpcBusy] = useState(false);
  const [previewMode, setPreviewMode] = useState<'playing' | 'idle'>('playing');

  const activeProfile =
    profiles.find((p) => p.id === selectedProfileId) ?? profiles.find((p) => p.is_default) ?? profiles[0] ?? null;

  useEffect(() => {
    if (stored) setDraft(stored);
  }, [stored]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.getStorageSummary().then(setStorage).catch(() => {});
    api.hasCurseforgeApiKey().then(setHasCfKey).catch(() => {});
    api.getDiscordRpcStatus().then(setRpcStatus).catch(() => {});
  }, []);

  async function save() {
    if (!isTauriRuntime()) {
      setStored(draft);
      pushToast({ kind: 'info', title: 'Settings preview applied' });
      return;
    }
    try {
      const saved = await api.saveSettings(draft);
      setStored(saved);
      api.getDiscordRpcStatus().then(setRpcStatus).catch(() => {});
      pushToast({ kind: 'success', title: 'Settings saved' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Save failed', message: extractErrorMessage(err) });
    }
  }

  async function reconnectDiscord() {
    if (!isTauriRuntime()) {
      pushToast({ kind: 'info', title: 'Discord RPC desktop runtime mein connect hota hai.' });
      return;
    }
    setRpcBusy(true);
    try {
      const saved = await api.saveSettings(draft);
      setStored(saved);
      const nextStatus = await api.reconnectDiscordRpc();
      setRpcStatus(nextStatus);
      if (nextStatus.connected) {
        pushToast({ kind: 'success', title: 'Discord RPC connected!' });
      } else if (!nextStatus.enabled) {
        pushToast({ kind: 'info', title: 'Discord RPC disabled hai.' });
      } else if (!nextStatus.app_id_configured) {
        pushToast({
          kind: 'warning',
          title: 'Application ID required',
          message: 'Pehle Discord Developer Portal se Application ID daalein.',
        });
      } else {
        pushToast({
          kind: 'warning',
          title: 'Discord connect nahi hua',
          message: nextStatus.last_error ?? 'Check karein ki Discord desktop app open hai.',
        });
      }
    } catch (err) {
      pushToast({ kind: 'error', title: 'Discord RPC error', message: extractErrorMessage(err) });
    } finally {
      setRpcBusy(false);
    }
  }

  const tabs: { id: SettingsTab; label: string }[] = [
    { id: 'general', label: 'General' },
    { id: 'launcher', label: 'Launcher' },
    { id: 'game', label: 'Game' },
    { id: 'discord', label: 'Discord RPC' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'advanced', label: 'Advanced' },
  ];

  const previewTitle =
    previewMode === 'playing'
      ? draft.discord_rpc_show_profile
        ? `Playing ${activeProfile?.name ?? 'Survival Plus'}`
        : 'Playing Minecraft'
      : 'In Launcher';
  const previewSubtitle =
    previewMode === 'playing'
      ? draft.discord_rpc_show_profile
        ? `Minecraft ${activeProfile?.minecraft_version ?? '1.21.4'} (${activeProfile?.loader ?? 'fabric'})`
        : 'Via JABAZ Launcher'
      : 'Ready to play';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        subtitle="Configure launcher defaults, Discord Rich Presence, appearance, integrations, storage cache, and database backups."
        actions={
          <button onClick={() => void save()} className="btn-primary text-xs">
            <Save className="h-3.5 w-3.5" /> Save Settings
          </button>
        }
      />

      <GlassTabs
        layoutId="settings-tabs"
        value={tab}
        onChange={setTab}
        tabs={tabs}
      />

      {tab === 'general' && (
        <GlassCard className="grid gap-4 md:grid-cols-2 text-xs">
          <div>
            <label className="mb-1 block text-zinc-300">Release Channel</label>
            <select
              value={draft.release_channel}
              onChange={(e) => setDraft({ ...draft, release_channel: e.target.value })}
              className="input-glass"
            >
              <option value="stable" className="bg-zinc-950">Stable</option>
              <option value="beta" className="bg-zinc-950">Beta</option>
              <option value="developer" className="bg-zinc-950">Developer</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-zinc-300">Startup Behavior</label>
            <select
              value={draft.startup_behavior}
              onChange={(e) => setDraft({ ...draft, startup_behavior: e.target.value })}
              className="input-glass"
            >
              <option value="dashboard" className="bg-zinc-950">Open Home Dashboard</option>
              <option value="last_profile" className="bg-zinc-950">Jump to Play View</option>
              <option value="minimized" className="bg-zinc-950">Start Minimized</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-zinc-300">Signed Update Manifest URL (optional HTTPS)</label>
            <input
              value={draft.update_manifest_url}
              onChange={(e) => setDraft({ ...draft, update_manifest_url: e.target.value })}
              placeholder="https://updates.yourdomain.example/jabaz/latest.json"
              className="input-glass font-mono text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-6 md:col-span-2 pt-1">
            <GlassSwitch
              size="sm"
              checked={draft.auto_check_updates}
              onChange={(checked) => setDraft({ ...draft, auto_check_updates: checked })}
              label="Check for launcher updates automatically"
            />
            <GlassSwitch
              size="sm"
              checked={draft.notifications_enabled}
              onChange={(checked) => setDraft({ ...draft, notifications_enabled: checked })}
              label="Enable desktop toast notifications"
            />
          </div>
        </GlassCard>
      )}

      {tab === 'launcher' && (
        <GlassCard className="space-y-4 text-xs">
          <div>
            <label className="mb-1 block text-zinc-300">Minecraft Root Directory (isolated)</label>
            <input
              value={draft.minecraft_dir}
              onChange={(e) => setDraft({ ...draft, minecraft_dir: e.target.value })}
              className="input-glass font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-zinc-300">Download Directory</label>
            <input
              value={draft.download_dir}
              onChange={(e) => setDraft({ ...draft, download_dir: e.target.value })}
              className="input-glass font-mono text-xs"
            />
          </div>
          <label className="block space-y-1 max-w-sm">
            <span className="flex justify-between text-zinc-300">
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
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div className="border-t border-white/[0.08] pt-4 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-zinc-200">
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
            <label className="mb-1 block text-zinc-300">Default Min RAM (MB)</label>
            <input
              type="number"
              value={draft.default_ram_min_mb}
              onChange={(e) => setDraft({ ...draft, default_ram_min_mb: Number(e.target.value) })}
              className="input-glass"
            />
          </div>
          <div>
            <label className="mb-1 block text-zinc-300">Default Max RAM (MB)</label>
            <input
              type="number"
              value={draft.default_ram_max_mb}
              onChange={(e) => setDraft({ ...draft, default_ram_max_mb: Number(e.target.value) })}
              className="input-glass"
            />
          </div>
          <div>
            <label className="mb-1 block text-zinc-300">Default Resolution Width</label>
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
            <label className="mb-1 block text-zinc-300">Default Resolution Height</label>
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
            <label className="mb-1 block text-zinc-300">Default JVM Arguments</label>
            <textarea
              rows={3}
              value={draft.default_jvm_args}
              onChange={(e) => setDraft({ ...draft, default_jvm_args: e.target.value })}
              className="input-glass font-mono text-xs"
            />
          </div>
        </GlassCard>
      )}

      {tab === 'discord' && (
        <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr] text-xs">
          <GlassCard className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gamepad2 className="h-4 w-4 text-indigo-300" />
                <h3 className="font-display text-sm font-semibold text-zinc-100">
                  Discord Rich Presence (RPC)
                </h3>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  rpcStatus?.connected
                    ? 'border-emerald-400/40 bg-emerald-400/15 text-emerald-200'
                    : !draft.discord_rpc_enabled
                      ? 'border-white/15 bg-white/10 text-zinc-300'
                      : !draft.discord_rpc_app_id.trim()
                        ? 'border-amber-400/40 bg-amber-400/15 text-amber-200'
                        : 'border-rose-400/40 bg-rose-400/15 text-rose-200'
                }`}
              >
                {rpcStatus?.connected
                  ? 'Connected • Now Playing'
                  : !draft.discord_rpc_enabled
                    ? 'Disabled'
                    : !draft.discord_rpc_app_id.trim()
                      ? 'Setup App ID'
                      : 'Waiting for Discord'}
              </span>
            </div>

            <div className="space-y-3 pt-1">
              <GlassSwitch
                size="sm"
                fullWidth
                checked={draft.discord_rpc_enabled}
                onChange={(checked) => setDraft({ ...draft, discord_rpc_enabled: checked })}
                label="Enable Discord Rich Presence (Now Playing JABAZ Launcher V1)"
              />
              <GlassSwitch
                size="sm"
                fullWidth
                checked={draft.discord_rpc_show_profile}
                onChange={(checked) => setDraft({ ...draft, discord_rpc_show_profile: checked })}
                label="Show active Minecraft version & profile while playing"
              />
              <GlassSwitch
                size="sm"
                fullWidth
                checked={draft.discord_rpc_show_idle}
                onChange={(checked) => setDraft({ ...draft, discord_rpc_show_idle: checked })}
                label="Show Now Playing when using JABAZ Launcher (before game starts)"
              />
            </div>

            <div className="grid gap-3 md:grid-cols-2 pt-1">
              <div>
                <label className="mb-1 block text-zinc-300">Discord Application ID</label>
                <input
                  value={draft.discord_rpc_app_id}
                  onChange={(e) => setDraft({ ...draft, discord_rpc_app_id: e.target.value })}
                  placeholder="e.g. 1234567890123456789"
                  className="input-glass font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-zinc-400">
                  Numeric Snowflake ID (15–22 digits) from your Discord Developer app.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-zinc-300">Large Image Asset Key</label>
                <input
                  value={draft.discord_rpc_large_image_key}
                  onChange={(e) => setDraft({ ...draft, discord_rpc_large_image_key: e.target.value })}
                  placeholder="jabaz_logo"
                  className="input-glass font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-zinc-400">
                  Rich Presence Art Asset ka exact name (default: <code>jabaz_logo</code>).
                </p>
              </div>
            </div>

            {rpcStatus?.last_error && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-200">
                {rpcStatus.last_error}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                onClick={() => void reconnectDiscord()}
                disabled={rpcBusy}
                className="btn-secondary text-xs disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rpcBusy ? 'animate-spin' : ''}`} />
                {rpcBusy ? 'Connecting...' : 'Save & Reconnect'}
              </button>
              <button
                onClick={() =>
                  void openExternalUrl('https://discord.com/developers/applications').catch(() => {})
                }
                className="btn-secondary text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open Discord Developer Portal
              </button>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-1.5 text-[11px] text-zinc-300">
              <p className="font-semibold text-zinc-100">1-Minute Setup Guide:</p>
              <ol className="list-decimal list-inside space-y-1 text-zinc-400">
                <li>
                  <span className="text-zinc-200">Discord Developer Portal</span> kholein aur{' '}
                  <span className="text-zinc-200">New Application</span> banayein — naam rakhein{' '}
                  <code className="text-[var(--accent-primary)]">JABAZ Launcher V1</code>.
                </li>
                <li>
                  <span className="text-zinc-200">General Information</span> se{' '}
                  <span className="text-zinc-200">Application ID</span> copy karke upar paste karein.
                </li>
                <li>
                  <span className="text-zinc-200">Rich Presence &rarr; Art Assets</span> mein apna icon
                  upload karein aur naam rakhein <code className="text-[var(--accent-primary)]">jabaz_logo</code>, phir{' '}
                  <span className="text-zinc-200">Save &amp; Reconnect</span> dabayein. Auto-reconnect har 5s check karta hai.
                </li>
              </ol>
            </div>
          </GlassCard>

          <GlassCard className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-zinc-100">
                Live Discord Card Preview
              </h3>
              <div className="flex rounded-lg border border-white/10 bg-white/[0.03] p-0.5 text-[11px]">
                <button
                  onClick={() => setPreviewMode('playing')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    previewMode === 'playing'
                      ? 'bg-[var(--accent-soft)] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Playing
                </button>
                <button
                  onClick={() => setPreviewMode('idle')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    previewMode === 'idle'
                      ? 'bg-[var(--accent-soft)] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  In Launcher
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[#2f3136] bg-[#1e1f22] p-4 shadow-2xl space-y-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#b5bac1]">
                Playing
              </p>
              <div className="flex items-center gap-3.5">
                <div className="relative h-16 w-16 shrink-0 rounded-xl bg-[#2b2d31] p-1.5 ring-1 ring-white/10">
                  <img
                    src={jabazLogo}
                    alt="JABAZ Launcher V1"
                    className="h-full w-full rounded-lg object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="truncate text-sm font-semibold text-white">JABAZ Launcher V1</p>
                  <p className="truncate text-xs text-[#dbdee1]">{previewTitle}</p>
                  <p className="truncate text-[11px] text-[#b5bac1]">{previewSubtitle}</p>
                  <div className="flex items-center gap-1.5 pt-0.5 text-[11px] font-mono text-[#23a559]">
                    <Gamepad2 className="h-3.5 w-3.5" />
                    <span>28:39</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#1e1f22]/70 px-3 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className="h-7 w-7 rounded-full flex items-center justify-center text-[11px] font-bold text-white"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  J
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-white">YourName</span>
                    <img
                      src={jabazLogo}
                      alt="JABAZ badge"
                      className="h-3.5 w-3.5 rounded-sm object-cover ring-1 ring-white/15"
                    />
                  </div>
                  <p className="truncate text-[10px] text-[#b5bac1]">{previewTitle}</p>
                </div>
              </div>
              <span className="h-2.5 w-2.5 rounded-full bg-[#23a559]" />
            </div>

            <p className="text-[11px] text-zinc-400">
              Jab bhi Discord desktop open hoga, status automatically connect hokar <span className="text-zinc-200">Now Playing</span> show karega.
            </p>
          </GlassCard>
        </div>
      )}

      {tab === 'appearance' && (
        <GlassCard className="space-y-4 text-xs">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-zinc-300">Accent Lighting</label>
              <div className="flex flex-wrap gap-2">
                {(['ember', 'cyan', 'blue', 'violet'] as const).map((color) => (
                  <button
                    key={color}
                    onClick={() => {
                      const next = { ...draft, accent_color: color };
                      setDraft(next);
                      setStored(next);
                    }}
                    className={`rounded-xl border px-4 py-2 capitalize transition ${
                      draft.accent_color === color
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-white'
                        : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]'
                    }`}
                  >
                    {color}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-zinc-300">Animation Intensity</label>
              <select
                value={draft.animation_intensity}
                onChange={(e) => {
                  const next = { ...draft, animation_intensity: e.target.value };
                  setDraft(next);
                  setStored(next);
                }}
                className="input-glass"
              >
                <option value="full" className="bg-slate-900">Full</option>
                <option value="subtle" className="bg-slate-900">Subtle</option>
                <option value="off" className="bg-slate-900">Off</option>
              </select>
            </div>
          </div>

          <label className="block space-y-1 max-w-sm">
            <span className="flex justify-between text-zinc-300">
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
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div className="flex flex-wrap gap-6 pt-1">
            <GlassSwitch
              size="sm"
              checked={draft.background_effects}
              onChange={(checked) => {
                const next = { ...draft, background_effects: checked };
                setDraft(next);
                setStored(next);
              }}
              label="Ambient lighting & backdrop"
            />
            <GlassSwitch
              size="sm"
              checked={draft.reduce_motion}
              onChange={(checked) => {
                const next = { ...draft, reduce_motion: checked };
                setDraft(next);
                setStored(next);
              }}
              label="Reduce motion (accessibility)"
            />
          </div>
        </GlassCard>
      )}

      {tab === 'advanced' && (
        <div className="grid gap-4 md:grid-cols-2">
          <GlassCard className="space-y-3 text-xs">
            <h3 className="font-display text-sm font-semibold text-zinc-100">Storage Usage</h3>
            {storage ? (
              <div className="space-y-1.5 text-zinc-300">
                <p className="flex justify-between"><span>Cache</span><span className="font-mono">{formatBytes(storage.cache_bytes)}</span></p>
                <p className="flex justify-between"><span>Downloads</span><span className="font-mono">{formatBytes(storage.downloads_bytes)}</span></p>
                <p className="flex justify-between"><span>Backups</span><span className="font-mono">{formatBytes(storage.backups_bytes)}</span></p>
                <p className="flex justify-between"><span>Instances</span><span className="font-mono">{formatBytes(storage.instances_bytes)}</span></p>
                <p className="flex justify-between border-t border-white/10 pt-2 font-semibold text-zinc-100">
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
              <p className="text-zinc-400">Available inside desktop runtime.</p>
            )}
          </GlassCard>

          <GlassCard className="space-y-3 text-xs">
            <h3 className="font-display text-sm font-semibold text-zinc-100">Maintenance & Recovery</h3>
            <button
              onClick={async () => {
                try {
                  const freed = await api.clearLauncherCache();
                  setStorage(await api.getStorageSummary());
                  pushToast({ kind: 'success', title: `Cleared ${formatBytes(freed)} cache` });
                } catch (err) {
                  pushToast({ kind: 'error', title: 'Clear cache failed', message: extractErrorMessage(err) });
                }
              }}
              className="btn-secondary w-full text-xs"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear Metadata Cache
            </button>
            <button
              onClick={async () => {
                try {
                  const path = await api.backupLauncherDatabase();
                  pushToast({ kind: 'success', title: 'Database backed up', message: path });
                } catch (err) {
                  pushToast({ kind: 'error', title: 'Backup failed', message: extractErrorMessage(err) });
                }
              }}
              className="btn-secondary w-full text-xs"
            >
              <Archive className="h-3.5 w-3.5" /> Backup SQLite Database
            </button>
            <button
              onClick={async () => {
                try {
                  const reset = await api.resetSettings();
                  setDraft(reset);
                  setStored(reset);
                  pushToast({ kind: 'info', title: 'Settings reset to defaults' });
                } catch (err) {
                  pushToast({ kind: 'error', title: 'Reset failed', message: extractErrorMessage(err) });
                }
              }}
              className="btn-danger w-full text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Launcher Settings
            </button>
          </GlassCard>
        </div>
      )}

      <FloatingSubDock
        layoutId="system-sub-dock"
        items={[
          { id: 'settings', label: 'Settings', icon: Settings, to: '/settings', active: true },
          { id: 'accounts', label: 'Accounts', icon: User, to: '/accounts' },
          { id: 'about', label: 'About', icon: Info, to: '/about' },
        ]}
      />
    </div>
  );
}
