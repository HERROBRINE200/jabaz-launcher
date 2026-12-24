import { useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { AlertTriangle, CheckCircle2, Download, FileUp, Search, Sun, Trash2 } from 'lucide-react';
import { EmptyState, GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatCompactNumber } from '@/lib/format';
import type { ModSearchHit, ShaderDependencyStatus, ShaderPackItem } from '@/types';

export function ShadersPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const active = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;

  const [installed, setInstalled] = useState<ShaderPackItem[]>([]);
  const [depStatus, setDepStatus] = useState<ShaderDependencyStatus | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ModSearchHit[]>([]);

  async function refresh() {
    if (!active || !isTauriRuntime()) return;
    const [list, dep] = await Promise.all([
      api.listShaders(active.id).catch(() => []),
      api.checkShaderDependency(active.id).catch(() => null),
    ]);
    setInstalled(list);
    setDepStatus(dep);
  }

  async function search() {
    if (!isTauriRuntime()) return;
    try {
      const res = await api.searchShaders(query, active?.minecraft_version);
      setHits(res);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Shader search failed', message: extractErrorMessage(err) });
    }
  }

  useEffect(() => {
    void refresh();
    if (isTauriRuntime()) void search();
  }, [active?.id]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Shader Manager"
        subtitle="Browse compatible Modrinth shader packs, import archives locally, and verify Iris/Oculus loader requirements."
        actions={
          <>
            {profiles.length > 0 && (
              <select
                value={active?.id ?? ''}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                className="input-glass w-auto py-2 text-xs"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id} className="bg-obsidian-900">
                    {p.name} ({p.minecraft_version})
                  </option>
                ))}
              </select>
            )}
            <button
              disabled={!active}
              onClick={async () => {
                if (!active) return;
                const picked = await open({ filters: [{ name: 'Shader Pack', extensions: ['zip'] }] });
                if (typeof picked === 'string') {
                  await api.importLocalShader(active.id, picked);
                  await refresh();
                  pushToast({ kind: 'success', title: 'Shader pack imported' });
                }
              }}
              className="btn-secondary text-xs"
            >
              <FileUp className="h-3.5 w-3.5" /> Import ZIP
            </button>
          </>
        }
      />

      {depStatus && (
        <GlassCard
          className={`flex items-center gap-3 p-4 text-xs ${
            depStatus.has_shader_loader ? 'border-emerald-400/25' : 'border-amber-400/30 bg-amber-400/[0.06]'
          }`}
        >
          {depStatus.has_shader_loader ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
          )}
          <span className="text-slate-200">{depStatus.message}</span>
        </GlassCard>
      )}

      {/* Installed shaders */}
      {installed.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="font-display text-sm font-semibold text-slate-200">Installed Shaders</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {installed.map((s) => (
              <GlassCard key={s.id} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-100">{s.name}</p>
                  <p className="truncate font-mono text-[11px] text-slate-500">{s.file_name}</p>
                </div>
                <button
                  onClick={async () => {
                    await api.removeShader(s.id);
                    await refresh();
                  }}
                  className="btn-danger py-1.5 text-xs"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </GlassCard>
            ))}
          </div>
        </div>
      )}

      {/* Search Modrinth shaders */}
      <GlassCard className="flex gap-3 p-4">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void search()}
            placeholder="Search Complementary, BSL, Photon, Rethinking Voxels..."
            className="input-glass pl-9"
          />
        </div>
        <button onClick={() => void search()} className="btn-primary text-xs">
          Search
        </button>
      </GlassCard>

      {hits.length === 0 ? (
        <EmptyState
          icon={<Sun className="h-5 w-5" />}
          title="Browse shader packs"
          description="Search Modrinth shaders above or import a local .zip shader pack."
        />
      ) : (
        <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">
          {hits.map((h) => (
            <GlassCard key={h.project_id} interactive className="flex flex-col gap-3">
              <div className="flex items-start gap-3">
                {h.icon_url ? (
                  <img src={h.icon_url} alt={h.title} className="h-11 w-11 rounded-xl object-cover" />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/[0.05] text-cyan-300">
                    <Sun className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="truncate font-display text-sm font-semibold text-slate-100">{h.title}</h3>
                  <p className="text-[11px] text-slate-400">
                    {formatCompactNumber(h.downloads)} downloads
                  </p>
                </div>
              </div>
              <p className="line-clamp-2 flex-1 text-xs text-slate-300">{h.description}</p>
              <button
                disabled={!active}
                onClick={async () => {
                  if (!active) return;
                  try {
                    await api.installShader(active.id, h.project_id);
                    await refresh();
                    pushToast({ kind: 'success', title: `Installed ${h.title}` });
                  } catch (err) {
                    pushToast({ kind: 'error', title: 'Install failed', message: extractErrorMessage(err) });
                  }
                }}
                className="btn-primary py-1.5 text-xs w-full"
              >
                <Download className="h-3.5 w-3.5" /> Install Shader
              </button>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
