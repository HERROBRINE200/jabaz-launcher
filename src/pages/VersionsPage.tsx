import { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, CheckCircle2, Download, Layers, Plus, RefreshCw, Search } from 'lucide-react';
import { FloatingSubDock, GlassCard, GlassTabs, Modal, PageHeader, Skeleton } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type { LoaderVersionEntry, VersionSummary } from '@/types';

const LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'] as const;

export function VersionsPage() {
  const refreshProfiles = useLauncherStore((s) => s.refreshProfiles);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'release' | 'snapshot' | 'all'>('release');

  const [selected, setSelected] = useState<VersionSummary | null>(null);
  const [loader, setLoader] = useState<(typeof LOADERS)[number]>('fabric');
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionEntry[]>([]);
  const [chosenLoaderVer, setChosenLoaderVer] = useState('');
  const [profileName, setProfileName] = useState('');
  const [installing, setInstalling] = useState(false);

  const loadManifest = useCallback(async (force: boolean) => {
    if (!isTauriRuntime()) return;
    setLoading(true);
    try {
      const cat = await api.fetchVersionManifest(force);
      setVersions(cat.versions);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Manifest error', message: extractErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadManifest(false);
  }, [loadManifest]);

  useEffect(() => {
    if (!selected || !isTauriRuntime() || loader === 'vanilla') {
      setLoaderVersions([]);
      setChosenLoaderVer('');
      return;
    }
    api
      .listLoaderVersions(selected.id, loader)
      .then((list) => {
        setLoaderVersions(list);
        const preferred = list.find((v) => v.stable) ?? list[0];
        setChosenLoaderVer(preferred?.version ?? '');
      })
      .catch(() => {
        setLoaderVersions([]);
        setChosenLoaderVer('');
      });
  }, [selected, loader]);

  const filtered = useMemo(() => {
    return versions
      .filter((v) => (typeFilter === 'all' ? true : v.type === typeFilter))
      .filter((v) => v.id.toLowerCase().includes(search.toLowerCase()))
      .slice(0, 80);
  }, [versions, typeFilter, search]);

  async function handleInstallAndCreate() {
    if (!selected) return;
    setInstalling(true);
    try {
      const report = await api.installMinecraftVersion(
        selected.id,
        loader,
        loader === 'vanilla' ? undefined : chosenLoaderVer || undefined
      );
      const profile = await api.createProfile({
        name: profileName.trim() || `MC ${selected.id} (${loader})`,
        minecraft_version: selected.id,
        loader,
        loader_version: report.installation.loader_version ?? undefined,
      });
      await refreshProfiles();
      setSelectedProfileId(profile.id);
      setSelected(null);
      pushToast({ kind: 'success', title: 'Installed & profile ready', message: report.message });
      await loadManifest(false);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Installation failed', message: extractErrorMessage(err) });
    } finally {
      setInstalling(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Version Manager"
        subtitle="Browse official Mojang releases and snapshots, select a mod loader, and install into an isolated profile."
        actions={
          <button
            onClick={() => void loadManifest(true)}
            disabled={loading}
            className="btn-secondary text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Manifest
          </button>
        }
      />

      <GlassCard className="flex flex-wrap items-center gap-3 p-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Minecraft version (e.g. 1.21.4, 1.20.1)..."
            className="input-glass pl-9"
          />
        </div>
        <GlassTabs
          layoutId="versions-type-tabs"
          value={typeFilter}
          onChange={setTypeFilter}
          tabs={[
            { id: 'release', label: 'Release' },
            { id: 'snapshot', label: 'Snapshot' },
            { id: 'all', label: 'All' },
          ]}
        />
      </GlassCard>

      {loading && versions.length === 0 ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <GlassCard className="py-10 text-center text-sm text-zinc-400">
          {isTauriRuntime()
            ? 'No matching versions found. Click Refresh Manifest to fetch official Mojang releases.'
            : 'Connect to the Tauri desktop backend to browse the live Mojang version manifest.'}
        </GlassCard>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((v) => (
            <GlassCard key={v.id} interactive className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-base font-bold text-zinc-100">{v.id}</span>
                  <span className="badge-glass py-0.5 text-[10px] uppercase">{v.type}</span>
                </div>
                <p className="mt-1 text-xs text-zinc-400">{formatDate(v.releaseTime)}</p>
                {v.installed && (
                  <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" /> Installed
                  </p>
                )}
              </div>
              <button
                onClick={() => {
                  setSelected(v);
                  setProfileName(`Minecraft ${v.id}`);
                }}
                className="btn-primary py-2 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Install
              </button>
            </GlassCard>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(selected)}
        title={`Install Minecraft ${selected?.id ?? ''}`}
        description="Downloads official client JAR, libraries, natives, and assets with SHA-1 hash verification."
        onClose={() => !installing && setSelected(null)}
      >
        {selected && (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">Profile Name</label>
              <input
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                className="input-glass"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">Mod Loader</label>
              <div className="grid grid-cols-5 gap-2">
                {LOADERS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLoader(l)}
                    className={`rounded-xl border py-2 text-xs font-medium capitalize transition ${
                      loader === l
                        ? 'border-cyan-400/50 bg-cyan-400/15 text-cyan-200'
                        : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>

            {loader !== 'vanilla' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  {loader.toUpperCase()} Loader Version
                </label>
                <select
                  value={chosenLoaderVer}
                  onChange={(e) => setChosenLoaderVer(e.target.value)}
                  className="input-glass"
                >
                  {loaderVersions.length === 0 ? (
                    <option value="" className="bg-zinc-950">
                      Auto-resolve latest compatible (or none published yet)
                    </option>
                  ) : (
                    loaderVersions.map((lv) => (
                      <option key={lv.version} value={lv.version} className="bg-zinc-950">
                        {lv.version} {lv.stable ? '(stable)' : '(beta)'}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setSelected(null)}
                disabled={installing}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button
                onClick={handleInstallAndCreate}
                disabled={installing}
                className="btn-primary"
              >
                <Download className="h-4 w-4" />
                {installing ? 'Installing...' : 'Install & Create Profile'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <FloatingSubDock
        layoutId="profiles-sub-dock"
        items={[
          { id: 'installations', label: 'Installations & Java', icon: Layers, to: '/installations' },
          { id: 'versions', label: 'Version Manager', icon: Box, to: '/versions', active: true },
        ]}
      />
    </div>
  );
}
