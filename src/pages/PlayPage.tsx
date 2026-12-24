import { useEffect, useState } from 'react';
import { FolderOpen, Play, Server, Terminal, Trash2 } from 'lucide-react';
import { EmptyState, GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatDuration } from '@/lib/format';
import type { ServerEntry } from '@/types';

export function PlayPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const runningSessions = useLauncherStore((s) => s.runningSessions);
  const gameLogs = useLauncherStore((s) => s.gameLogs);
  const clearGameLogs = useLauncherStore((s) => s.clearGameLogs);
  const refreshRunningSessions = useLauncherStore((s) => s.refreshRunningSessions);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [servers, setServers] = useState<ServerEntry[]>([]);
  const [quickConnect, setQuickConnect] = useState('');
  const [launching, setLaunching] = useState(false);

  const active = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.listServers().then(setServers).catch(() => {});
  }, []);

  async function launch(addr?: string) {
    if (!active) return;
    setLaunching(true);
    try {
      await api.launchProfile(active.id, addr ?? (quickConnect.trim() || undefined));
      await refreshRunningSessions();
      pushToast({ kind: 'success', title: 'Launching', message: `Started ${active.name}` });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Launch failed', message: extractErrorMessage(err) });
    } finally {
      setLaunching(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Play"
        subtitle="Select a profile, optionally quick-connect to a server, and monitor live game output."
      />

      {!active ? (
        <EmptyState
          icon={<Play className="h-5 w-5" />}
          title="No playable profile"
          description="Create and install a Minecraft version from the Versions page first."
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          <GlassCard elevated className="lg:col-span-2 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold text-white">{active.name}</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Minecraft {active.minecraft_version} • {active.loader}
                  {active.loader_version ? ` ${active.loader_version}` : ''} • RAM{' '}
                  {active.ram_min_mb}–{active.ram_max_mb} MB • {active.resolution_width}×
                  {active.resolution_height}
                </p>
              </div>
              <button
                onClick={() => api.openFolderInOs(active.game_dir).catch((e) => pushToast({ kind: 'error', title: 'Could not open folder', message: extractErrorMessage(e) }))}
                className="btn-secondary text-xs"
              >
                <FolderOpen className="h-4 w-4" />
                Open Folder
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Active Profile
                </label>
                <select
                  value={active.id}
                  onChange={(e) => setSelectedProfileId(e.target.value)}
                  className="input-glass"
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id} className="bg-obsidian-900">
                      {p.name} ({p.minecraft_version} • {p.loader})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Quick Connect Server (optional)
                </label>
                <input
                  value={quickConnect}
                  onChange={(e) => setQuickConnect(e.target.value)}
                  placeholder="play.example.com:25565"
                  className="input-glass"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => launch()}
                disabled={launching || runningSessions.some((s) => s.profile_id === active.id)}
                className="btn-primary px-8 py-3 text-base"
              >
                <Play className="h-5 w-5 fill-current" />
                {runningSessions.some((s) => s.profile_id === active.id)
                  ? 'Game Running'
                  : launching
                    ? 'Starting...'
                    : 'Launch Profile'}
              </button>
              <span className="badge-glass">
                Total Playtime: {formatDuration(active.play_time_seconds)}
              </span>
            </div>

            {servers.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-medium text-slate-400">Saved Server Quick Launch</p>
                <div className="flex flex-wrap gap-2">
                  {servers.slice(0, 6).map((srv) => (
                    <button
                      key={srv.id}
                      onClick={() => launch(`${srv.address}:${srv.port}`)}
                      className="btn-secondary py-1.5 text-xs"
                    >
                      <Server className="h-3.5 w-3.5 text-cyan-300" />
                      {srv.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </GlassCard>

          <GlassCard className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-100">Active Sessions</h3>
            {runningSessions.length === 0 ? (
              <p className="text-xs text-slate-400">No Minecraft instances currently running.</p>
            ) : (
              runningSessions.map((s) => (
                <div
                  key={s.profile_id}
                  className="rounded-xl border border-emerald-400/25 bg-emerald-400/10 p-3 text-xs"
                >
                  <p className="font-semibold text-emerald-200">{s.profile_name}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-emerald-300/80">
                    PID {s.pid} • {s.version_id}
                  </p>
                </div>
              ))
            )}
          </GlassCard>
        </div>
      )}

      {/* Live console output */}
      <GlassCard>
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Terminal className="h-4 w-4 text-cyan-300" />
            Live Game Console
          </div>
          <button onClick={clearGameLogs} className="btn-secondary py-1.5 text-xs">
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
        <div className="h-64 overflow-y-auto rounded-xl border border-white/[0.06] bg-obsidian-950/80 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
          {gameLogs.length === 0 ? (
            <span className="text-slate-500">
              Game stdout/stderr logs will stream here when a profile launches.
            </span>
          ) : (
            gameLogs.map((l, idx) => (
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
