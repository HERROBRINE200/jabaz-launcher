import { useEffect, useState } from 'react';
import { Download, Image as ImageIcon, Play, Plus, RefreshCw, Server, Star, Trash2, Upload } from 'lucide-react';
import { EmptyState, FloatingSubDock, GlassCard, GlassSwitch, Modal, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type { ServerEntry, ServerPingResult } from '@/types';

export function ServersPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;

  const [servers, setServers] = useState<ServerEntry[]>([]);
  const [pings, setPings] = useState<Record<string, ServerPingResult>>({});
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: '', address: '', port: 25565, favorite: false });

  async function load() {
    if (!isTauriRuntime()) return;
    setServers(await api.listServers().catch(() => []));
  }

  useEffect(() => {
    void load();
  }, []);

  async function handlePing(s: ServerEntry) {
    setPingingId(s.id);
    try {
      const res = await api.pingServer(s.address, s.port);
      setPings((prev) => ({ ...prev, [s.id]: res }));
    } catch (err) {
      pushToast({ kind: 'error', title: 'Ping failed', message: extractErrorMessage(err) });
    } finally {
      setPingingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Server Manager"
        subtitle="Organize multiplayer servers, ping live status on demand via Minecraft SLP TCP protocol, and quick-connect."
        actions={
          <>
            <button
              onClick={async () => {
                if (!isTauriRuntime()) return;
                try {
                  const json = await api.exportServersJson();
                  const blob = new Blob([json], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'jabaz-servers.json';
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                } catch (err) {
                  pushToast({ kind: 'error', title: 'Export failed', message: extractErrorMessage(err) });
                }
              }}
              className="btn-secondary text-xs"
            >
              <Download className="h-3.5 w-3.5" /> Export
            </button>
            <label className="btn-secondary text-xs cursor-pointer">
              <Upload className="h-3.5 w-3.5" /> Import
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    const txt = await f.text();
                    const count = await api.importServersJson(txt);
                    await load();
                    pushToast({ kind: 'success', title: `Imported ${count} server(s)` });
                  } catch (err) {
                    pushToast({ kind: 'error', title: 'Import failed', message: extractErrorMessage(err) });
                  }
                }}
              />
            </label>
            <button onClick={() => setAddOpen(true)} className="btn-primary text-xs">
              <Plus className="h-3.5 w-3.5" /> Add Server
            </button>
          </>
        }
      />

      {servers.length === 0 ? (
        <EmptyState
          icon={<Server className="h-5 w-5" />}
          title="No saved servers"
          description="Add your favorite Minecraft servers to check live status on demand and launch directly into multiplayer."
          action={
            <button onClick={() => setAddOpen(true)} className="btn-primary text-xs">
              Add your first server
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          {servers.map((s) => {
            const p = pings[s.id];
            return (
              <GlassCard key={s.id} className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  {p?.favicon ? (
                    <img src={p.favicon} alt="" className="h-11 w-11 rounded-xl" />
                  ) : (
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-cyan-300">
                      <Server className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate font-display text-sm font-semibold text-zinc-100">
                        {s.name}
                      </h3>
                      {s.favorite && <Star className="h-3.5 w-3.5 fill-amber-300 text-amber-300" />}
                    </div>
                    <p className="font-mono text-xs text-zinc-400">
                      {s.address}:{s.port}
                      {s.last_joined_at ? ` • Last joined ${formatDate(s.last_joined_at)}` : ''}
                    </p>
                    {p && (
                      <p className={`mt-0.5 text-[11px] ${p.online ? 'text-emerald-300' : 'text-rose-300'}`}>
                        {p.online
                          ? `Online • ${p.latency_ms}ms • ${p.players_online ?? '?'}/${p.players_max ?? '?'} players${p.version_name ? ` • ${p.version_name}` : ''}`
                          : p.error ?? 'Offline'}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => void handlePing(s)}
                    disabled={pingingId === s.id}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${pingingId === s.id ? 'animate-spin' : ''}`} />
                    Ping
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await api.toggleServerFavorite(s.id, !s.favorite);
                        await load();
                      } catch (err) {
                        pushToast({ kind: 'error', title: 'Update failed', message: extractErrorMessage(err) });
                      }
                    }}
                    className="btn-secondary py-1.5 text-xs"
                    aria-label="Toggle favorite"
                  >
                    <Star className={`h-3.5 w-3.5 ${s.favorite ? 'fill-amber-300 text-amber-300' : ''}`} />
                  </button>
                  <button
                    disabled={!activeProfile}
                    onClick={async () => {
                      if (!activeProfile) return;
                      try {
                        await api.launchProfile(activeProfile.id, `${s.address}:${s.port}`);
                        pushToast({ kind: 'success', title: `Connecting to ${s.name}` });
                      } catch (err) {
                        pushToast({ kind: 'error', title: 'Connect failed', message: extractErrorMessage(err) });
                      }
                    }}
                    className="btn-primary py-1.5 text-xs"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" /> Connect
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await api.deleteServer(s.id);
                        await load();
                        pushToast({ kind: 'info', title: `Removed ${s.name}` });
                      } catch (err) {
                        pushToast({ kind: 'error', title: 'Delete failed', message: extractErrorMessage(err) });
                      }
                    }}
                    className="btn-danger py-1.5 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      <Modal open={addOpen} title="Add Multiplayer Server" onClose={() => setAddOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.addServer(form);
              setAddOpen(false);
              setForm({ name: '', address: '', port: 25565, favorite: false });
              await load();
              pushToast({ kind: 'success', title: 'Server added' });
            } catch (err) {
              pushToast({ kind: 'error', title: 'Add failed', message: extractErrorMessage(err) });
            }
          }}
        >
          <input
            required
            placeholder="Display Name (e.g. Survival SMP)"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="input-glass"
          />
          <div className="grid grid-cols-3 gap-3">
            <input
              required
              placeholder="play.example.com"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="input-glass col-span-2"
            />
            <input
              type="number"
              value={form.port}
              onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
              className="input-glass"
            />
          </div>
          <GlassSwitch
            size="sm"
            checked={form.favorite}
            onChange={(checked) => setForm({ ...form, favorite: checked })}
            label="Pin as favorite"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Add Server
            </button>
          </div>
        </form>
      </Modal>

      <FloatingSubDock
        layoutId="social-sub-dock"
        items={[
          { id: 'servers', label: 'Servers', icon: Server, to: '/servers', active: true },
          { id: 'media', label: 'Media Center', icon: ImageIcon, to: '/media' },
        ]}
      />
    </div>
  );
}
