import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Download,
  Gauge,
  HardDrive,
  Play,
  Puzzle,
  RefreshCw,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import heroBackdrop from '@/assets/hero-backdrop.webp';
import jabazLogo from '@/assets/jabaz-logo.png';
import { MinecraftPlayer3D } from '@/components/player/MinecraftPlayer3D';
import { GlassCard } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatDate, formatDuration } from '@/lib/format';

function RadialGauge({ value, label, color }: { value: number; label: string; color: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const r = 24;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative h-14 w-14">
        <svg className="h-14 w-14 -rotate-90" viewBox="0 0 60 60">
          <circle cx="30" cy="30" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="5" />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            className="transition-all duration-500"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-mono text-[11px] font-bold text-slate-100">
          {clamped}%
        </span>
      </div>
      <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">{label}</span>
    </div>
  );
}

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
  const totalPlaytime = profiles.reduce((acc, p) => acc + p.play_time_seconds, 0);

  const skinSrc =
    localPreviewSkin ??
    activeAccount?.skin_url ??
    (activeAccount ? `https://mc-heads.net/skin/${encodeURIComponent(activeAccount.username)}` : null);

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
        title: 'Koi profile selected nahi hai',
        message: 'Versions page se pehla profile install karo.',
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
    : 0;

  return (
    <div className="space-y-5">
      {/* Cinematic Gaming Hero Stage with 3D Player */}
      <section className="glass-panel-elevated relative overflow-hidden rounded-3xl p-7 md:p-8">
        <img
          src={heroBackdrop}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-50"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-obsidian-950/95 via-obsidian-950/75 to-obsidian-950/35" />

        <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-xl flex-1">
            <div className="mb-4 flex items-center gap-3">
              <img src={jabazLogo} alt="JABAZ Launcher" className="h-12 w-12 rounded-2xl shadow-lg" />
              <div>
                <p className="font-display text-lg font-bold tracking-tight text-slate-50">
                  JABAZ Launcher <span className="ml-1 rounded-md bg-cyan-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">v1.2</span>
                </p>
                <p className="text-xs text-slate-300">Your Minecraft. Your Rules. Your Ecosystem.</p>
              </div>
            </div>

            <h1 className="font-display text-3xl font-bold tracking-tight text-white md:text-4xl">
              {activeAccount ? `Welcome back, ${activeAccount.username}` : 'Enter Your World'}
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              {activeProfile
                ? `${activeProfile.name} • Minecraft ${activeProfile.minecraft_version} (${activeProfile.loader.toUpperCase()})`
                : 'Apna pehla isolated Minecraft profile create karo aur mods, shaders, PvP HUD sab ek jagah manage karo.'}
            </p>

            {/* PLAY CTA Row */}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                onClick={handlePlay}
                disabled={launching || !activeProfile || isRunning}
                className="btn-play-hero"
              >
                <Play className="h-5 w-5 fill-current" />
                {isRunning ? 'RUNNING' : launching ? 'LAUNCHING...' : 'PLAY'}
              </button>

              {profiles.length > 0 ? (
                <select
                  aria-label="Select Minecraft profile"
                  value={activeProfile?.id ?? ''}
                  onChange={(e) => setSelectedProfileId(e.target.value)}
                  className="input-glass w-auto min-w-[200px] py-3.5"
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id} className="bg-obsidian-900">
                      {p.name} ({p.minecraft_version})
                    </option>
                  ))}
                </select>
              ) : (
                <Link to="/versions" className="btn-secondary py-3.5">
                  Create first profile
                </Link>
              )}

              <Link to="/play" className="btn-secondary py-3.5">
                3D Play Studio
              </Link>
            </div>
          </div>

          {/* Live 3D Player Avatar Preview */}
          <div className="hidden md:flex flex-col items-center">
            <Link to="/play" className="group block">
              <MinecraftPlayer3D
                skinUrl={skinSrc}
                scale={0.78}
                autoRotate
                showPedestal
                interactive={false}
              />
            </Link>
          </div>
        </div>
      </section>

      {/* Quick Launch Feature Dock */}
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        {[
          { to: '/mods', title: 'Mod Manager', desc: 'Modrinth & CurseForge', icon: Puzzle, color: 'text-cyan-300' },
          { to: '/pvp-client', title: 'PvP Client HUD', desc: 'Drag & drop layout', icon: Shield, color: 'text-violet-300' },
          { to: '/performance', title: 'Performance Lab', desc: 'RAM & JVM tuning', icon: Gauge, color: 'text-emerald-300' },
          { to: '/settings', title: 'Settings', desc: 'Theme & integrations', icon: Settings, color: 'text-blue-300' },
        ].map(({ to, title, desc, icon: Icon, color }) => (
          <Link key={to} to={to} className="glass-panel glass-card-3d flex items-center gap-3.5 rounded-2xl p-4">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] ${color}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold text-slate-100">{title}</p>
              <p className="truncate text-[11px] text-slate-400">{desc}</p>
            </div>
          </Link>
        ))}
      </div>

      {/* Main grid */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Recently played */}
        <GlassCard className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-100">
              Recently Played Installations
            </h2>
            <Link to="/installations" className="text-xs font-medium text-cyan-300 hover:underline">
              Manage all ({profiles.length})
            </Link>
          </div>
          {recentProfiles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">
              Abhi koi installation nahi hai.{' '}
              <Link to="/versions" className="text-cyan-300 hover:underline">
                Versions
              </Link>{' '}
              mein jaakar Minecraft Vanilla, Fabric, Forge, NeoForge, ya Quilt install karo.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {recentProfiles.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedProfileId(p.id)}
                  className={`glass-card-3d flex items-center justify-between rounded-xl border p-4 text-left ${
                    activeProfile?.id === p.id
                      ? 'border-cyan-400/45 bg-cyan-400/[0.08]'
                      : 'border-white/[0.07] bg-white/[0.02]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-100">{p.name}</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      MC {p.minecraft_version} • <span className="uppercase">{p.loader}</span>
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Played: {formatDate(p.last_played_at)}
                      {p.play_time_seconds > 0 ? ` • ${formatDuration(p.play_time_seconds)}` : ''}
                    </p>
                  </div>
                  <span className="ml-3 rounded-xl border border-cyan-400/20 bg-cyan-400/10 p-2.5 text-cyan-300">
                    <Play className="h-3.5 w-3.5 fill-current" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </GlassCard>

        {/* Real System Telemetry with Radial SVG Gauges */}
        <GlassCard>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-100">System Telemetry</h2>
            <button
              onClick={() => void refreshSystem()}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-slate-100"
              aria-label="Refresh system resources"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
          {system ? (
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-around py-1">
                <RadialGauge value={system.cpu_usage_percent} label="CPU" color="#22d3ee" />
                <RadialGauge value={memPct} label="RAM" color="#8b5cf6" />
                <RadialGauge
                  value={
                    system.disk_total_gb > 0
                      ? ((system.disk_total_gb - system.disk_available_gb) / system.disk_total_gb) * 100
                      : 0
                  }
                  label="DISK"
                  color="#3b82f6"
                />
              </div>
              <div className="space-y-1.5 border-t border-white/[0.06] pt-3 text-[11px] text-slate-400">
                <p className="truncate text-slate-200">{system.cpu_brand} ({system.cpu_cores} cores)</p>
                <p className="flex items-center justify-between">
                  <span className="flex items-center gap-1"><HardDrive className="h-3 w-3 text-blue-300" /> Free Disk</span>
                  <span className="font-mono text-slate-200">{system.disk_available_gb} GB</span>
                </p>
                <p className="flex items-center justify-between">
                  <span>Total Playtime</span>
                  <span className="font-mono text-cyan-200">{formatDuration(totalPlaytime)}</span>
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Hardware telemetry desktop app runtime ke andar live OS APIs se load hoti hai.
            </p>
          )}
        </GlassCard>
      </div>

      {/* Bottom row */}
      <div className="grid gap-5 md:grid-cols-3">
        <GlassCard>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Sparkles className="h-4 w-4 text-cyan-300" />
            Release Updates
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            {latestRelease
              ? `Official Mojang manifest: ${latestRelease} (stable) • ${latestSnapshot} (snapshot).`
              : 'Versions page refresh karke official Mojang releases fetch karo.'}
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
                <div className="h-full bg-cyan-400 transition-all" style={{ width: `${installBanner.percent}%` }} />
              </div>
            </div>
          ) : activeDownloads.length > 0 ? (
            <p className="text-xs text-slate-300">{activeDownloads.length} active download task(s).</p>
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
              <p className="mt-1 text-slate-400">{crashes.length} report(s) detected.</p>
            </div>
          ) : (
            <p className="text-xs text-slate-400">Koi recent crash report nahi mila.</p>
          )}
          <Link to="/installations" className="mt-3 inline-block text-xs text-cyan-300 hover:underline">
            Open Crash Analyzer
          </Link>
        </GlassCard>
      </div>
    </div>
  );
}
