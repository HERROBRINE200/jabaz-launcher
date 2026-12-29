import { useEffect, useState } from 'react';
import { Activity, Copy, Download, FileUp, Package, Palette, Plus, Puzzle, Sun, Trash2 } from 'lucide-react';
import { EmptyState, FloatingSubDock, GlassCard, Modal, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime, pickFile, saveFile } from '@/lib/api';
import type { ModpackRecord } from '@/types';

export function ModpacksPage() {
  const refreshProfiles = useLauncherStore((s) => s.refreshProfiles);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [packs, setPacks] = useState<ModpackRecord[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    author: '',
    version: '1.0.0',
    description: '',
    minecraft_version: '1.21.4',
    loader: 'fabric',
  });

  async function loadPacks() {
    if (!isTauriRuntime()) return;
    setPacks(await api.listModpacks().catch(() => []));
  }

  useEffect(() => {
    void loadPacks();
  }, []);

  async function importMrpack() {
    try {
      const picked = await pickFile({
        filters: [{ name: 'Modrinth Modpack', extensions: ['mrpack', 'zip'] }],
      });
      if (!picked) return;
      const rec = await api.importMrpack(picked);
      await Promise.all([loadPacks(), refreshProfiles()]);
      pushToast({ kind: 'success', title: `Imported ${rec.name}` });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Import failed', message: extractErrorMessage(err) });
    }
  }

  async function importCf() {
    try {
      const picked = await pickFile({
        filters: [{ name: 'CurseForge Pack ZIP', extensions: ['zip'] }],
      });
      if (!picked) return;
      const rec = await api.importCurseforgePack(picked);
      await Promise.all([loadPacks(), refreshProfiles()]);
      pushToast({
        kind: 'info',
        title: `Imported manifest: ${rec.name}`,
        message: `${rec.missing_deps.length} referenced mod file(s) listed for resolution.`,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Import failed', message: extractErrorMessage(err) });
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Modpack Manager"
        subtitle="Create custom isolated modpacks or safely import/export Modrinth (.mrpack) and CurseForge manifests."
        actions={
          <>
            <button onClick={() => void importMrpack()} className="btn-secondary text-xs">
              <FileUp className="h-3.5 w-3.5" /> Import .mrpack
            </button>
            <button onClick={() => void importCf()} className="btn-secondary text-xs">
              <FileUp className="h-3.5 w-3.5" /> Import CurseForge ZIP
            </button>
            <button onClick={() => setCreateOpen(true)} className="btn-primary text-xs">
              <Plus className="h-3.5 w-3.5" /> Create Modpack
            </button>
          </>
        }
      />

      {packs.length === 0 ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title="No modpacks yet"
          description="Create a custom modpack or import an existing .mrpack or CurseForge ZIP archive. Every pack runs in its own isolated directory."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {packs.map((pack) => (
            <GlassCard key={pack.id} className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-zinc-100">{pack.name}</h3>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    v{pack.version} • by {pack.author} • MC {pack.minecraft_version} ({pack.loader})
                  </p>
                </div>
                <span className="badge-glass uppercase text-[10px]">{pack.source_format}</span>
              </div>
              {pack.description && <p className="text-xs text-zinc-300">{pack.description}</p>}
              {pack.missing_deps.length > 0 && (
                <p className="rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                  {pack.missing_deps.length} unresolved or pending dependency reference(s).
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={async () => {
                    try {
                      const dest = await saveFile({ defaultPath: `${pack.name}.mrpack` });
                      if (dest) {
                        await api.exportMrpack(pack.id, dest);
                        pushToast({ kind: 'success', title: 'Exported .mrpack' });
                      }
                    } catch (err) {
                      pushToast({ kind: 'error', title: 'Export failed', message: extractErrorMessage(err) });
                    }
                  }}
                  className="btn-secondary py-1.5 text-xs"
                >
                  <Download className="h-3.5 w-3.5" /> Export
                </button>
                <button
                  onClick={async () => {
                    try {
                      await api.duplicateModpack(pack.id);
                      await Promise.all([loadPacks(), refreshProfiles()]);
                      pushToast({ kind: 'success', title: 'Modpack duplicated' });
                    } catch (err) {
                      pushToast({ kind: 'error', title: 'Duplicate failed', message: extractErrorMessage(err) });
                    }
                  }}
                  className="btn-secondary py-1.5 text-xs"
                >
                  <Copy className="h-3.5 w-3.5" /> Duplicate
                </button>
                <button
                  onClick={async () => {
                    try {
                      await api.deleteModpack(pack.id);
                      await loadPacks();
                      pushToast({ kind: 'info', title: `Deleted ${pack.name}` });
                    } catch (err) {
                      pushToast({ kind: 'error', title: 'Delete failed', message: extractErrorMessage(err) });
                    }
                  }}
                  className="btn-danger py-1.5 text-xs ml-auto"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <Modal open={createOpen} title="Create Custom Modpack" onClose={() => setCreateOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.createModpack(form);
              await Promise.all([loadPacks(), refreshProfiles()]);
              setCreateOpen(false);
              pushToast({ kind: 'success', title: 'Modpack created' });
            } catch (err) {
              pushToast({ kind: 'error', title: 'Create failed', message: extractErrorMessage(err) });
            }
          }}
        >
          <input
            required
            placeholder="Modpack name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="input-glass"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              placeholder="Author"
              value={form.author}
              onChange={(e) => setForm({ ...form, author: e.target.value })}
              className="input-glass"
            />
            <input
              placeholder="Version"
              value={form.version}
              onChange={(e) => setForm({ ...form, version: e.target.value })}
              className="input-glass"
            />
            <input
              placeholder="Minecraft version"
              value={form.minecraft_version}
              onChange={(e) => setForm({ ...form, minecraft_version: e.target.value })}
              className="input-glass"
            />
            <select
              value={form.loader}
              onChange={(e) => setForm({ ...form, loader: e.target.value })}
              className="input-glass"
            >
              {['fabric', 'quilt', 'forge', 'neoforge', 'vanilla'].map((l) => (
                <option key={l} value={l} className="bg-zinc-950">
                  {l}
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={3}
            placeholder="Description"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="input-glass"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Create Modpack
            </button>
          </div>
        </form>
      </Modal>

      <FloatingSubDock
        layoutId="explore-sub-dock"
        items={[
          { id: 'mods', label: 'Mods', icon: Puzzle, to: '/mods' },
          { id: 'packs', label: 'Resource Packs', icon: Palette, to: '/resource-packs' },
          { id: 'shaders', label: 'Shaders', icon: Sun, to: '/shaders' },
          { id: 'modpacks', label: 'Modpacks', icon: Activity, to: '/modpacks', active: true },
        ]}
      />
    </div>
  );
}
