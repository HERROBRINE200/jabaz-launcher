import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Puzzle,
  RefreshCw,
  Search,
  ToggleLeft,
  ToggleRight,
  Trash2,
} from 'lucide-react';
import { EmptyState, GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatCompactNumber } from '@/lib/format';
import type { InstalledMod, ModConflictWarning, ModSearchHit } from '@/types';

const CATEGORIES = ['all', 'optimization', 'utility', 'technology', 'magic', 'adventure', 'library'];

export function ModsPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;

  const [tab, setTab] = useState<'browse' | 'installed'>('browse');
  const [provider, setProvider] = useState<'modrinth' | 'curseforge'>('modrinth');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [results, setResults] = useState<ModSearchHit[]>([]);
  const [installed, setInstalled] = useState<InstalledMod[]>([]);
  const [conflicts, setConflicts] = useState<ModConflictWarning[]>([]);
  const [loading, setLoading] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [hasCfKey, setHasCfKey] = useState(false);

  async function refreshInstalled() {
    if (!activeProfile || !isTauriRuntime()) return;
    const [list, warns] = await Promise.all([
      api.listInstalledMods(activeProfile.id).catch(() => []),
      api.checkModConflicts(activeProfile.id).catch(() => []),
    ]);
    setInstalled(list);
    setConflicts(warns);
  }

  async function runSearch() {
    if (!isTauriRuntime()) return;
    setLoading(true);
    try {
      const hits = await api.searchMods({
        query,
        game_version: activeProfile?.minecraft_version,
        loader: activeProfile?.loader !== 'vanilla' ? activeProfile?.loader : undefined,
        category: category !== 'all' ? category : undefined,
        provider,
        project_type: 'mod',
        limit: 24,
      });
      setResults(hits);
    } catch (err) {
      setResults([]);
      pushToast({ kind: 'warning', title: 'Search notice', message: extractErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.hasCurseforgeApiKey().then(setHasCfKey).catch(() => {});
  }, []);

  useEffect(() => {
    void refreshInstalled();
  }, [activeProfile?.id]);

  useEffect(() => {
    if (tab === 'browse' && isTauriRuntime()) {
      void runSearch();
    }
  }, [provider, category, activeProfile?.id, tab]);

  async function handleInstall(hit: ModSearchHit) {
    if (!activeProfile) {
      pushToast({ kind: 'warning', title: 'Select a profile first' });
      return;
    }
    if (hit.provider === 'curseforge') {
      pushToast({
        kind: 'info',
        title: 'CurseForge direct download',
        message: 'Some CurseForge mods restrict third-party launcher downloads. Install via Modrinth or import the JAR directly.',
      });
      return;
    }
    setInstallingId(hit.project_id);
    try {
      const added = await api.installMod(activeProfile.id, hit.project_id, undefined, true);
      await refreshInstalled();
      pushToast({
        kind: 'success',
        title: `Installed ${hit.title}`,
        message: added.length > 1 ? `Included ${added.length - 1} required dependency mod(s).` : undefined,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Install failed', message: extractErrorMessage(err) });
    } finally {
      setInstallingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Mod Manager"
        subtitle="Browse Modrinth & CurseForge, install dependencies automatically, and isolate mods per profile."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {profiles.length > 0 && (
              <select
                value={activeProfile?.id ?? ''}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                className="input-glass w-auto py-2 text-xs"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id} className="bg-obsidian-900">
                    {p.name} ({p.minecraft_version} • {p.loader})
                  </option>
                ))}
              </select>
            )}
            <div className="flex rounded-xl border border-white/10 bg-white/[0.04] p-1">
              <button
                onClick={() => setTab('browse')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === 'browse' ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400'
                }`}
              >
                Browse
              </button>
              <button
                onClick={() => setTab('installed')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === 'installed' ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400'
                }`}
              >
                Installed ({installed.length})
              </button>
            </div>
          </div>
        }
      />

      {conflicts.length > 0 && (
        <GlassCard className="border-amber-400/35 bg-amber-400/[0.06] p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
            <AlertTriangle className="h-4 w-4" />
            {conflicts.length} compatibility / dependency warning(s) detected
          </div>
          {conflicts.map((c, i) => (
            <p key={i} className="text-xs text-amber-100/80">
              • <strong>{c.title}:</strong> {c.detail}
            </p>
          ))}
        </GlassCard>
      )}

      {tab === 'browse' ? (
        <>
          <GlassCard className="flex flex-wrap items-center gap-3 p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch();
              }}
              className="relative flex-1 min-w-[220px]"
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Sodium, Lithium, Fabric API, Iris..."
                className="input-glass pl-9"
              />
            </form>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input-glass w-auto capitalize"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c} className="bg-obsidian-900">
                  {c}
                </option>
              ))}
            </select>
            <div className="flex rounded-xl border border-white/10 bg-white/[0.04] p-1">
              {(['modrinth', 'curseforge'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setProvider(p)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize ${
                    provider === p ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            <button onClick={() => void runSearch()} disabled={loading} className="btn-primary text-xs">
              Search
            </button>
          </GlassCard>

          {provider === 'curseforge' && !hasCfKey && (
            <GlassCard className="border-cyan-400/25 text-xs text-slate-300">
              CurseForge requires an official API key. Add yours in <strong>Settings → Integrations</strong> to enable CurseForge search.
            </GlassCard>
          )}

          {results.length === 0 ? (
            <EmptyState
              icon={<Puzzle className="h-5 w-5" />}
              title={loading ? 'Searching...' : 'No mods to display'}
              description="Enter a query and search Modrinth or configure a CurseForge API key."
            />
          ) : (
            <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">
              {results.map((hit) => {
                const isAdded = installed.some((m) => m.project_id === hit.project_id);
                return (
                  <GlassCard key={`${hit.provider}-${hit.project_id}`} interactive className="flex flex-col gap-3">
                    <div className="flex items-start gap-3">
                      {hit.icon_url ? (
                        <img
                          src={hit.icon_url}
                          alt={hit.title}
                          className="h-12 w-12 shrink-0 rounded-xl border border-white/10 object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-cyan-300">
                          <Puzzle className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate font-display text-sm font-semibold text-slate-100">
                          {hit.title}
                        </h3>
                        <p className="text-[11px] text-slate-400">
                          by {hit.author} • {formatCompactNumber(hit.downloads)} downloads
                        </p>
                      </div>
                    </div>
                    <p className="line-clamp-2 text-xs text-slate-300 flex-1">{hit.description}</p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="badge-glass py-0.5 text-[10px] capitalize">{hit.provider}</span>
                      <button
                        disabled={isAdded || installingId === hit.project_id}
                        onClick={() => void handleInstall(hit)}
                        className={isAdded ? 'btn-secondary py-1.5 text-xs' : 'btn-primary py-1.5 text-xs'}
                      >
                        <Download className="h-3.5 w-3.5" />
                        {isAdded
                          ? 'Installed'
                          : installingId === hit.project_id
                            ? 'Installing...'
                            : 'Install'}
                      </button>
                    </div>
                  </GlassCard>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="space-y-3">
          {activeProfile && installed.length > 0 && (
            <div className="flex justify-end">
              <button
                onClick={async () => {
                  try {
                    const count = await api.updateAllMods(activeProfile.id);
                    await refreshInstalled();
                    pushToast({
                      kind: 'success',
                      title: 'Mods checked',
                      message: count > 0 ? `Updated ${count} mod(s).` : 'All mods are up to date.',
                    });
                  } catch (err) {
                    pushToast({ kind: 'error', title: 'Update failed', message: extractErrorMessage(err) });
                  }
                }}
                className="btn-secondary text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Update All
              </button>
            </div>
          )}

          {installed.length === 0 ? (
            <EmptyState
              icon={<Puzzle className="h-5 w-5" />}
              title="No mods installed in this profile"
              description="Switch to Browse to search Modrinth and install compatible mods."
            />
          ) : (
            installed.map((m) => (
              <GlassCard key={m.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  {m.icon_url ? (
                    <img src={m.icon_url} alt={m.name} className="h-10 w-10 rounded-lg object-cover" />
                  ) : (
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.05] text-cyan-300">
                      <Puzzle className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-100">
                      {m.name} <span className="font-mono text-xs text-slate-400">{m.version_number}</span>
                    </p>
                    <p className="truncate font-mono text-[11px] text-slate-500">{m.file_name}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      await api.toggleMod(m.id, !m.enabled);
                      await refreshInstalled();
                    }}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    {m.enabled ? (
                      <>
                        <ToggleRight className="h-4 w-4 text-cyan-300" /> Enabled
                      </>
                    ) : (
                      <>
                        <ToggleLeft className="h-4 w-4 text-slate-500" /> Disabled
                      </>
                    )}
                  </button>
                  <button
                    onClick={async () => {
                      await api.removeMod(m.id);
                      await refreshInstalled();
                    }}
                    className="btn-danger py-1.5 text-xs"
                    aria-label={`Remove ${m.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </GlassCard>
            ))
          )}
        </div>
      )}
    </div>
  );
}
