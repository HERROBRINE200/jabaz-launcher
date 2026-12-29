import React, { useEffect, useMemo, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowRight, Bell, Command, Download, Search, Terminal, User } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ALL_NAV_ITEMS, Sidebar } from './Sidebar';
import { LoginModal } from '@/components/auth/LoginModal';
import { Modal, StatusPulse, ToastStack } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, isTauriRuntime } from '@/lib/api';
import glassBackdrop from '@/assets/glass-backdrop.jpg';

export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const bootstrap = useLauncherStore((s) => s.bootstrap);
  const settings = useLauncherStore((s) => s.settings);
  const desktopConnected = useLauncherStore((s) => s.desktopConnected);
  const accounts = useLauncherStore((s) => s.accounts);
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const runningSessions = useLauncherStore((s) => s.runningSessions);
  const downloads = useLauncherStore((s) => s.downloads);
  const installBanner = useLauncherStore((s) => s.installBanner);
  const setInstallBanner = useLauncherStore((s) => s.setInstallBanner);
  const appendGameLog = useLauncherStore((s) => s.appendGameLog);
  const refreshDownloads = useLauncherStore((s) => s.refreshDownloads);
  const refreshRunningSessions = useLauncherStore((s) => s.refreshRunningSessions);
  const refreshCrashes = useLauncherStore((s) => s.refreshCrashes);
  const pushToast = useLauncherStore((s) => s.pushToast);
  const paletteOpen = useLauncherStore((s) => s.commandPaletteOpen);
  const setPaletteOpen = useLauncherStore((s) => s.setCommandPaletteOpen);
  const openLoginModal = useLauncherStore((s) => s.openLoginModal);

  const [paletteQuery, setPaletteQuery] = useState('');

  const activeAccount = accounts.find((a) => a.is_active) ?? accounts[0] ?? null;
  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;
  const isProfileRunning = activeProfile
    ? runningSessions.some((s) => s.profile_id === activeProfile.id)
    : false;
  const activeDownloadCount = downloads.filter(
    (d) => d.status === 'downloading' || d.status === 'queued'
  ).length;

  // Apply appearance preferences dynamically to document root.
  useEffect(() => {
    const root = document.documentElement;
    const glassPct = settings?.glass_intensity ?? 75;
    root.style.setProperty('--glass-opacity', String(0.38 + (glassPct / 100) * 0.34));
    root.style.setProperty('--glass-blur', `${Math.round(12 + (glassPct / 100) * 16)}px`);
    root.setAttribute('data-accent', settings?.accent_color ?? 'ember');
    root.classList.toggle('reduce-motion', Boolean(settings?.reduce_motion || settings?.animation_intensity === 'off'));
  }, [settings]);

  // Global Ctrl+K / Cmd+K Quick Jump Palette shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(!paletteOpen);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [paletteOpen, setPaletteOpen]);

  // Bootstrap store and attach real Tauri IPC event listeners.
  useEffect(() => {
    void bootstrap();
    if (!isTauriRuntime()) return;

    const cleanups: (() => void)[] = [];
    void (async () => {
      const u1 = await listen<{
        version: string;
        loader: string;
        stage: string;
        percent: number;
        detail: string;
      }>('install:progress', (e) => {
        if (e.payload.stage === 'done') {
          setInstallBanner(null);
          pushToast({ kind: 'success', title: 'Installation complete', message: e.payload.detail });
        } else {
          setInstallBanner(e.payload);
        }
      });
      cleanups.push(u1);

      const u2 = await listen('download:progress', () => {
        void refreshDownloads();
      });
      cleanups.push(u2);

      const u3 = await listen<{ profile_id: string; stream: string; line: string }>(
        'game:log',
        (e) => appendGameLog(e.payload)
      );
      cleanups.push(u3);

      const u4 = await listen<{ profile_id: string; exit_code: number | null; crashed: boolean }>(
        'game:exited',
        (e) => {
          void refreshRunningSessions();
          void api.setDiscordIdle().catch(() => {});
          if (e.payload.crashed) {
            void refreshCrashes();
            pushToast({
              kind: 'error',
              title: 'Minecraft exited unexpectedly',
              message: `Exit code: ${e.payload.exit_code ?? 'unknown'}. Check Crash Analyzer in Profiles.`,
            });
          } else {
            pushToast({ kind: 'info', title: 'Minecraft session closed' });
          }
        }
      );
      cleanups.push(u4);
    })();

    return () => {
      for (const un of cleanups) un();
    };
  }, [bootstrap, setInstallBanner, appendGameLog, refreshDownloads, refreshRunningSessions, refreshCrashes, pushToast]);

  const activeProfileName = activeProfile?.name ?? 'JABAZ Launcher';

  // Update Discord Rich Presence idle activity
  useEffect(() => {
    if (!isTauriRuntime() || !settings?.discord_rpc_enabled || !settings.discord_rpc_show_idle) {
      return;
    }
    const routeMap: Record<string, [string, string]> = {
      '/home': ['Using JABAZ Launcher V1', 'Now Playing • Ready to Play'],
      '/play': ['Using JABAZ Launcher V1', `Ready: ${activeProfileName}`],
      '/mods': ['Using JABAZ Launcher V1', 'Exploring Mods'],
      '/modpacks': ['Using JABAZ Launcher V1', 'Exploring Modpacks'],
      '/pvp-client': ['Using JABAZ Launcher V1', 'Customizing PvP HUD'],
      '/cosmetics': ['Using JABAZ Launcher V1', '3D Skins & Capes Studio'],
      '/performance': ['Using JABAZ Launcher V1', 'Performance Presets'],
      '/shaders': ['Using JABAZ Launcher V1', 'Exploring Shaders'],
      '/servers': ['Using JABAZ Launcher V1', 'Server Manager'],
    };
    const [details, st] = routeMap[location.pathname] ?? ['Using JABAZ Launcher V1', 'Now Playing'];
    void api.setDiscordActivity(details, st).catch(() => {});
  }, [location.pathname, settings?.discord_rpc_enabled, settings?.discord_rpc_show_idle, activeProfileName]);

  const filteredRoutes = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    if (!q) return ALL_NAV_ITEMS;
    return ALL_NAV_ITEMS.filter(
      (i) => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q)
    );
  }, [paletteQuery]);

  const showBgEffects = settings?.background_effects !== false;

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#08090c] text-zinc-100">
      {/* Subtle Blurred Atmospheric Minecraft Backdrop for Smoked Frosted Glass */}
      {showBgEffects && (
        <>
          <img
            src={glassBackdrop}
            alt=""
            aria-hidden="true"
            className="bg-breathe pointer-events-none fixed inset-0 z-0 h-full w-full object-cover opacity-[0.26] blur-[2px] saturate-110"
          />
          <div className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-[#08090c]/70 via-[#08090c]/60 to-[#08090c]/85" />
          <div
            className="ambient-orb ambient-orb-1 -top-24 left-1/3 h-80 w-80"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          />
          <div className="ambient-orb ambient-orb-2 bottom-0 right-12 h-80 w-80 bg-sky-500/20" />
        </>
      )}

      {/* Sleek Left Icon Rail */}
      <Sidebar />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Razor-Sharp Top Client Header */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-white/[0.08] bg-black/30 px-5 backdrop-blur-xl">
          <div className="flex min-w-0 items-center gap-3">
            <span className="font-display text-sm font-extrabold tracking-[0.14em] text-white">
              JABAZ <span className="text-[var(--accent-primary)]">CLIENT</span>
            </span>
            {!desktopConnected && (
              <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-0.5 text-[11px] text-amber-200">
                <AlertCircle className="h-3 w-3" />
                Preview mode
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Active Profile Pill */}
            <Link
              to="/play"
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.10] bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.09]"
            >
              <StatusPulse active={isProfileRunning || Boolean(activeProfile)} color={isProfileRunning ? 'emerald' : 'accent'} />
              <Terminal className="h-3 w-3 text-[var(--accent-primary)]" />
              <span className="truncate max-w-[200px]">
                {activeProfile
                  ? `${activeProfile.minecraft_version} • ${activeProfile.loader}`
                  : 'No profile'}
              </span>
            </Link>

            {/* Quick Jump Button */}
            <button
              type="button"
              onClick={() => {
                setPaletteQuery('');
                setPaletteOpen(true);
              }}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-white/[0.10] bg-white/[0.05] px-2.5 py-1 text-xs text-zinc-300 transition hover:border-white/25 hover:bg-white/[0.09]"
            >
              <Search className="h-3 w-3 text-zinc-400" />
              <kbd className="inline-flex items-center gap-0.5 font-mono text-[10px] text-zinc-400">
                <Command className="h-2.5 w-2.5" />K
              </kbd>
            </button>

            {/* Downloads Bell */}
            <Link
              to="/downloads"
              className="relative flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.10] bg-white/[0.05] text-zinc-300 transition hover:border-white/25 hover:text-white"
              aria-label="Downloads"
            >
              {installBanner ? (
                <Download className="h-3.5 w-3.5 animate-bounce text-[var(--accent-primary)]" />
              ) : (
                <Bell className="h-3.5 w-3.5" />
              )}
              {(activeDownloadCount > 0 || installBanner) && (
                <span
                  className="absolute -right-1 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full px-1 text-[9px] font-bold text-white"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  {installBanner ? `${installBanner.percent}%` : activeDownloadCount}
                </span>
              )}
            </Link>

            {/* Login / Account Pill */}
            <button
              type="button"
              onClick={() => openLoginModal('cracked')}
              className="flex items-center gap-2 rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-white transition hover:border-white/25 hover:bg-white/[0.11]"
            >
              <span
                className="flex h-4 w-4 items-center justify-center rounded text-white"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                <User className="h-2.5 w-2.5" />
              </span>
              <span>{activeAccount ? activeAccount.username : 'Login'}</span>
              {activeAccount && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                    activeAccount.account_type === 'microsoft' || activeAccount.entitlement_verified
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-200'
                  }`}
                >
                  {activeAccount.account_type === 'microsoft' || activeAccount.entitlement_verified
                    ? 'MS'
                    : 'Cracked'}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Scrollable route viewport */}
        <main className="flex-1 overflow-y-auto px-5 py-4">
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto max-w-[1380px] pb-4"
          >
            {children}
          </motion.div>
        </main>
      </div>

      {/* Quick Jump Command Palette */}
      <Modal
        open={paletteOpen}
        title="Quick Jump"
        description="Jump directly to any JABAZ Client section."
        onClose={() => setPaletteOpen(false)}
        maxWidth="max-w-lg"
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--accent-primary)]" />
            <input
              autoFocus
              value={paletteQuery}
              onChange={(e) => setPaletteQuery(e.target.value)}
              placeholder="Search sections (Play, Looks, Explore, PvP HUD, Settings...)"
              className="input-glass pl-9"
            />
          </div>
          <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
            {filteredRoutes.map(({ to, label, group, icon: Icon }) => (
              <button
                key={to}
                onClick={() => {
                  navigate(to);
                  setPaletteOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-left text-xs text-zinc-100 transition hover:border-white/25 hover:bg-white/[0.09]"
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span className="font-medium">{label}</span>
                  <span className="text-[10px] uppercase tracking-wider text-zinc-500">{group}</span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
              </button>
            ))}
          </div>
        </div>
      </Modal>

      <LoginModal />
      <ToastStack />
    </div>
  );
}
