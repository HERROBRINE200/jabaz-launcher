import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  Download,
  FolderOpen,
  Gauge,
  Home,
  Layers,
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
  XCircle,
} from 'lucide-react';
import { MinecraftPlayer3D, type PlayerPose } from '@/components/player/MinecraftPlayer3D';
import {
  EmptyState,
  FloatingSubDock,
  GlassCard,
  GlassTabs,
  PageHeader,
  StatusPulse,
} from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatDuration } from '@/lib/format';
import { SKIN_PRESETS } from '@/lib/skinPresets';
import type { JavaCompatibility, ServerEntry } from '@/types';

export function PlayPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const accounts = useLauncherStore((s) => s.accounts);
  const refreshAccounts = useLauncherStore((s) => s.refreshAccounts);
  const runningSessions = useLauncherStore((s) => s.runningSessions);
  const gameLogs = useLauncherStore((s) => s.gameLogs);
  const clearGameLogs = useLauncherStore((s) => s.clearGameLogs);
  const refreshRunningSessions = useLauncherStore((s) => s.refreshRunningSessions);
  const localPreviewSkin = useLauncherStore((s) => s.localPreviewSkin);
  const setLocalPreviewSkin = useLauncherStore((s) => s.setLocalPreviewSkin);
  const selectedSkinPreset = useLauncherStore((s) => s.selectedSkinPreset);
  const setSelectedSkinPreset = useLauncherStore((s) => s.setSelectedSkinPreset);
  const skinModelType = useLauncherStore((s) => s.skinModelType);
  const setSkinModelType = useLauncherStore((s) => s.setSkinModelType);
  const skinLayers = useLauncherStore((s) => s.skinLayers);
  const setAllSkinOuterLayers = useLauncherStore((s) => s.setAllSkinOuterLayers);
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

  const outerLayersOn = skinLayers.hat || skinLayers.jacket || skinLayers.sleeves || skinLayers.pants;

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.listServers().then(setServers).catch(() => {});
  }, []);

  const activeMcVersion = active?.minecraft_version;
  useEffect(() => {
    if (!isTauriRuntime() || !activeMcVersion) {
      setJavaCompat(null);
      return;
    }
    api
      .checkJavaCompatibility(activeMcVersion)
      .then(setJavaCompat)
      .catch(() => setJavaCompat(null));
  }, [activeMcVersion]);

  async function launch(addr?: string) {
    if (!active) return;
    if (!isTauriRuntime()) {
      pushToast({ kind: 'warning', title: 'Desktop app required to launch Minecraft' });
      return;
    }
    setLaunching(true);
    try {
      if (!activeAccount) {
        await api.createOfflineAccount('JabazPlayer');
        await refreshAccounts();
      }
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

  function handleSkinFile(file: File | undefined) {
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
        setAllSkinOuterLayers(true);
        pushToast({
          kind: 'success',
          title: '3D skin & outer layers loaded!',
          message: 'Drag & zoom karke saare 3D layers inspect karo.',
        });
      }
    };
    reader.readAsDataURL(file);
  }

  const filteredLogs = useMemo(() => {
    return gameLogs
      .filter((l) => (logFilter === 'errors' ? l.stream === 'stderr' || /error|exception|fatal/i.test(l.line) : true))
      .filter((l) => (logQuery.trim() ? l.line.toLowerCase().includes(logQuery.toLowerCase()) : true));
  }, [gameLogs, logFilter, logQuery]);

  const ramPct = active
    ? Math.min(100, Math.round((active.ram_max_mb / 16384) * 100))
    : 25;

  const checklist = [
    {
      label: activeAccount
        ? `${activeAccount.account_type === 'microsoft' || activeAccount.entitlement_verified ? 'Microsoft' : 'Cracked'}: ${activeAccount.username}`
        : 'Cracked / Microsoft Login ready',
      ok: Boolean(activeAccount),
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
          : `Java ${javaCompat.required_major}+ (auto-installs)`
        : 'Java auto-ready',
      ok: true,
      to: '/installations',
    },
    {
      label: active ? `RAM: ${active.ram_min_mb}–${active.ram_max_mb} MB` : 'RAM unconfigured',
      ok: Boolean(active && active.ram_max_mb >= 1024),
      to: '/performance',
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Play Cockpit"
        subtitle="3D character stage, pre-launch verification, quick-connect aur live console."
      />

      <div className="grid gap-4 xl:grid-cols-12">
        {/* LEFT: 3D Preview Stage */}
        <GlassCard
          elevated
          spotlight
          className="relative xl:col-span-5 flex flex-col items-center justify-between min-h-[450px] p-5"
        >
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <GlassTabs
              layoutId="play-pose-tabs"
              value={pose}
              onChange={setPose}
              tabs={[
                { id: 'idle', label: 'Idle' },
                { id: 'walk', label: 'Walk' },
                { id: 'run', label: 'Run' },
                { id: 'wave', label: 'Wave' },
                { id: 'fly', label: 'Fly' },
              ]}
            />
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setAutoRotate((v) => !v)}
                className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  autoRotate
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-white'
                    : 'border-white/15 bg-white/[0.05] text-zinc-400'
                }`}
                title="Toggle auto rotation"
              >
                <RotateCw className={`h-3.5 w-3.5 ${autoRotate ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
              </button>
              <label className="btn-secondary py-1.5 px-2.5 text-[11px] cursor-pointer">
                <Upload className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                Skin PNG
                <input
                  type="file"
                  accept="image/png"
                  onChange={(e) => {
                    handleSkinFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div
            className="my-1 flex flex-col items-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleSkinFile(e.dataTransfer.files?.[0]);
            }}
          >
            <MinecraftPlayer3D
              skinUrl={skinSrc}
              username={activeAccount?.username ?? 'JABAZ Player'}
              pose={pose}
              width={265}
              height={305}
              zoom={0.86}
              autoRotate={autoRotate}
              showPedestal={false}
            />
          </div>

          <div className="w-full space-y-2.5 border-t border-white/[0.08] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAllSkinOuterLayers(!outerLayersOn)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                    outerLayersOn
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-white'
                      : 'border-white/15 bg-white/[0.05] text-zinc-400'
                  }`}
                >
                  <Layers className="h-3 w-3" />
                  3D Layers: {outerLayersOn ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSkinModelType(
                      skinModelType === 'auto-detect'
                        ? 'default'
                        : skinModelType === 'default'
                          ? 'slim'
                          : 'auto-detect'
                    )
                  }
                  className="rounded-lg border border-white/15 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-white/[0.10]"
                >
                  Model: {skinModelType === 'auto-detect' ? 'Auto' : skinModelType === 'slim' ? 'Slim (3px)' : 'Classic (4px)'}
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {SKIN_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedSkinPreset(preset.id)}
                    title={preset.name}
                    className={`h-4 w-4 rounded-full border transition-transform ${
                      !localPreviewSkin && selectedSkinPreset === preset.id
                        ? 'scale-125 border-white shadow-md'
                        : 'border-white/30 opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: preset.accent }}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Drag to rotate • Scroll to zoom</span>
              <Link to="/cosmetics" className="font-semibold text-[var(--accent-primary)] hover:underline">
                Open Looks Studio →
              </Link>
            </div>
          </div>
        </GlassCard>

        {/* RIGHT: Launch Cockpit */}
        <div className="xl:col-span-7 space-y-4">
          {!active ? (
            <EmptyState
              icon={<Play className="h-5 w-5" />}
              title="Koi profile ready nahi hai"
              description="Versions mein jaakar Minecraft Vanilla, Fabric, Forge, NeoForge ya Quilt install karke pehla profile banao."
              action={
                <Link to="/versions" className="btn-primary text-xs">
                  Install First Version
                </Link>
              }
            />
          ) : (
            <GlassCard elevated spotlight className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                      {active.loader}
                    </span>
                    <span className="text-xs font-mono text-zinc-400">
                      MC {active.minecraft_version}
                      {active.loader_version ? ` • ${active.loader_version}` : ''}
                    </span>
                  </div>
                  <h2 className="mt-1.5 font-display text-2xl font-bold text-white">{active.name}</h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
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
                    <option key={p.id} value={p.id} className="bg-zinc-900">
                      {p.name} ({p.minecraft_version})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-5 items-end">
                <div className="sm:col-span-3">
                  <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                    Quick Connect Multiplayer Server (optional)
                  </label>
                  <input
                    value={quickConnect}
                    onChange={(e) => setQuickConnect(e.target.value)}
                    placeholder="play.example.com:25565"
                    className="input-glass py-2.5"
                  />
                </div>
                <button
                  onClick={() => void launch()}
                  disabled={launching || isRunning}
                  className="btn-play-hero sm:col-span-2 w-full"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {isRunning ? 'RUNNING' : launching ? 'STARTING...' : 'PLAY NOW'}
                </button>
              </div>

              {servers.length > 0 && (
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Instant Join Servers
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {servers.slice(0, 6).map((srv) => (
                      <button
                        key={srv.id}
                        onClick={() => void launch(`${srv.address}:${srv.port}`)}
                        className="btn-secondary py-1.5 text-xs"
                      >
                        <Server className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        {srv.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-white/[0.08] bg-black/30 p-3.5">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-zinc-300">
                    <MemoryStick className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                    Allocated Heap Memory
                  </span>
                  <span className="font-mono font-semibold text-white">
                    {active.ram_min_mb} MB – {active.ram_max_mb} MB
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${ramPct}%`, backgroundColor: 'var(--accent-primary)' }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <button
                  onClick={() =>
                    void api
                      .openFolderInOs(active.game_dir)
                      .catch((e) => pushToast({ kind: 'error', title: 'Folder error', message: extractErrorMessage(e) }))
                  }
                  className="btn-secondary flex-col gap-1 py-2 text-[11px]"
                >
                  <FolderOpen className="h-4 w-4 text-[var(--accent-primary)]" /> Folder
                </button>
                <button
                  onClick={() => void handleRepair()}
                  disabled={repairing}
                  className="btn-secondary flex-col gap-1 py-2 text-[11px]"
                >
                  <RefreshCw className={`h-4 w-4 text-sky-400 ${repairing ? 'animate-spin' : ''}`} /> Repair
                </button>
                <Link to="/mods" className="btn-secondary flex-col gap-1 py-2 text-[11px]">
                  <Puzzle className="h-4 w-4 text-emerald-400" /> Mods
                </Link>
                <Link to="/performance" className="btn-secondary flex-col gap-1 py-2 text-[11px]">
                  <Gauge className="h-4 w-4 text-amber-400" /> Perf Lab
                </Link>
                <Link to="/pvp-client" className="btn-secondary flex-col gap-1 py-2 text-[11px]">
                  <Shield className="h-4 w-4 text-violet-400" /> PvP HUD
                </Link>
              </div>
            </GlassCard>
          )}

          <GlassCard spotlight className="p-4">
            <div className="grid gap-2.5 sm:grid-cols-2">
              {checklist.map((item) => (
                <Link
                  key={item.label}
                  to={item.to}
                  className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-xs transition hover:border-white/25 hover:bg-white/[0.07]"
                >
                  <span className="truncate font-medium text-zinc-200">{item.label}</span>
                  {item.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-amber-400" />
                  )}
                </Link>
              ))}
            </div>
          </GlassCard>

          {runningSessions.length > 0 && (
            <GlassCard className="border-emerald-400/35 bg-emerald-400/[0.08] flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-emerald-200">
                <StatusPulse active color="emerald" />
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

      <GlassCard spotlight>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Terminal className="h-4 w-4 text-[var(--accent-primary)]" />
            Live Game Console ({filteredLogs.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={logQuery}
              onChange={(e) => setLogQuery(e.target.value)}
              placeholder="Filter logs..."
              className="input-glass w-44 py-1.5 text-xs"
            />
            <GlassTabs
              layoutId="play-log-filter"
              value={logFilter}
              onChange={setLogFilter}
              tabs={[
                { id: 'all', label: 'All' },
                { id: 'errors', label: 'Errors' },
              ]}
            />
            <button
              onClick={() => {
                const text = filteredLogs.map((l) => l.line).join('\n');
                void navigator.clipboard?.writeText(text);
                pushToast({ kind: 'info', title: 'Logs copied' });
              }}
              className="btn-secondary py-1.5 text-xs"
              aria-label="Copy logs"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button onClick={clearGameLogs} className="btn-secondary py-1.5 text-xs" aria-label="Clear logs">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="h-44 overflow-y-auto rounded-xl border border-white/[0.08] bg-black/50 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
          {filteredLogs.length === 0 ? (
            <span className="text-zinc-500">
              Minecraft stdout/stderr logs live stream honge jab koi profile launch hoga.
            </span>
          ) : (
            filteredLogs.map((l, idx) => (
              <div key={idx} className={l.stream === 'stderr' ? 'text-rose-300' : 'text-zinc-300'}>
                {l.line}
              </div>
            ))
          )}
        </div>
      </GlassCard>

      <FloatingSubDock
        layoutId="play-hub-dock"
        items={[
          { id: 'overview', label: 'Overview', icon: Home, to: '/home' },
          { id: 'cockpit', label: 'Play Cockpit', icon: Play, to: '/play', active: true },
          { id: 'perf', label: 'Performance', icon: Gauge, to: '/performance' },
          { id: 'downloads', label: 'Downloads', icon: Download, to: '/downloads' },
        ]}
      />
    </div>
  );
}
