import { useCallback, useEffect, useState } from 'react';
import { Activity, FileUp, Palette, Puzzle, Sun, ToggleLeft, ToggleRight, Trash2 } from 'lucide-react';
import { EmptyState, FloatingSubDock, GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime, pickFile } from '@/lib/api';
import type { ResourcePackItem } from '@/types';

export function ResourcePacksPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const active = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;
  const activeId = active?.id;
  const [packs, setPacks] = useState<ResourcePackItem[]>([]);

  const refresh = useCallback(async () => {
    if (!activeId || !isTauriRuntime()) return;
    setPacks(await api.listResourcePacks(activeId).catch(() => []));
  }, [activeId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleImport() {
    if (!active) return;
    try {
      const picked = await pickFile({ filters: [{ name: 'Resource Pack', extensions: ['zip'] }] });
      if (!picked) return;
      await api.importResourcePack(active.id, picked);
      await refresh();
      pushToast({ kind: 'success', title: 'Resource pack imported' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Import failed', message: extractErrorMessage(err) });
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Resource Packs"
        subtitle="Import, preview pack.png artwork, validate pack_format compatibility, and organize packs per profile."
        actions={
          <>
            {profiles.length > 0 && (
              <select
                value={active?.id ?? ''}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                className="input-glass w-auto py-2 text-xs"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id} className="bg-zinc-950">
                    {p.name} ({p.minecraft_version})
                  </option>
                ))}
              </select>
            )}
            <button onClick={() => void handleImport()} disabled={!active} className="btn-primary text-xs">
              <FileUp className="h-3.5 w-3.5" /> Import ZIP
            </button>
          </>
        }
      />

      {packs.length === 0 ? (
        <EmptyState
          icon={<Palette className="h-5 w-5" />}
          title="No resource packs installed"
          description="Import a .zip resource pack to preview its icon and check Minecraft version compatibility."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {packs.map((pack) => (
            <GlassCard key={pack.id} className="flex items-start gap-4">
              {pack.preview_data_url ? (
                <img
                  src={pack.preview_data_url}
                  alt={pack.name}
                  className="h-16 w-16 shrink-0 rounded-xl border border-white/10 object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-cyan-300">
                  <Palette className="h-6 w-6" />
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="truncate font-display text-sm font-semibold text-zinc-100">
                    {pack.name}
                  </h3>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                      pack.compatible
                        ? 'bg-emerald-400/15 text-emerald-300'
                        : 'bg-amber-400/15 text-amber-200'
                    }`}
                  >
                    {pack.compatible ? 'Compatible' : 'Version mismatch'}
                  </span>
                </div>
                <p className="text-xs text-zinc-400">
                  Supports: {pack.supported_versions}
                  {pack.pack_format ? ` (format ${pack.pack_format})` : ''}
                </p>
                {pack.description && <p className="line-clamp-2 text-xs text-zinc-300">{pack.description}</p>}
                <div className="flex gap-2 pt-2">
                  <button
                    onClick={async () => {
                      try {
                        await api.toggleResourcePack(pack.id, !pack.enabled);
                        await refresh();
                      } catch (err) {
                        pushToast({ kind: 'error', title: 'Toggle failed', message: extractErrorMessage(err) });
                      }
                    }}
                    className="btn-secondary py-1 text-xs"
                  >
                    {pack.enabled ? (
                      <>
                        <ToggleRight className="h-3.5 w-3.5 text-cyan-300" /> Enabled
                      </>
                    ) : (
                      <>
                        <ToggleLeft className="h-3.5 w-3.5" /> Disabled
                      </>
                    )}
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await api.removeResourcePack(pack.id);
                        await refresh();
                        pushToast({ kind: 'info', title: `Removed ${pack.name}` });
                      } catch (err) {
                        pushToast({ kind: 'error', title: 'Remove failed', message: extractErrorMessage(err) });
                      }
                    }}
                    className="btn-danger py-1 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <FloatingSubDock
        layoutId="explore-sub-dock"
        items={[
          { id: 'mods', label: 'Mods', icon: Puzzle, to: '/mods' },
          { id: 'packs', label: 'Resource Packs', icon: Palette, to: '/resource-packs', active: true },
          { id: 'shaders', label: 'Shaders', icon: Sun, to: '/shaders' },
          { id: 'modpacks', label: 'Modpacks', icon: Activity, to: '/modpacks' },
        ]}
      />
    </div>
  );
}
