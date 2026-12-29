import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Download,
  Gamepad2,
  Gauge,
  Home,
  Layers,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { MinecraftPlayer3D } from '@/components/player/MinecraftPlayer3D';
import { FloatingSubDock, GlassCard, Modal, StatusPulse } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatDate, formatDuration } from '@/lib/format';
import { SKIN_PRESETS } from '@/lib/skinPresets';
import type { VersionSummary } from '@/types';

const FALLBACK_VERSIONS: { id: string; type: string; releaseTime: string }[] = [
  { id: '26.4.1', type: 'release', releaseTime: '2026-12-01' },
  { id: '26.3', type: 'release', releaseTime: '2026-09-01' },
  { id: '26.2', type: 'release', releaseTime: '2026-06-01' },
  { id: '26.1', type: 'release', releaseTime: '2026-03-01' },
  { id: '1.21.11', type: 'release', releaseTime: '2025-12-01' },
  { id: '1.21.10', type: 'release', releaseTime: '2025-10-01' },
  { id: '1.21.8', type: 'release', releaseTime: '2025-07-01' },
  { id: '1.21.5', type: 'release', releaseTime: '2025-03-25' },
  { id: '1.21.4', type: 'release', releaseTime: '2024-12-03' },
  { id: '1.21.3', type: 'release', releaseTime: '2024-10-23' },
  { id: '1.21.1', type: 'release', releaseTime: '2024-08-08' },
  { id: '1.21', type: 'release', releaseTime: '2024-06-13' },
  { id: '1.20.6', type: 'release', releaseTime: '2024-04-29' },
  { id: '1.20.4', type: 'release', releaseTime: '2023-12-07' },
  { id: '1.20.2', type: 'release', releaseTime: '2023-09-21' },
  { id: '1.20.1', type: 'release', releaseTime: '2023-06-12' },
  { id: '1.19.4', type: 'release', releaseTime: '2023-03-14' },
  { id: '1.19.2', type: 'release', releaseTime: '2022-08-05' },
  { id: '1.18.2', type: 'release', releaseTime: '2022-02-28' },
  { id: '1.17.1', type: 'release', releaseTime: '2021-07-06' },
  { id: '1.16.5', type: 'release', releaseTime: '2021-01-15' },
  { id: '1.15.2', type: 'release', releaseTime: '2020-01-21' },
  { id: '1.14.4', type: 'release', releaseTime: '2019-07-19' },
  { id: '1.13.2', type: 'release', releaseTime: '2018-10-22' },
  { id: '1.12.2', type: 'release', releaseTime: '2017-09-18' },
  { id: '1.11.2', type: 'release', releaseTime: '2016-12-21' },
  { id: '1.10.2', type: 'release', releaseTime: '2016-06-23' },
  { id: '1.9.4', type: 'release', releaseTime: '2016-05-10' },
  { id: '1.8.9', type: 'release', releaseTime: '2015-12-09' },
  { id: '1.7.10', type: 'release', releaseTime: '2014-06-26' },
  { id: '1.6.4', type: 'release', releaseTime: '2013-09-19' },
  { id: '1.5.2', type: 'release', releaseTime: '2013-05-02' },
  { id: '1.4.7', type: 'release', releaseTime: '2013-01-09' },
  { id: '1.3.2', type: 'release', releaseTime: '2012-08-16' },
  { id: '1.2.5', type: 'release', releaseTime: '2012-04-04' },
  { id: '1.1', type: 'release', releaseTime: '2012-01-12' },
  { id: '1.0', type: 'release', releaseTime: '2011-11-18' },
  { id: 'b1.7.3', type: 'old_beta', releaseTime: '2011-07-08' },
  { id: 'a1.2.6', type: 'old_alpha', releaseTime: '2010-12-03' },
  { id: 'rd-132211', type: 'old_alpha', releaseTime: '2009-05-13' },
];
const QUICK_LOADERS = ['vanilla', 'fabric', 'forge', 'neoforge', 'quilt'] as const;

export function HomePage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const refreshProfiles = useLauncherStore((s) => s.refreshProfiles);
  const accounts = useLauncherStore((s) => s.accounts);
  const refreshAccounts = useLauncherStore((s) => s.refreshAccounts);
  const downloads = useLauncherStore((s) => s.downloads);
  const crashes = useLauncherStore((s) => s.crashes);
  const installBanner = useLauncherStore((s) => s.installBanner);
  const runningSessions = useLauncherStore((s) => s.runningSessions);
  const localPreviewSkin = useLauncherStore((s) => s.localPreviewSkin);
  const selectedSkinPreset = useLauncherStore((s) => s.selectedSkinPreset);
  const setSelectedSkinPreset = useLauncherStore((s) => s.setSelectedSkinPreset);
  const refreshRunningSessions = useLauncherStore((s) => s.refreshRunningSessions);
  const pushToast = useLauncherStore((s) => s.pushToast);
  const openLoginModal = useLauncherStore((s) => s.openLoginModal);

  const [launching, setLaunching] = useState(false);
  const [latestRelease, setLatestRelease] = useState<string | null>(null);
  const [manifestVersions, setManifestVersions] = useState<VersionSummary[]>([]);
  const [loadingManifest, setLoadingManifest] = useState(false);
  const [quickSetupOpen, setQuickSetupOpen] = useState(false);
  const [quickVersion, setQuickVersion] = useState<string>('1.21.4');
  const [quickVersionFilter, setQuickVersionFilter] = useState<'all' | 'release' | 'other'>('all');
  const [quickVersionSearch, setQuickVersionSearch] = useState('');
  const [quickLoader, setQuickLoader] = useState<string>('vanilla');
  const [quickFpsBoost, setQuickFpsBoost] = useState<boolean>(true);
  const [playerModalOpen, setPlayerModalOpen] = useState(false);
  const [playerNameInput, setPlayerNameInput] = useState('JabazPlayer');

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

  async function loadQuickVersions(force = false) {
    if (!isTauriRuntime()) return;
    setLoadingManifest(true);
    try {
      const cat = await api.fetchVersionManifest(force);
      setLatestRelease(cat.latest.release);
      setManifestVersions(cat.versions);
      if (cat.latest.release) {
        setQuickVersion((prev) => (prev === '1.21.4' ? cat.latest.release : prev));
      }
    } catch {
      // keep fallback list if offline
    } finally {
      setLoadingManifest(false);
    }
  }

  useEffect(() => {
    void loadQuickVersions(false);
  }, []);

  const allVersionsList = useMemo(() => {
    if (manifestVersions.length > 0) {
      return manifestVersions;
    }
    return FALLBACK_VERSIONS.map((v) => ({
      ...v,
      url: '',
      sha1: null,
      installed: false,
      java_major: null,
    }));
  }, [manifestVersions]);

  const filteredQuickVersions = useMemo(() => {
    const q = quickVersionSearch.trim().toLowerCase();
    return allVersionsList.filter((v) => {
      if (quickVersionFilter === 'release' && v.type !== 'release') return false;
      if (quickVersionFilter === 'other' && v.type === 'release') return false;
      if (q && !v.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allVersionsList, quickVersionFilter, quickVersionSearch]);

  async function launchProfileId(profileId: string, label: string, version: string) {
    setLaunching(true);
    try {
      await api.launchProfile(profileId);
      await refreshRunningSessions();
      pushToast({
        kind: 'success',
        title: 'Minecraft launch ho raha hai!',
        message: `${label} (${version}) started.`,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Launch fail hua', message: extractErrorMessage(err) });
    } finally {
      setLaunching(false);
    }
  }

  async function handlePlay() {
    if (!activeProfile) {
      setQuickSetupOpen(true);
      return;
    }
    if (!activeAccount) {
      setPlayerModalOpen(true);
      return;
    }
    if (!isTauriRuntime()) {
      pushToast({
        kind: 'warning',
        title: 'Desktop App Required',
        message: 'Minecraft launch karne ke liye JABAZ Client desktop app use karo.',
      });
      return;
    }
    await launchProfileId(activeProfile.id, activeProfile.name, activeProfile.minecraft_version);
  }

  async function handleQuickSetupAndLaunch(e: React.FormEvent) {
    e.preventDefault();
    if (!isTauriRuntime()) {
      setQuickSetupOpen(false);
      pushToast({
        kind: 'warning',
        title: 'Desktop App Required',
        message: 'Download & Play ke liye JABAZ Client desktop .exe run karo.',
      });
      return;
    }
    setLaunching(true);
    try {
      if (!activeAccount) {
        const name = playerNameInput.trim() || 'JabazPlayer';
        await api.createOfflineAccount(name);
        await refreshAccounts();
      }
      const report = await api.installMinecraftVersion(quickVersion, quickLoader);
      const profile = await api.createProfile({
        name: `MC ${quickVersion} (${quickLoader})`,
        minecraft_version: quickVersion,
        loader: quickLoader,
        loader_version: report.installation.loader_version ?? undefined,
      });
      if (quickFpsBoost) {
        await api.applyMaxFpsToProfile(profile.id, quickLoader !== 'vanilla').catch(() => {});
      }
      await refreshProfiles();
      setSelectedProfileId(profile.id);
      setQuickSetupOpen(false);
      await launchProfileId(profile.id, profile.name, profile.minecraft_version);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Setup / Launch fail hua', message: extractErrorMessage(err) });
      setLaunching(false);
    }
  }

  async function handleCreatePlayerAndLaunch(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProfile) return;
    setLaunching(true);
    try {
      await api.createOfflineAccount(playerNameInput.trim() || 'JabazPlayer');
      await refreshAccounts();
      setPlayerModalOpen(false);
      await launchProfileId(activeProfile.id, activeProfile.name, activeProfile.minecraft_version);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Player setup fail hua', message: extractErrorMessage(err) });
      setLaunching(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Top Launcher Bar & Quick Launch */}
      <GlassCard elevated spotlight className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-display text-xl font-bold text-white">
                {activeAccount ? `Welcome back, ${activeAccount.username}` : 'JABAZ Client'}
              </h1>
              <span className="rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-300">
                {latestRelease ? `MC ${latestRelease}` : 'v1.2.5'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              {activeProfile
                ? `${activeProfile.name} • ${activeProfile.minecraft_version} (${activeProfile.loader.toUpperCase()})`
                : 'Click PLAY to quick-install Minecraft and jump straight in.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => openLoginModal('cracked')}
              className="btn-secondary text-xs"
            >
              <UserPlus className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              {activeAccount ? `${activeAccount.username}` : 'Login (Cracked / MS)'}
            </button>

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
                Browse Versions
              </Link>
            )}

            <button
              onClick={() => void handlePlay()}
              disabled={launching || isRunning}
              className="btn-play-hero"
            >
              <Play className="h-4 w-4 fill-current" />
              {isRunning ? 'RUNNING' : launching ? 'LAUNCHING...' : 'PLAY'}
            </button>
          </div>
        </div>

        {/* 4 Clean Launcher-Only Metrics (Zero System Telemetry) */}
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4 sm:divide-x sm:divide-white/[0.08]">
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
          <button
            type="button"
            onClick={() => openLoginModal('cracked')}
            className="text-left transition hover:opacity-85 sm:px-4"
          >
            <p className="truncate font-display text-xl font-bold text-white">
              {activeAccount ? activeAccount.username : 'Not Logged In'}
            </p>
            <p className="text-[11px] text-[var(--accent-primary)]">
              {activeAccount
                ? `${activeAccount.account_type === 'microsoft' || activeAccount.entitlement_verified ? 'Microsoft Account' : 'Cracked Account'} • Switch`
                : 'Click to Login (Cracked / MS)'}
            </p>
          </button>
          <div className="sm:pl-4">
            <p className="truncate font-display text-xl font-bold text-white">
              {activeProfile ? `${activeProfile.minecraft_version} (${activeProfile.loader})` : 'Ready'}
            </p>
            <p className="text-[11px] text-zinc-400">Active Build</p>
          </div>
        </div>
      </GlassCard>

      {/* Main 3-Column Bento Grid */}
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
              <div className="flex flex-col items-center justify-center py-14 text-center">
                <Layers className="mb-2.5 h-8 w-8 text-zinc-500" />
                <p className="text-sm font-semibold text-zinc-200">No profile data</p>
                <p className="mt-1 text-xs text-zinc-400">
                  Create your first Vanilla, Fabric, Forge, or NeoForge profile.
                </p>
                <button
                  type="button"
                  onClick={() => void handlePlay()}
                  className="btn-primary mt-4 py-1.5 text-xs"
                >
                  Quick Install &amp; Play
                </button>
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

        {/* CENTER: Launcher Hub & Quick Ecosystem Links (Zero System Info) */}
        <GlassCard spotlight className="lg:col-span-5 flex flex-col justify-between min-h-[370px]">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-white">Launcher Ecosystem</h2>
                <p className="text-[11px] text-zinc-400">Mods, PvP client &amp; quick tools</p>
              </div>
              <Gamepad2 className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-black/35 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">
                  {isRunning
                    ? 'Minecraft Session Active'
                    : installBanner
                      ? `Installing ${installBanner.version} (${installBanner.loader})`
                      : activeProfile
                        ? `${activeProfile.name} Ready`
                        : 'Ready for First Launch'}
                </span>
                <span className="rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                  {activeAccount ? activeAccount.username : 'Local / MS'}
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                {installBanner
                  ? `${installBanner.detail} (${installBanner.percent}%)`
                  : activeProfile
                    ? `Minecraft ${activeProfile.minecraft_version} • ${activeProfile.ram_min_mb}–${activeProfile.ram_max_mb} MB Heap`
                    : 'Click PLAY above to download Minecraft & compatible Java automatically.'}
              </p>
              {installBanner && (
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${installBanner.percent}%`,
                      backgroundColor: 'var(--accent-primary)',
                    }}
                  />
                </div>
              )}
            </div>

            {/* Quick Ecosystem Bento Grid */}
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {[
                { to: '/mods', label: 'Explore Mods', sub: 'Modrinth & CurseForge' },
                { to: '/pvp-client', label: 'PvP Client HUD', sub: 'Modules & crosshair' },
                { to: '/performance', label: 'Performance Lab', sub: 'RAM & JVM presets' },
                { to: '/servers', label: 'Server Manager', sub: 'Live server status' },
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

      {/* Quick Setup & Play Modal when no profile exists yet */}
      <Modal
        open={quickSetupOpen}
        title="Quick Install & Launch Minecraft"
        description="Latest se lekar oldest tak koi bhi Minecraft version & loader select karo — auto-download hokar launch ho jayega."
        onClose={() => !launching && setQuickSetupOpen(false)}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleQuickSetupAndLaunch} className="space-y-4">
          {!activeAccount && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Player Name (Cracked Login)
              </label>
              <input
                required
                minLength={3}
                maxLength={16}
                value={playerNameInput}
                onChange={(e) => setPlayerNameInput(e.target.value)}
                placeholder="JabazPlayer"
                className="input-glass"
              />
            </div>
          )}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-zinc-300">
                Minecraft Version:{' '}
                <span className="ml-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                  {quickVersion}
                </span>
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-400">
                  {filteredQuickVersions.length} versions (Latest → Oldest)
                </span>
                {isTauriRuntime() && (
                  <button
                    type="button"
                    onClick={() => void loadQuickVersions(true)}
                    disabled={loadingManifest}
                    className="btn-secondary p-1.5 text-[11px]"
                    title="Refresh official version list"
                    aria-label="Refresh version list"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingManifest ? 'animate-spin' : ''}`} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  value={quickVersionSearch}
                  onChange={(e) => setQuickVersionSearch(e.target.value)}
                  placeholder="Search version (e.g. 26.4.1, 1.21.4, 1.16.5, 1.8.9, 1.0)..."
                  className="input-glass pl-8 py-2 text-xs"
                />
              </div>
              <div className="flex rounded-xl border border-white/10 bg-black/40 p-1">
                {([
                  { id: 'all', label: 'All' },
                  { id: 'release', label: 'Releases' },
                  { id: 'other', label: 'Snapshots / Old' },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setQuickVersionFilter(tab.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      quickVersionFilter === tab.id
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-white/[0.08] bg-black/35 p-1.5">
              {filteredQuickVersions.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">
                  No versions matched &ldquo;{quickVersionSearch}&rdquo;
                </p>
              ) : (
                filteredQuickVersions.map((v) => {
                  const selected = quickVersion === v.id;
                  const isLatestRel = latestRelease ? v.id === latestRelease : v.id === allVersionsList[0]?.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setQuickVersion(v.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition ${
                        selected
                          ? 'border border-[var(--accent-border)] bg-[var(--accent-soft)] text-white'
                          : 'border border-transparent text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-semibold">{v.id}</span>
                        <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                          {v.type}
                        </span>
                        {isLatestRel && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                            Latest
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-2 text-[11px] text-zinc-500">
                        <span>{formatDate(v.releaseTime)}</span>
                        {selected && <Check className="h-3.5 w-3.5 text-[var(--accent-primary)]" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">Mod Loader</label>
            <div className="grid grid-cols-5 gap-2">
              {QUICK_LOADERS.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setQuickLoader(l)}
                  className={`rounded-xl border py-2 text-xs font-medium capitalize transition ${
                    quickLoader === l
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-white'
                      : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:text-white'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-emerald-400/25 bg-emerald-500/[0.07] px-3 py-2 text-xs">
            <span className="text-zinc-200">
              <strong className="text-emerald-300">FPS Boost:</strong> Low-lag JVM + Max-FPS options
              {quickLoader !== 'vanilla' ? ' + Sodium/Lithium' : ''}
            </span>
            <input
              type="checkbox"
              checked={quickFpsBoost}
              onChange={(e) => setQuickFpsBoost(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={launching}
              onClick={() => setQuickSetupOpen(false)}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={launching} className="btn-primary">
              <Play className="h-3.5 w-3.5 fill-current" />
              {launching ? 'Installing & Launching...' : 'Install & Play'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Cracked / Microsoft Login Modal when profile exists but no account added yet */}
      <Modal
        open={playerModalOpen}
        title="Cracked Login (Instant Play)"
        description="Cracked servers, LAN & Singleplayer ke liye username daalo — ya Microsoft Login choose karo."
        onClose={() => !launching && setPlayerModalOpen(false)}
      >
        <form onSubmit={handleCreatePlayerAndLaunch} className="space-y-4">
          <input
            required
            minLength={3}
            maxLength={16}
            value={playerNameInput}
            onChange={(e) => setPlayerNameInput(e.target.value)}
            placeholder="JabazPlayer"
            className="input-glass"
          />
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setPlayerModalOpen(false);
                openLoginModal('microsoft');
              }}
              className="text-xs text-[var(--accent-primary)] hover:underline"
            >
              Use Microsoft Login →
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={launching}
                onClick={() => setPlayerModalOpen(false)}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" disabled={launching} className="btn-primary">
                <UserPlus className="h-3.5 w-3.5" />
                {launching ? 'Launching...' : 'Cracked Login & Play'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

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
