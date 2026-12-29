import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Download,
  Palette,
  Puzzle,
  RefreshCw,
  Search,
  Sun,
  ToggleLeft,
  ToggleRight,
  Trash2,
} from 'lucide-react';
import { EmptyState, FloatingSubDock, GlassCard, GlassTabs } from '@/components/ui/GlassPrimitives';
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
  const activeProfileId = activeProfile?.id;
  const activeMcVersion = activeProfile?.minecraft_version;
  const activeLoader = activeProfile?.loader;

  const [tab, setTab] = useState<'browse' | 'installed'>('browse');
  const [provider, setProvider] = useState<'modrinth' | 'curseforge'>('modrinth');
  const [query, setQuery] = useState('');
  const queryRef = useRef(query);
  useEffect(() => {
    queryRef.current = query;
  }, [query]);
  const [category, setCategory] = useState('all');
  const [results, setResults] = useState<ModSearchHit[]>([]);
  const [installed, setInstalled] = useState<InstalledMod[]>([]);
  const [conflicts, setConflicts] = useState<ModConflictWarning[]>([]);
  const [loading, setLoading] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [hasCfKey, setHasCfKey] = useState(false);

  const refreshInstalled = useCallback(async () => {
    if (!activeProfileId || !isTauriRuntime()) return;
    const [list, warns] = await Promise.all([
      api.listInstalledMods(activeProfileId).catch(() => []),
      api.checkModConflicts(activeProfileId).catch(() => []),
    ]);
    setInstalled(list);
    setConflicts(warns);
  }, [activeProfileId]);

  const runSearch = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoading(true);
    try {
      const hits = await api.searchMods({
        query: queryRef.current,
        game_version: activeMcVersion,
        loader: activeLoader !== 'vanilla' ? activeLoader : undefined,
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
  }, [activeMcVersion, activeLoader, category, provider, pushToast]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.hasCurseforgeApiKey().then(setHasCfKey).catch(() => {});
  }, []);

  useEffect(() => {
    void refreshInstalled();
  }, [refreshInstalled]);

  useEffect(() => {
    if (tab === 'browse' && isTauriRuntime()) {
      void runSearch();
    }
  }, [tab, runSearch]);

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
    <div className="space-y-4">
      {/* Unified FastClient Screenshot 6 Explore Top Bar */}
      <GlassCard spotlight className="flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div className="flex items-center gap-3 flex-1 min-w-[260px]">
          <h1 className="font-display text-lg font-bold text-white pl-1">Explore</h1>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch();
            }}
            className="relative flex-1 max-w-md"
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search mods on ${provider === 'modrinth' ? 'Modrinth' : 'CurseForge'}...`}
              className="input-glass py-1.5 pl-8 text-xs"
            />
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="input-glass w-auto py-1.5 text-xs capitalize"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c} className="bg-zinc-900">
                {c}
              </option>
            ))}
          </select>

          {profiles.length > 0 && (
            <select
              value={activeProfile?.id ?? ''}
              onChange={(e) => setSelectedProfileId(e.target.value)}
              className="input-glass w-auto py-1.5 text-xs"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id} className="bg-zinc-900">
                  {p.name} ({p.minecraft_version})
                </option>
              ))}
            </select>
          )}

          <GlassTabs
            layoutId="mods-provider-tabs"
            value={provider}
            onChange={(p) => {
              setProvider(p);
              setTab('browse');
            }}
            tabs={[
              { id: 'modrinth', label: 'Modrinth' },
              { id: 'curseforge', label: 'CurseForge' },
            ]}
          />

          <GlassTabs
            layoutId="mods-view-tabs"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'browse', label: 'Browse' },
              { id: 'installed', label: 'Installed', badge: installed.length },
            ]}
          />
        </div>
      </GlassCard>

      {conflicts.length > 0 && (
        <GlassCard className="border-amber-400/35 bg-amber-400/[0.08] p-3.5 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
            <AlertTriangle className="h-4 w-4" />
            {conflicts.length} compatibility / dependency warning(s) detected
          </div>
          {conflicts.map((c, i) => (
            <p key={i} className="text-xs text-amber-100/85">
              • <strong>{c.title}:</strong> {c.detail}
            </p>
          ))}
        </GlassCard>
      )}

      {tab === 'browse' ? (
        <>
          {provider === 'curseforge' && !hasCfKey && (
            <GlassCard className="border-amber-400/25 text-xs text-zinc-300">
              CurseForge requires an official API key. Add yours in <strong>Settings → Launcher</strong> to enable CurseForge search.
            </GlassCard>
          )}

          {results.length === 0 ? (
            <EmptyState
              icon={<Puzzle className="h-5 w-5" />}
              title={loading ? 'Searching mods...' : 'No mods to display'}
              description="Enter a query and search Modrinth or configure a CurseForge API key in Settings."
              action={
                <button onClick={() => void runSearch()} disabled={loading} className="btn-primary text-xs">
                  <Search className="h-3.5 w-3.5" /> Search Mods
                </button>
              }
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {results.map((hit) => {
                const isAdded = installed.some((m) => m.project_id === hit.project_id);
                return (
                  <GlassCard
                    key={`${hit.provider}-${hit.project_id}`}
                    interactive
                    className="flex items-center justify-between gap-3 p-3.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {hit.icon_url ? (
                        <img
                          src={hit.icon_url}
                          alt={hit.title}
                          className="h-11 w-11 shrink-0 rounded-xl border border-white/10 object-cover"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-[var(--accent-primary)]">
                          <Puzzle className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-white">{hit.title}</h3>
                        <p className="truncate text-[11px] text-zinc-400">
                          ↓ {formatCompactNumber(hit.downloads)} • {hit.author}
                        </p>
                      </div>
                    </div>

                    <button
                      disabled={isAdded || installingId === hit.project_id}
                      onClick={() => void handleInstall(hit)}
                      className={
                        isAdded
                          ? 'inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-400/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300'
                          : 'btn-secondary shrink-0 py-1.5 px-3 text-[11px]'
                      }
                    >
                      {isAdded ? (
                        <>
                          <Check className="h-3 w-3" /> Installed
                        </>
                      ) : installingId === hit.project_id ? (
                        '...'
                      ) : (
                        <>
                          <Download className="h-3 w-3" /> Install
                        </>
                      )}
                    </button>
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
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.05] text-[var(--accent-primary)]">
                      <Puzzle className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">
                      {m.name} <span className="font-mono text-xs text-zinc-400">{m.version_number}</span>
                    </p>
                    <p className="truncate font-mono text-[11px] text-zinc-500">{m.file_name}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      try {
                        await api.toggleMod(m.id, !m.enabled);
                        await refreshInstalled();
                      } catch (err) {
                        pushToast({ kind: 'error', title: 'Toggle failed', message: extractErrorMessage(err) });
                      }
                    }}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    {m.enabled ? (
                      <>
                        <ToggleRight className="h-4 w-4 text-[var(--accent-primary)]" /> Enabled
                      </>
                    ) : (
                      <>
                        <ToggleLeft className="h-4 w-4 text-zinc-500" /> Disabled
                      </>
                    )}
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await api.removeMod(m.id);
                        await refreshInstalled();
                        pushToast({ kind: 'info', title: `Removed ${m.name}` });
                      } catch (err) {
                        pushToast({ kind: 'error', title: 'Remove failed', message: extractErrorMessage(err) });
                      }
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

      {/* Floating Bottom Explore Dock (Screenshot 6!) */}
      <FloatingSubDock
        layoutId="explore-sub-dock"
        items={[
          { id: 'mods', label: 'Mods', icon: Puzzle, to: '/mods', active: true },
          { id: 'packs', label: 'Resource Packs', icon: Palette, to: '/resource-packs' },
          { id: 'shaders', label: 'Shaders', icon: Sun, to: '/shaders' },
          { id: 'modpacks', label: 'Modpacks', icon: Activity, to: '/modpacks' },
        ]}
      />
    </div>
  );
}
