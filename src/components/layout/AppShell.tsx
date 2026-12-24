import React, { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Download, Terminal, User } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { ToastStack } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, isTauriRuntime } from '@/lib/api';
import heroBackdrop from '@/assets/hero-backdrop.webp';

export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const bootstrap = useLauncherStore((s) => s.bootstrap);
  const settings = useLauncherStore((s) => s.settings);
  const desktopConnected = useLauncherStore((s) => s.desktopConnected);
  const accounts = useLauncherStore((s) => s.accounts);
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const installBanner = useLauncherStore((s) => s.installBanner);
  const setInstallBanner = useLauncherStore((s) => s.setInstallBanner);
  const appendGameLog = useLauncherStore((s) => s.appendGameLog);
  const refreshDownloads = useLauncherStore((s) => s.refreshDownloads);
  const refreshRunningSessions = useLauncherStore((s) => s.refreshRunningSessions);
  const refreshCrashes = useLauncherStore((s) => s.refreshCrashes);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const activeAccount = accounts.find((a) => a.is_active) ?? accounts[0] ?? null;
  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;

  // Apply appearance preferences dynamically to document root.
  useEffect(() => {
    const root = document.documentElement;
    const glassPct = settings?.glass_intensity ?? 75;
    root.style.setProperty('--glass-opacity', String(0.35 + (glassPct / 100) * 0.42));
    root.style.setProperty('--glass-blur', `${Math.round(8 + (glassPct / 100) * 18)}px`);
    root.setAttribute('data-accent', settings?.accent_color ?? 'cyan');
    root.classList.toggle('reduce-motion', Boolean(settings?.reduce_motion || settings?.animation_intensity === 'off'));
  }, [settings]);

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
              message: `Exit code: ${e.payload.exit_code ?? 'unknown'}. Check Crash Analyzer in Installations.`,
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

  // Update Discord Rich Presence idle activity as user navigates inside the launcher.
  useEffect(() => {
    if (!isTauriRuntime() || !settings?.discord_rpc_enabled || !settings.discord_rpc_show_idle) {
      return;
    }
    const routeMap: Record<string, [string, string]> = {
      '/home': ['In Launcher', 'Home Dashboard'],
      '/play': ['Ready to Play', activeProfile ? `${activeProfile.name}` : 'JABAZ Launcher'],
      '/mods': ['Browsing Mods', 'Modrinth & CurseForge'],
      '/modpacks': ['Managing Modpacks', 'Custom & .mrpack'],
      '/pvp-client': ['Customizing PvP HUD', 'JABAZ Client Studio'],
      '/cosmetics': ['3D Cosmetic Studio', 'Customizing skin & cape'],
      '/performance': ['Performance Lab', 'Tuning JVM & RAM'],
      '/shaders': ['Browsing Shaders', 'Shader Manager'],
      '/servers': ['Server Manager', 'Checking servers'],
    };
    const [details, st] = routeMap[location.pathname] ?? ['In Launcher', 'JABAZ Launcher'];
    void api.setDiscordActivity(details, st).catch(() => {});
  }, [location.pathname, settings?.discord_rpc_enabled, settings?.discord_rpc_show_idle, activeProfile?.name]);

  const showBgEffects = settings?.background_effects !== false;

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-obsidian-950 text-slate-100">
      {/* Subtle architectural backdrop + restrained ambient lighting */}
      {showBgEffects && (
        <>
          <img
            src={heroBackdrop}
            alt=""
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0 h-full w-full object-cover opacity-[0.14]"
          />
          <div className="ambient-orb -top-32 -left-24 h-96 w-96 bg-cyan-500/35" />
          <div className="ambient-orb bottom-0 right-10 h-[28rem] w-[28rem] bg-violet-600/30" />
          <div className="ambient-orb top-1/3 left-1/2 h-80 w-80 bg-blue-600/20" />
        </>
      )}

      <Sidebar />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden p-3">
        {/* Compact translucent top context bar */}
        <header className="glass-panel mb-3 flex items-center justify-between gap-4 rounded-2xl px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-3 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 font-medium text-slate-200">
              <Terminal className="h-3.5 w-3.5 text-cyan-300" />
              {activeProfile
                ? `${activeProfile.name} • ${activeProfile.minecraft_version} (${activeProfile.loader})`
                : 'No profile selected'}
            </span>
            {!desktopConnected && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-amber-200">
                <AlertCircle className="h-3.5 w-3.5" />
                Browser preview mode — Tauri Rust backend inactive
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {installBanner && (
              <Link
                to="/downloads"
                className="flex items-center gap-2 rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-xs text-cyan-200"
              >
                <Download className="h-3.5 w-3.5 animate-pulse" />
                <span className="max-w-[200px] truncate">{installBanner.detail}</span>
                <span className="font-mono font-semibold">{installBanner.percent}%</span>
              </Link>
            )}
            <Link
              to="/accounts"
              className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08]"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-md bg-gradient-to-br from-cyan-400/30 to-violet-500/30 text-cyan-200">
                <User className="h-3 w-3" />
              </span>
              <span>{activeAccount ? activeAccount.username : 'Sign in'}</span>
            </Link>
          </div>
        </header>

        {/* Scrollable route viewport with smooth transition */}
        <main className="flex-1 overflow-y-auto px-1 pb-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="mx-auto max-w-[1380px]"
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <ToastStack />
    </div>
  );
}
