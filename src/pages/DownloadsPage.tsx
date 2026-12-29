import { Download, Gauge, Home, Pause, Play, RefreshCw, Trash2, X } from 'lucide-react';
import { EmptyState, FloatingSubDock, GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage } from '@/lib/api';
import { formatBytes, formatDuration, formatSpeed } from '@/lib/format';

export function DownloadsPage() {
  const downloads = useLauncherStore((s) => s.downloads);
  const installBanner = useLauncherStore((s) => s.installBanner);
  const refreshDownloads = useLauncherStore((s) => s.refreshDownloads);
  const pushToast = useLauncherStore((s) => s.pushToast);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Download Center"
        subtitle="Track concurrent downloads, SHA-1/SHA-512 hash verification, speeds, retries, and resume state."
        actions={
          <>
            <button onClick={() => void refreshDownloads()} className="btn-secondary text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
            <button
              onClick={async () => {
                await api.clearCompletedDownloads().catch(() => {});
                await refreshDownloads();
              }}
              className="btn-secondary text-xs"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear Finished
            </button>
          </>
        }
      />

      {installBanner && (
        <GlassCard elevated className="space-y-2.5 border-cyan-400/30">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold text-cyan-200">
              Installing Minecraft {installBanner.version} ({installBanner.loader})
            </span>
            <span className="font-mono font-bold text-cyan-300">{installBanner.percent}%</span>
          </div>
          <p className="text-xs text-zinc-300">{installBanner.detail}</p>
          <div className="h-2 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all"
              style={{ width: `${installBanner.percent}%` }}
            />
          </div>
        </GlassCard>
      )}

      {downloads.length === 0 ? (
        <EmptyState
          icon={<Download className="h-5 w-5" />}
          title="Download queue is empty"
          description="Active and completed Minecraft assets, libraries, mods, shaders, and Java runtimes appear here."
        />
      ) : (
        <div className="space-y-3">
          {downloads.map((d) => {
            const pct =
              d.total_bytes && d.total_bytes > 0
                ? Math.min(100, Math.round((d.bytes_downloaded / d.total_bytes) * 100))
                : d.status === 'completed'
                  ? 100
                  : 0;
            return (
              <GlassCard key={d.id} className="space-y-2.5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-zinc-100">{d.label}</p>
                    <p className="text-[11px] text-zinc-400">
                      <span className="uppercase font-medium text-cyan-300">{d.status}</span>
                      {' • '}
                      {formatBytes(d.bytes_downloaded)}
                      {d.total_bytes ? ` / ${formatBytes(d.total_bytes)}` : ''}
                      {d.speed_bps > 0 ? ` • ${formatSpeed(d.speed_bps)}` : ''}
                      {d.eta_seconds ? ` • ETA ${formatDuration(d.eta_seconds)}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {d.status === 'downloading' && (
                      <>
                        <button
                          onClick={async () => {
                            try {
                              await api.pauseDownload(d.id);
                              await refreshDownloads();
                            } catch (err) {
                              pushToast({ kind: 'error', title: 'Pause failed', message: extractErrorMessage(err) });
                            }
                          }}
                          className="btn-secondary p-1.5"
                          aria-label="Pause download"
                        >
                          <Pause className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              await api.cancelDownload(d.id);
                              await refreshDownloads();
                            } catch (err) {
                              pushToast({ kind: 'error', title: 'Cancel failed', message: extractErrorMessage(err) });
                            }
                          }}
                          className="btn-danger p-1.5"
                          aria-label="Cancel download"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    {(d.status === 'paused' || d.status === 'failed' || d.status === 'cancelled') && (
                      <button
                        onClick={async () => {
                          try {
                            await api.retryDownload(d.id);
                            await refreshDownloads();
                          } catch (err) {
                            pushToast({ kind: 'error', title: 'Retry failed', message: extractErrorMessage(err) });
                          }
                        }}
                        className="btn-primary py-1.5 text-xs"
                      >
                        <Play className="h-3.5 w-3.5" /> {d.status === 'paused' ? 'Resume' : 'Retry'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full transition-all ${
                      d.status === 'failed'
                        ? 'bg-rose-400'
                        : d.status === 'completed'
                          ? 'bg-emerald-400'
                          : 'bg-gradient-to-r from-cyan-400 to-blue-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {d.error_message && (
                  <p className="text-[11px] text-rose-300">{d.error_message}</p>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}

      <FloatingSubDock
        layoutId="play-hub-dock"
        items={[
          { id: 'overview', label: 'Overview', icon: Home, to: '/home' },
          { id: 'cockpit', label: 'Play Cockpit', icon: Play, to: '/play' },
          { id: 'perf', label: 'Performance', icon: Gauge, to: '/performance' },
          { id: 'downloads', label: 'Downloads', icon: Download, to: '/downloads', active: true },
        ]}
      />
    </div>
  );
}
