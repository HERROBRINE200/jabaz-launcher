import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  Gauge,
  HardDrive,
  Home,
  Layers,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { MinecraftPlayer3D } from '@/components/player/MinecraftPlayer3D';
import { FloatingSubDock, GlassCard, StatusPulse } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatDate, formatDuration } from '@/lib/format';
import { SKIN_PRESETS } from '@/lib/skinPresets';

export function HomePage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const accounts = useLauncherStore((s) => s.accounts);
  const system = useLauncherStore((s) => s.system);
  const downloads = useLauncherStore((s) => s.downloads);
  const crashes = useLauncherStore((s) => s.crashes);
  const installBanner = useLauncherStore((s) => s.installBanner);
  const runningSessions = useLauncherStore((s) => s.runningSessions);
  const localPreviewSkin = useLauncherStore((s) => s.localPreviewSkin);
  const selectedSkinPreset = useLauncherStore((s) => s.selectedSkinPreset);
  const setSelectedSkinPreset = useLauncherStore((s) => s.setSelectedSkinPreset);
  const refreshSystem = useLauncherStore((s) => s.refreshSystem);
  const refreshRunningSessions = useLauncherStore((s) => s.refreshRunningSessions);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [launching, setLaunching] = useState(false);
  const [latestRelease, setLatestRelease] = useState<string | null>(null);

  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;
  const activeAccount = accounts.find((a) => a.is_active) ?? null;
  const recentProfiles = [...profiles].slice(0, 6);
  const activeDownloads = downloads.filter(
    (d) => d.status === 'downloading' || d.status === 'queued' || d.status === 'verifying'
  );
  const isRunning = activeProfile
    ? runningSessions.some((s) => s.profile_id === activeProfile.id)
    : false;
  const totalPlaytime = profiles.reduce((acc, p) => acc + p.play_time_seconds, 0);

  const skinSrc =
    localPreviewSkin ??
    activeAccount?.skin_url ??
    (activeAccount ? `https://mc-heads.net/skin/${encodeURIComponent(activeAccount.username)}` : null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api
      .fetchVersionManifest(false)
      .then((cat) => setLatestRelease(cat.latest.release))
      .catch(() => {});
  }, []);

  async function handlePlay() {
    if (!activeProfile) {
      pushToast({
        kind: 'warning',
        title: 'Koi profile selected nahi hai',
        message: 'Profiles → Versions mein jaakar pehla profile install karo.',
      });
      return;
    }
    setLaunching(true);
    try {
      await api.launchProfile(activeProfile.id);
      await refreshRunningSessions();
      pushToast({
        kind: 'success',
        title: 'Minecraft launch ho raha hai!',
        message: `${activeProfile.name} (${activeProfile.minecraft_version}) started.`,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Launch fail hua', message: extractErrorMessage(err) });
    } finally {
      setLaunching(false);
    }
  }

  const memPct = system
    ? Math.round((system.used_memory_mb / Math.max(system.total_memory_mb, 1)) * 100)
    : null;
  const cpuPct = system ? Math.round(system.cpu_usage_percent) : null;

  return (
    <div className="space-y-4">
      {/* Top Statistics & Quick Launch Bar (FastClient Screenshot 3 layout) */}
      <GlassCard elevated spotlight className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-display text-xl font-bold text-white">
                {activeAccount ? `Welcome back, ${activeAccount.username}` : 'JABAZ Launcher'}
              </h1>
              <span className="rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-300">
                {latestRelease ? `MC ${latestRelease}` : 'v1.2.0'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              {activeProfile
                ? `${activeProfile.name} • ${activeProfile.minecraft_version} (${activeProfile.loader.toUpperCase()})`
                : 'Select or install a Minecraft profile to launch directly.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {profiles.length > 0 ? (
              <select
                aria-label="Select Minecraft profile"
                value={activeProfile?.id ?? ''}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                className="input-glass w-auto min-w-[190px] py-2.5 text-xs"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id} className="bg-zinc-900">
                    {p.name} ({p.minecraft_version})
                  </option>
                ))}
              </select>
            ) : (
              <Link to="/versions" className="btn-secondary text-xs">
                Install Version
              </Link>
            )}

            <button
              onClick={handlePlay}
              disabled={launching || !activeProfile || isRunning}
              className="btn-play-hero"
            >
              <Play className="h-4 w-4 fill-current" />
              {isRunning ? 'RUNNING' : launching ? 'LAUNCHING...' : 'PLAY'}
            </button>
          </div>
        </div>

        {/* 5 Clean Divided Metrics */}
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5 sm:divide-x sm:divide-white/[0.08]">
          <div className="sm:pr-4">
            <p className="font-display text-2xl font-bold text-white">
              {totalPlaytime > 0 ? formatDuration(totalPlaytime) : '0m'}
            </p>
            <p className="text-[11px] text-zinc-400">Total Playtime</p>
          </div>
          <div className="sm:px-4">
            <p className="font-display text-2xl font-bold text-white">{profiles.length}</p>
            <p className="text-[11px] text-zinc-400">Installed Profiles</p>
          </div>
          <div className="sm:px-4">
            <p className="font-display text-2xl font-bold text-white">
              {cpuPct !== null ? `${cpuPct}%` : '--'}
            </p>
            <p className="text-[11px] text-zinc-400">CPU Load</p>
          </div>
          <div className="sm:px-4">
            <p className="font-display text-2xl font-bold text-white">
              {memPct !== null ? `${memPct}%` : '--'}
            </p>
            <p className="text-[11px] text-zinc-400">System Memory</p>
          </div>
          <div className="sm:pl-4">
            <p className="font-display text-2xl font-bold text-white">
              {system ? `${system.disk_available_gb} GB` : '--'}
            </p>
            <p className="text-[11px] text-zinc-400">Free Disk</p>
          </div>
        </div>
      </GlassCard>

      {/* Main 3-Column Bento Grid matching Screenshot 3 */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* LEFT: Profiles & Activity */}
        <GlassCard spotlight className="lg:col-span-4 flex flex-col justify-between min-h-[370px]">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-white">Installations</h2>
                <p className="text-[11px] text-zinc-400">Isolated game profiles</p>
              </div>
              <Link to="/installations" className="btn-secondary py-1 px-2.5 text-[11px]">
                Manage
              </Link>
            </div>

            {recentProfiles.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <Layers className="mb-2.5 h-8 w-8 text-zinc-500" />
                <p className="text-sm font-semibold text-zinc-200">No profile data</p>
                <p className="mt-1 text-xs text-zinc-400">
                  Create your first Vanilla, Fabric, Forge, or NeoForge profile.
                </p>
                <Link to="/versions" className="btn-primary mt-4 py-1.5 text-xs">
                  Browse Versions
                </Link>
              </div>
            ) : (
              <div className="space-y-2">
                {recentProfiles.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setSelectedProfileId(p.id)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                      activeProfile?.id === p.id
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                        : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <StatusPulse active={activeProfile?.id === p.id} />
                        <p className="truncate text-xs font-semibold text-white">{p.name}</p>
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        MC {p.minecraft_version} • {p.loader}
                      </p>
                    </div>
                    <span className="text-[10px] text-zinc-500">{formatDate(p.last_played_at)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-white/[0.08] pt-3 text-xs">
            <span className="flex items-center gap-1.5 text-zinc-400">
              {crashes.length > 0 ? (
                <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 text-emerald-400" />
              )}
              {crashes.length > 0 ? `${crashes.length} crash report(s)` : '0 crashes detected'}
            </span>
            <Link to="/installations" className="text-[var(--accent-primary)] hover:underline">
              Analyzer →
            </Link>
          </div>
        </GlassCard>

        {/* CENTER: Hardware Telemetry & Quick Ecosystem Links */}
        <GlassCard spotlight className="lg:col-span-5 flex flex-col justify-between min-h-[370px]">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-white">System &amp; Ecosystem</h2>
                <p className="text-[11px] text-zinc-400">Live resources &amp; quick tools</p>
              </div>
              <button
                onClick={() => void refreshSystem()}
                className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-400 transition hover:text-white"
                aria-label="Refresh system resources"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Clean Hardware Bar Visualization */}
            <div className="rounded-xl border border-white/[0.08] bg-black/30 p-4 space-y-3">
              {system ? (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="truncate font-medium text-zinc-200">{system.cpu_brand}</span>
                    <span className="font-mono text-zinc-400">{system.cpu_cores} cores</span>
                  </div>
                  {[
                    { label: 'CPU', pct: cpuPct ?? 0 },
                    { label: 'RAM', pct: memPct ?? 0 },
                    {
                      label: 'Disk',
                      pct:
                        system.disk_total_gb > 0
                          ? Math.round(
                              ((system.disk_total_gb - system.disk_available_gb) / system.disk_total_gb) * 100
                            )
                          : 0,
                    },
                  ].map((bar) => (
                    <div key={bar.label} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-zinc-400">{bar.label}</span>
                        <span className="font-mono text-zinc-200">{bar.pct}%</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${bar.pct}%` }}
                          transition={{ duration: 0.6, ease: 'easeOut' }}
                          className="h-full rounded-full"
                          style={{ backgroundColor: 'var(--accent-primary)' }}
                        />
                      </div>
                    </div>
                  ))}
                </>
              ) : (
                <div className="flex items-center gap-3 py-4 text-xs text-zinc-400">
                  <HardDrive className="h-5 w-5 shrink-0 text-[var(--accent-primary)]" />
                  <span>Hardware telemetry loads live from Rust `sysinfo` inside the desktop app.</span>
                </div>
              )}
            </div>

            {/* Quick Ecosystem Bento Grid */}
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {[
                { to: '/mods', label: 'Explore Mods', sub: 'Modrinth & CurseForge' },
                { to: '/pvp-client', label: 'PvP Client HUD', sub: 'Modules & crosshair' },
                { to: '/performance', label: 'Performance Lab', sub: 'RAM & JVM tuning' },
                { to: '/servers', label: 'Server Manager', sub: 'Live TCP status' },
              ].map((tile) => (
                <Link
                  key={tile.to}
                  to={tile.to}
                  className="glass-card-3d rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 hover:bg-white/[0.07]"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-white">{tile.label}</p>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-400">{tile.sub}</p>
                </Link>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-white/[0.08] pt-3 text-xs">
            <span className="flex items-center gap-1.5 text-zinc-400">
              <Download className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              {installBanner
                ? `${installBanner.detail} (${installBanner.percent}%)`
                : activeDownloads.length > 0
                  ? `${activeDownloads.length} active download(s)`
                  : 'Download queue idle'}
            </span>
            <Link to="/downloads" className="text-[var(--accent-primary)] hover:underline">
              Downloads →
            </Link>
          </div>
        </GlassCard>

        {/* RIGHT: Live WebGL 3D Preview Stage */}
        <GlassCard elevated spotlight className="lg:col-span-3 flex flex-col items-center justify-between min-h-[370px]">
          <div className="flex w-full items-center justify-between">
            <span className="font-display text-sm font-semibold text-white">Preview</span>
            <Link to="/cosmetics" className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline">
              Customize →
            </Link>
          </div>

          <MinecraftPlayer3D
            skinUrl={skinSrc}
            width={220}
            height={255}
            zoom={0.86}
            pose="idle"
            autoRotate
            showPedestal={false}
            interactive
          />

          <div className="w-full space-y-2 border-t border-white/[0.08] pt-3">
            <div className="flex items-center justify-center gap-2">
              {SKIN_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSelectedSkinPreset(preset.id)}
                  title={preset.name}
                  className={`h-4 w-4 rounded-full border transition-transform ${
                    !localPreviewSkin && selectedSkinPreset === preset.id
                      ? 'scale-125 border-white shadow-md'
                      : 'border-white/30 opacity-70 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: preset.accent }}
                  aria-label={`Select ${preset.name} skin`}
                />
              ))}
            </div>
            <Link to="/play" className="btn-secondary w-full py-1.5 text-xs">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              Open Play Cockpit
            </Link>
          </div>
        </GlassCard>
      </div>

      <FloatingSubDock
        layoutId="play-hub-dock"
        items={[
          { id: 'overview', label: 'Overview', icon: Home, to: '/home', active: true },
          { id: 'cockpit', label: 'Play Cockpit', icon: Play, to: '/play' },
          { id: 'perf', label: 'Performance', icon: Gauge, to: '/performance' },
          { id: 'downloads', label: 'Downloads', icon: Download, to: '/downloads' },
        ]}
      />
    </div>
  );
}
