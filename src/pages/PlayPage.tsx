import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  FolderOpen,
  Gauge,
  MemoryStick,
  Play,
  Puzzle,
  RefreshCw,
  RotateCw,
  Server,
  Shield,
  Terminal,
  Trash2,
  Upload,
  Wrench,
  XCircle,
} from 'lucide-react';
import heroBackdrop from '@/assets/hero-backdrop.webp';
import { MinecraftPlayer3D, type PlayerPose } from '@/components/player/MinecraftPlayer3D';
import { EmptyState, GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatDuration } from '@/lib/format';
import type { JavaCompatibility, ServerEntry } from '@/types';

export function PlayPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const accounts = useLauncherStore((s) => s.accounts);
  const system = useLauncherStore((s) => s.system);
  const runningSessions = useLauncherStore((s) => s.runningSessions);
  const gameLogs = useLauncherStore((s) => s.gameLogs);
  const clearGameLogs = useLauncherStore((s) => s.clearGameLogs);
  const refreshRunningSessions = useLauncherStore((s) => s.refreshRunningSessions);
  const localPreviewSkin = useLauncherStore((s) => s.localPreviewSkin);
  const setLocalPreviewSkin = useLauncherStore((s) => s.setLocalPreviewSkin);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [servers, setServers] = useState<ServerEntry[]>([]);
  const [quickConnect, setQuickConnect] = useState('');
  const [launching, setLaunching] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [pose, setPose] = useState<PlayerPose>('idle');
  const [autoRotate, setAutoRotate] = useState(true);
  const [javaCompat, setJavaCompat] = useState<JavaCompatibility | null>(null);
  const [logFilter, setLogFilter] = useState<'all' | 'errors'>('all');
  const [logQuery, setLogQuery] = useState('');

  const active = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;
  const activeAccount = accounts.find((a) => a.is_active) ?? null;
  const isRunning = active ? runningSessions.some((s) => s.profile_id === active.id) : false;

  const skinSrc =
    localPreviewSkin ??
    activeAccount?.skin_url ??
    (activeAccount ? `https://mc-heads.net/skin/${encodeURIComponent(activeAccount.username)}` : null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.listServers().then(setServers).catch(() => {});
  }, []);

  useEffect(() => {
    if (!isTauriRuntime() || !active) {
      setJavaCompat(null);
      return;
    }
    api
      .checkJavaCompatibility(active.minecraft_version)
      .then(setJavaCompat)
      .catch(() => setJavaCompat(null));
  }, [active?.minecraft_version]);

  async function launch(addr?: string) {
    if (!active) return;
    setLaunching(true);
    try {
      await api.launchProfile(active.id, addr ?? (quickConnect.trim() || undefined));
      await refreshRunningSessions();
      pushToast({ kind: 'success', title: 'Game launch ho raha hai!', message: `Started ${active.name}` });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Launch fail hua', message: extractErrorMessage(err) });
    } finally {
      setLaunching(false);
    }
  }

  async function handleRepair() {
    if (!active) return;
    setRepairing(true);
    try {
      const r = await api.repairInstallation(active.minecraft_version);
      pushToast({
        kind: 'success',
        title: `Files checked (${r.status})`,
        message: `${r.checked_files} checked, ${r.repaired_files} repaired.`,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Repair fail hua', message: extractErrorMessage(err) });
    } finally {
      setRepairing(false);
    }
  }

  function handleSkinUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/png')) {
      pushToast({ kind: 'warning', title: 'Sirf PNG skin upload karo', message: '64x64 standard Minecraft skin PNG use karo.' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      pushToast({ kind: 'warning', title: 'Skin file badi hai', message: 'Maximum 2 MB allowed hai.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLocalPreviewSkin(reader.result);
        pushToast({ kind: 'success', title: '3D skin preview update ho gaya', message: 'Ye local launcher preview hai.' });
      }
    };
    reader.readAsDataURL(file);
  }

  const filteredLogs = useMemo(() => {
    return gameLogs
      .filter((l) => (logFilter === 'errors' ? l.stream === 'stderr' || /error|exception|fatal/i.test(l.line) : true))
      .filter((l) => (logQuery.trim() ? l.line.toLowerCase().includes(logQuery.toLowerCase()) : true));
  }, [gameLogs, logFilter, logQuery]);

  const ramPct =
    active && system
      ? Math.min(100, Math.round((active.ram_max_mb / Math.max(system.total_memory_mb, 1)) * 100))
      : 35;

  const checklist = [
    {
      label: activeAccount ? `Microsoft: ${activeAccount.username}` : 'Microsoft account sign-in pending',
      ok: Boolean(activeAccount?.entitlement_verified),
      to: '/accounts',
    },
    {
      label: active ? `Version: ${active.minecraft_version} (${active.loader})` : 'Profile missing',
      ok: Boolean(active),
      to: '/versions',
    },
    {
      label: javaCompat
        ? javaCompat.recommended_path
          ? `Java ${javaCompat.required_major}+ ready`
          : `Java ${javaCompat.required_major}+ missing`
        : 'Java check pending',
      ok: Boolean(javaCompat?.recommended_path),
      to: '/installations',
    },
    {
      label: active ? `RAM: ${active.ram_min_mb}–${active.ram_max_mb} MB` : 'RAM unconfigured',
      ok: Boolean(active && active.ram_max_mb >= 1024),
      to: '/performance',
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Play Command Center"
        subtitle="Apna 3D player character dekho, readiness verify karo, quick-connect karo aur direct launch karo."
      />

      {/* Cinematic 2-column Play Stage */}
      <div className="grid gap-5 xl:grid-cols-12">
        {/* LEFT: Interactive 3D Player Stage */}
        <GlassCard
          elevated
          className="relative xl:col-span-5 overflow-hidden flex flex-col items-center justify-between min-h-[450px] p-6"
        >
          <img
            src={heroBackdrop}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-obsidian-950/35 via-transparent to-obsidian-950/90" />

          {/* Top pose toolbar */}
          <div className="relative z-10 flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex rounded-xl border border-white/10 bg-obsidian-950/70 p-1 backdrop-blur-md">
              {(['idle', 'walk', 'wave'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setPose(p)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                    pose === p ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setAutoRotate((v) => !v)}
                className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  autoRotate
                    ? 'border-cyan-400/35 bg-cyan-400/15 text-cyan-200'
                    : 'border-white/10 bg-obsidian-950/70 text-slate-400'
                }`}
                title="Toggle auto rotation"
              >
                <RotateCw className={`h-3.5 w-3.5 ${autoRotate ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
              </button>
              <label className="btn-secondary py-1.5 px-2.5 text-[11px] cursor-pointer">
                <Upload className="h-3.5 w-3.5 text-cyan-300" />
                Skin PNG
                <input type="file" accept="image/png" onChange={handleSkinUpload} className="hidden" />
              </label>
            </div>
          </div>

          {/* 3D Minecraft Player */}
          <div className="relative z-10 my-2">
            <MinecraftPlayer3D
              skinUrl={skinSrc}
              username={activeAccount?.username ?? 'JABAZ Preview'}
              pose={pose}
              scale={1.08}
              autoRotate={autoRotate}
            />
          </div>

          {/* Bottom hint & cosmetic link */}
          <div className="relative z-10 flex w-full items-center justify-between text-[11px] text-slate-400">
            <span>Drag character to rotate 360°</span>
            <Link to="/cosmetics" className="font-medium text-cyan-300 hover:underline">
              Open 3D Cosmetics →
            </Link>
          </div>
        </GlassCard>

        {/* RIGHT: Launch Cockpit */}
        <div className="xl:col-span-7 space-y-5">
          {!active ? (
            <EmptyState
              icon={<Play className="h-5 w-5" />}
              title="Koi profile ready nahi hai"
              description="Versions page se Minecraft Vanilla, Fabric, Forge, NeoForge ya Quilt install karke pehla profile banao."
              action={
                <Link to="/versions" className="btn-primary">
                  Install First Version
                </Link>
              }
            />
          ) : (
            <GlassCard elevated className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-md border border-cyan-400/30 bg-cyan-400/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                      {active.loader}
                    </span>
                    <span className="text-xs font-mono text-slate-400">
                      MC {active.minecraft_version}
                      {active.loader_version ? ` • ${active.loader_version}` : ''}
                    </span>
                  </div>
                  <h2 className="mt-1.5 font-display text-2xl font-bold text-white">{active.name}</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {active.resolution_width}×{active.resolution_height}
                    {active.fullscreen ? ' (Fullscreen)' : ''} • Playtime: {formatDuration(active.play_time_seconds)}
                  </p>
                </div>

                <select
                  aria-label="Choose profile"
                  value={active.id}
                  onChange={(e) => setSelectedProfileId(e.target.value)}
                  className="input-glass w-auto min-w-[200px] py-2 text-xs"
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id} className="bg-obsidian-900">
                      {p.name} ({p.minecraft_version})
                    </option>
                  ))}
                </select>
              </div>

              {/* Quick Connect + Huge PLAY button */}
              <div className="grid gap-3 sm:grid-cols-5 items-end">
                <div className="sm:col-span-3">
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Quick Connect Multiplayer Server (optional)
                  </label>
                  <input
                    value={quickConnect}
                    onChange={(e) => setQuickConnect(e.target.value)}
                    placeholder="play.example.com:25565"
                    className="input-glass py-3"
                  />
                </div>
                <button
                  onClick={() => void launch()}
                  disabled={launching || isRunning}
                  className="btn-play-hero sm:col-span-2 w-full"
                >
                  <Play className="h-5 w-5 fill-current" />
                  {isRunning ? 'RUNNING' : launching ? 'STARTING...' : 'PLAY NOW'}
                </button>
              </div>

              {/* Saved Servers quick chips */}
              {servers.length > 0 && (
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Instant Join Servers
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {servers.slice(0, 6).map((srv) => (
                      <button
                        key={srv.id}
                        onClick={() => void launch(`${srv.address}:${srv.port}`)}
                        className="btn-secondary py-1.5 text-xs"
                      >
                        <Server className="h-3.5 w-3.5 text-cyan-300" />
                        {srv.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* RAM Gauge */}
              <div className="rounded-xl border border-white/[0.07] bg-obsidian-950/50 p-3.5">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <MemoryStick className="h-3.5 w-3.5 text-violet-300" />
                    Allocated Heap Memory
                  </span>
                  <span className="font-mono font-semibold text-cyan-200">
                    {active.ram_min_mb} MB – {active.ram_max_mb} MB
                    {system ? ` (${ramPct}% of ${(system.total_memory_mb / 1024).toFixed(0)} GB)` : ''}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-500 transition-all"
                    style={{ width: `${ramPct}%` }}
                  />
                </div>
              </div>

              {/* Utility Action Dock */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <button
                  onClick={() =>
                    void api
                      .openFolderInOs(active.game_dir)
                      .catch((e) => pushToast({ kind: 'error', title: 'Folder error', message: extractErrorMessage(e) }))
                  }
                  className="btn-secondary flex-col gap-1 py-2.5 text-[11px]"
                >
                  <FolderOpen className="h-4 w-4 text-cyan-300" /> Folder
                </button>
                <button
                  onClick={() => void handleRepair()}
                  disabled={repairing}
                  className="btn-secondary flex-col gap-1 py-2.5 text-[11px]"
                >
                  <RefreshCw className={`h-4 w-4 text-blue-300 ${repairing ? 'animate-spin' : ''}`} /> Repair
                </button>
                <Link to="/mods" className="btn-secondary flex-col gap-1 py-2.5 text-[11px]">
                  <Puzzle className="h-4 w-4 text-violet-300" /> Mods
                </Link>
                <Link to="/performance" className="btn-secondary flex-col gap-1 py-2.5 text-[11px]">
                  <Gauge className="h-4 w-4 text-emerald-300" /> Perf Lab
                </Link>
                <Link to="/pvp-client" className="btn-secondary flex-col gap-1 py-2.5 text-[11px]">
                  <Shield className="h-4 w-4 text-amber-300" /> PvP HUD
                </Link>
              </div>
            </GlassCard>
          )}

          {/* Pre-Launch Readiness Checklist */}
          <GlassCard className="grid gap-2.5 sm:grid-cols-2 p-4">
            {checklist.map((item) => (
              <Link
                key={item.label}
                to={item.to}
                className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.03] px-3.5 py-2.5 text-xs transition hover:border-cyan-400/30 hover:bg-white/[0.06]"
              >
                <span className="truncate font-medium text-slate-200">{item.label}</span>
                {item.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0 text-amber-300" />
                )}
              </Link>
            ))}
          </GlassCard>

          {runningSessions.length > 0 && (
            <GlassCard className="border-emerald-400/30 bg-emerald-400/[0.07] flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-emerald-200">
                <Wrench className="h-4 w-4" />
                {runningSessions.length} active Minecraft instance(s) running
              </div>
              <div className="flex gap-2">
                {runningSessions.map((s) => (
                  <span key={s.profile_id} className="rounded-lg bg-emerald-500/20 px-2.5 py-1 font-mono text-emerald-100">
                    {s.profile_name} • PID {s.pid}
                  </span>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      </div>

      {/* Live Game Console */}
      <GlassCard>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Terminal className="h-4 w-4 text-cyan-300" />
            Live Game Console ({filteredLogs.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={logQuery}
              onChange={(e) => setLogQuery(e.target.value)}
              placeholder="Filter logs..."
              className="input-glass w-44 py-1.5 text-xs"
            />
            <div className="flex rounded-lg border border-white/10 bg-white/[0.04] p-0.5 text-[11px]">
              {(['all', 'errors'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setLogFilter(f)}
                  className={`rounded-md px-2.5 py-1 capitalize ${
                    logFilter === f ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                const text = filteredLogs.map((l) => l.line).join('\n');
                void navigator.clipboard?.writeText(text);
                pushToast({ kind: 'info', title: 'Logs copied' });
              }}
              className="btn-secondary py-1.5 text-xs"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button onClick={clearGameLogs} className="btn-secondary py-1.5 text-xs">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="h-56 overflow-y-auto rounded-xl border border-white/[0.06] bg-obsidian-950/85 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
          {filteredLogs.length === 0 ? (
            <span className="text-slate-500">
              Minecraft stdout/stderr logs live stream honge jab koi profile launch hoga.
            </span>
          ) : (
            filteredLogs.map((l, idx) => (
              <div
                key={idx}
                className={l.stream === 'stderr' ? 'text-rose-300' : 'text-slate-300'}
              >
                {l.line}
              </div>
            ))
          )}
        </div>
      </GlassCard>
    </div>
  );
}
