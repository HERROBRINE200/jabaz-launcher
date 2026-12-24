import { useEffect, useState } from 'react';
import { Archive, Film, FolderOpen, Image as ImageIcon, Info } from 'lucide-react';
import { EmptyState, GlassCard, Modal, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatBytes, formatDate } from '@/lib/format';
import type { MediaItem } from '@/types';

export function MediaPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [tab, setTab] = useState<'screenshots' | 'replays'>('screenshots');
  const [filterProfile, setFilterProfile] = useState('all');
  const [screenshots, setScreenshots] = useState<MediaItem[]>([]);
  const [replays, setReplays] = useState<MediaItem[]>([]);
  const [preview, setPreview] = useState<MediaItem | null>(null);

  async function refresh() {
    if (!isTauriRuntime()) return;
    const pid = filterProfile === 'all' ? undefined : filterProfile;
    const [ss, rp] = await Promise.all([
      api.listScreenshots(pid).catch(() => []),
      api.listReplays(pid).catch(() => []),
    ]);
    setScreenshots(ss);
    setReplays(rp);
  }

  useEffect(() => {
    void refresh();
  }, [filterProfile]);

  const items = tab === 'screenshots' ? screenshots : replays;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Replay & Screenshot Center"
        subtitle="Browse screenshots captured in your profiles and organize ReplayMod (.mcpr) files."
        actions={
          <>
            <select
              value={filterProfile}
              onChange={(e) => setFilterProfile(e.target.value)}
              className="input-glass w-auto py-2 text-xs"
            >
              <option value="all" className="bg-obsidian-900">All profiles</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id} className="bg-obsidian-900">
                  {p.name}
                </option>
              ))}
            </select>
            {filterProfile !== 'all' && (
              <button
                onClick={async () => {
                  try {
                    const out = await api.backupProfileMedia(filterProfile);
                    pushToast({ kind: 'success', title: 'Media backed up', message: out });
                  } catch (err) {
                    pushToast({ kind: 'error', title: 'Backup failed', message: extractErrorMessage(err) });
                  }
                }}
                className="btn-secondary text-xs"
              >
                <Archive className="h-3.5 w-3.5" /> Backup
              </button>
            )}
            <div className="flex rounded-xl border border-white/10 bg-white/[0.04] p-1">
              <button
                onClick={() => setTab('screenshots')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === 'screenshots' ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400'
                }`}
              >
                Screenshots ({screenshots.length})
              </button>
              <button
                onClick={() => setTab('replays')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === 'replays' ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400'
                }`}
              >
                Replays ({replays.length})
              </button>
            </div>
          </>
        }
      />

      {tab === 'replays' && (
        <GlassCard className="flex items-start gap-3 border-cyan-400/20 p-4 text-xs text-slate-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
          <span>
            JABAZ Launcher organizes and backs up existing <code className="font-mono text-cyan-200">.mcpr</code> replay archives created by supported mods such as <strong>ReplayMod</strong>. It does not bundle a fake built-in recorder.
          </span>
        </GlassCard>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={tab === 'screenshots' ? <ImageIcon className="h-5 w-5" /> : <Film className="h-5 w-5" />}
          title={tab === 'screenshots' ? 'No screenshots found' : 'No replay files found'}
          description={
            tab === 'screenshots'
              ? 'Press F2 in Minecraft to capture screenshots into your isolated profile directory.'
              : 'Install ReplayMod in a Fabric profile to record .mcpr files into replay_recordings/.'
          }
        />
      ) : tab === 'screenshots' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <GlassCard key={item.id} interactive className="p-3 space-y-2.5" onClick={() => setPreview(item)}>
              {item.preview_data_url ? (
                <img
                  src={item.preview_data_url}
                  alt={item.file_name}
                  className="aspect-video w-full rounded-xl object-cover"
                />
              ) : (
                <div className="flex aspect-video w-full items-center justify-center rounded-xl bg-white/[0.04] text-slate-500">
                  <ImageIcon className="h-6 w-6" />
                </div>
              )}
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-100">{item.file_name}</p>
                  <p className="text-[11px] text-slate-400">
                    {item.profile_name} • {formatDate(item.modified_at)}
                  </p>
                </div>
                <span className="font-mono text-[10px] text-slate-500">{formatBytes(item.size_bytes)}</span>
              </div>
            </GlassCard>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <GlassCard key={item.id} className="flex items-center justify-between gap-4">
              <div>
                <p className="font-display text-sm font-semibold text-slate-100">{item.file_name}</p>
                <p className="text-xs text-slate-400">
                  {item.profile_name} • {formatBytes(item.size_bytes)} • {formatDate(item.modified_at)}
                </p>
              </div>
              <button
                onClick={() => {
                  const dir = item.file_path.replace(/[\\/][^\\/]+$/, '');
                  void api.openFolderInOs(dir).catch(() => {});
                }}
                className="btn-secondary py-1.5 text-xs"
              >
                <FolderOpen className="h-3.5 w-3.5" /> Open Folder
              </button>
            </GlassCard>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(preview)}
        title={preview?.file_name ?? 'Preview'}
        onClose={() => setPreview(null)}
        maxWidth="max-w-4xl"
      >
        {preview && (
          <div className="space-y-3">
            {preview.preview_data_url && (
              <img
                src={preview.preview_data_url}
                alt={preview.file_name}
                className="max-h-[65vh] w-full rounded-xl object-contain bg-black/50"
              />
            )}
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{preview.profile_name} • {formatBytes(preview.size_bytes)}</span>
              <button
                onClick={() => {
                  const dir = preview.file_path.replace(/[\\/][^\\/]+$/, '');
                  void api.openFolderInOs(dir).catch(() => {});
                }}
                className="btn-secondary py-1.5 text-xs"
              >
                <FolderOpen className="h-3.5 w-3.5" /> Open Location
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
