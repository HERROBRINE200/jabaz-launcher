import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Cpu,
  Download,
  HardDrive,
  MemoryStick,
  Play,
  Puzzle,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import heroBackdrop from '@/assets/hero-backdrop.webp';
import jabazLogo from '@/assets/jabaz-logo.png';
import { GlassCard } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatDate, formatDuration } from '@/lib/format';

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
  const refreshSystem = useLauncherStore((s) => s.refreshSystem);
  const refreshRunningSessions = useLauncherStore((s) => s.refreshRunningSessions);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [launching, setLaunching] = useState(false);
  const [latestRelease, setLatestRelease] = useState<string | null>(null);
  const [latestSnapshot, setLatestSnapshot] = useState<string | null>(null);

  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;
  const activeAccount = accounts.find((a) => a.is_active) ?? null;
  const recentProfiles = [...profiles].slice(0, 4);
  const activeDownloads = downloads.filter(
    (d) => d.status === 'downloading' || d.status === 'queued' || d.status === 'verifying'
  );
  const isRunning = activeProfile
    ? runningSessions.some((s) => s.profile_id === activeProfile.id)
    : false;

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api
      .fetchVersionManifest(false)
      .then((cat) => {
        setLatestRelease(cat.latest.release);
        setLatestSnapshot(cat.latest.snapshot);
      })
      .catch(() => {});
  }, []);

  async function handlePlay() {
    if (!activeProfile) {
      pushToast({
        kind: 'warning',
        title: 'No profile selected',
        message: 'Create a profile in Versions or Installations before launching.',
      });
      return;
    }
    setLaunching(true);
    try {
      await api.launchProfile(activeProfile.id);
      await refreshRunningSessions();
      pushToast({
        kind: 'success',
        title: 'Launching Minecraft',
        message: `${activeProfile.name} (${activeProfile.minecraft_version}) started.`,
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Launch failed',
        message: extractErrorMessage(err),
      });
    } finally {
      setLaunching(false);
    }
  }

  const memPct = system
    ? Math.round((system.used_memory_mb / Math.max(system.total_memory_mb, 1)) * 100)
    : 0;

  return (
    <div className="space-y-5">
      {/* Hero launch stage */}
      <section className="glass-panel-elevated relative overflow-hidden rounded-3xl p-7 md:p-9">
        <img
          src={heroBackdrop}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-45"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-obsidian-950/95 via-obsidian-950/75 to-obsidian-950/25" />

        <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-xl">
            <div className="mb-4 flex items-center gap-3">
              <img src={jabazLogo} alt="JABAZ Launcher" className="h-11 w-11 rounded-2xl shadow-lg" />
              <div>
                <p className="font-display text-lg font-bold tracking-tight text-slate-50">
                  JABAZ Launcher
                </p>
                <p className="text-xs text-slate-300">Your Minecraft. Your Rules. Your Ecosystem.</p>
              </div>
            </div>

            <h1 className="font-display text-3xl font-bold tracking-tight text-white md:text-4xl">
              {activeAccount ? `Welcome back, ${activeAccount.username}` : 'Ready when you are'}
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              {activeProfile
                ? `Selected profile: ${activeProfile.name} • Minecraft ${activeProfile.minecraft_version} (${activeProfile.loader.toUpperCase()})`
                : 'No Minecraft profile configured yet. Create your first isolated installation to launch.'}
            </p>

            {/* Profile switcher + PLAY */}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                onClick={handlePlay}
                disabled={launching || !activeProfile || isRunning}
                className="inline-flex items-center gap-3 rounded-2xl px-8 py-3.5 text-base font-bold tracking-wide text-slate-950 shadow-play-btn transition-all duration-200 hover:-translate-y-0.5 hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: 'linear-gradient(135deg, #22d3ee 0%, #60a5fa 55%, #8b5cf6 100%)',
                }}
              >
                <Play className="h-5 w-5 fill-current" />
                {isRunning ? 'RUNNING' : launching ? 'LAUNCHING...' : 'PLAY'}
              </button>

              {profiles.length > 0 ? (
                <select
                  aria-label="Select Minecraft profile"
                  value={activeProfile?.id ?? ''}
                  onChange={(e) => setSelectedProfileId(e.target.value)}
                  className="input-glass w-auto min-w-[200px] py-3"
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id} className="bg-obsidian-900">
                      {p.name} ({p.minecraft_version})
                    </option>
                  ))}
                </select>
              ) : (
                <Link to="/versions" className="btn-secondary py-3">
                  Create first profile
                </Link>
              )}

              <Link to="/mods" className="btn-secondary py-3">
                <Puzzle className="h-4 w-4 text-cyan-300" />
                Mods
              </Link>
              <Link to="/settings" className="btn-secondary py-3">
                <Settings className="h-4 w-4" />
                Settings
              </Link>
            </div>
          </div>

          {/* Right live status box */}
          <div className="glass-panel w-full max-w-xs rounded-2xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between text-slate-400">
              <span>Latest release</span>
              <span className="font-mono font-semibold text-cyan-300">
                {latestRelease ?? 'Not fetched'}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Latest snapshot</span>
              <span className="font-mono text-slate-200">{latestSnapshot ?? 'Not fetched'}</span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Active account</span>
              <span className="font-medium text-slate-100">
                {activeAccount ? activeAccount.username : 'Not signed in'}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Active downloads</span>
              <span className="font-mono text-slate-200">
                {installBanner ? `${installBanner.percent}%` : activeDownloads.length}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Main grid */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Recently played */}
        <GlassCard className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-100">
              Recently Played Installations
            </h2>
            <Link to="/installations" className="text-xs font-medium text-cyan-300 hover:underline">
              Manage all
            </Link>
          </div>
          {recentProfiles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">
              No installations created yet. Open{' '}
              <Link to="/versions" className="text-cyan-300 hover:underline">
                Versions
              </Link>{' '}
              to install Minecraft Vanilla, Fabric, Forge, NeoForge, or Quilt.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {recentProfiles.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedProfileId(p.id)}
                  className={`glass-card-3d flex items-center justify-between rounded-xl border p-3.5 text-left ${
                    activeProfile?.id === p.id
                      ? 'border-cyan-400/40 bg-cyan-400/[0.06]'
                      : 'border-white/[0.07] bg-white/[0.02]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-100">{p.name}</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      MC {p.minecraft_version} • {p.loader}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Played: {formatDate(p.last_played_at)}
                      {p.play_time_seconds > 0 ? ` • ${formatDuration(p.play_time_seconds)}` : ''}
                    </p>
                  </div>
                  <span className="ml-3 rounded-lg border border-white/10 bg-white/[0.05] p-2 text-cyan-300">
                    <Play className="h-3.5 w-3.5 fill-current" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </GlassCard>

        {/* Real System Resources */}
        <GlassCard>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-100">System Resources</h2>
            <button
              onClick={() => void refreshSystem()}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-slate-100"
              aria-label="Refresh system resources"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
          {system ? (
            <div className="space-y-3.5 text-xs">
              <div>
                <div className="mb-1 flex items-center justify-between text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5 text-cyan-300" /> CPU ({system.cpu_cores} cores)
                  </span>
                  <span className="font-mono">{system.cpu_usage_percent.toFixed(1)}%</span>
                </div>
                <p className="truncate text-[11px] text-slate-500">{system.cpu_brand}</p>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <MemoryStick className="h-3.5 w-3.5 text-violet-300" /> Memory
                  </span>
                  <span className="font-mono">
                    {(system.used_memory_mb / 1024).toFixed(1)} /{' '}
                    {(system.total_memory_mb / 1024).toFixed(1)} GB ({memPct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all"
                    style={{ width: `${Math.min(memPct, 100)}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-slate-300">
                <span className="flex items-center gap-1.5">
                  <HardDrive className="h-3.5 w-3.5 text-blue-300" /> Disk Free
                </span>
                <span className="font-mono">
                  {system.disk_available_gb} GB / {system.disk_total_gb} GB
                </span>
              </div>

              <div className="border-t border-white/[0.06] pt-2.5 text-[11px] text-slate-400">
                {system.os_name} {system.os_version} ({system.architecture})
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Hardware telemetry loads from OS APIs when running inside the Tauri desktop app.
            </p>
          )}
        </GlassCard>
      </div>

      {/* Bottom row: Update notices, Downloads, Recent Crashes */}
      <div className="grid gap-5 md:grid-cols-3">
        <GlassCard>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Sparkles className="h-4 w-4 text-cyan-300" />
            Release Updates
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            {latestRelease
              ? `Official Mojang manifest reports ${latestRelease} as the latest stable release and ${latestSnapshot} as the latest snapshot.`
              : 'Refresh Versions to fetch live official Mojang release announcements and version manifests.'}
          </p>
        </GlassCard>

        <GlassCard>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Download className="h-4 w-4 text-blue-300" />
            Downloads
          </div>
          {installBanner ? (
            <div className="space-y-2">
              <p className="truncate text-xs text-slate-200">{installBanner.detail}</p>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-cyan-400 transition-all"
                  style={{ width: `${installBanner.percent}%` }}
                />
              </div>
            </div>
          ) : activeDownloads.length > 0 ? (
            <p className="text-xs text-slate-300">
              {activeDownloads.length} active download task(s) in queue.
            </p>
          ) : (
            <p className="text-xs text-slate-400">No active downloads running.</p>
          )}
          <Link to="/downloads" className="mt-3 inline-block text-xs text-cyan-300 hover:underline">
            Open Download Center
          </Link>
        </GlassCard>

        <GlassCard>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
            {crashes.length > 0 ? (
              <ShieldAlert className="h-4 w-4 text-rose-400" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-emerald-400" />
            )}
            Crash Notifications
          </div>
          {crashes.length > 0 ? (
            <div className="text-xs text-rose-200">
              <p className="font-medium">{crashes[0].summary}</p>
              <p className="mt-1 text-slate-400">
                {crashes.length} report(s) detected. Review Crash Analyzer for suggestions.
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No recent crash reports detected across profiles.</p>
          )}
          <Link to="/installations" className="mt-3 inline-block text-xs text-cyan-300 hover:underline">
            Open Crash Analyzer
          </Link>
        </GlassCard>
      </div>
    </div>
  );
}
