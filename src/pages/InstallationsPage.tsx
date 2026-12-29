import { useEffect, useState } from 'react';
import {
  Box,
  Copy,
  Download,
  FolderOpen,
  Layers,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import { EmptyState, FloatingSubDock, GlassCard, GlassSwitch, GlassTabs, Modal, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime, saveFile } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type { CrashReportItem, JavaRuntime, Profile } from '@/types';

export function InstallationsPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const refreshProfiles = useLauncherStore((s) => s.refreshProfiles);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const crashes = useLauncherStore((s) => s.crashes);
  const refreshCrashes = useLauncherStore((s) => s.refreshCrashes);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [javas, setJavas] = useState<JavaRuntime[]>([]);
  const [tab, setTab] = useState<'profiles' | 'java' | 'crashes'>('profiles');
  const [editing, setEditing] = useState<Profile | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Profile | null>(null);
  const [selectedCrash, setSelectedCrash] = useState<CrashReportItem | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.detectJavaRuntimes().then(setJavas).catch(() => {});
  }, []);

  async function handleRepair(mcVersion: string) {
    setBusy(true);
    try {
      const report = await api.repairInstallation(mcVersion);
      pushToast({
        kind: 'success',
        title: `Integrity check: ${report.status}`,
        message: `Checked ${report.checked_files} files, repaired ${report.repaired_files}.`,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Repair failed', message: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function handleInstallJava(major: number) {
    setBusy(true);
    try {
      const rt = await api.installManagedJava(major);
      pushToast({
        kind: 'success',
        title: `Installed Temurin Java ${rt.major}`,
        message: rt.version,
      });
      setJavas(await api.detectJavaRuntimes());
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Java install failed',
        message: extractErrorMessage(err),
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleScanCrashes() {
    setBusy(true);
    try {
      const found = await api.scanCrashReports();
      await refreshCrashes();
      pushToast({
        kind: 'info',
        title: 'Crash scan complete',
        message: `${found.length} crash report(s) analyzed.`,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Scan failed', message: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Installations, Java & Diagnostics"
        subtitle="Manage isolated profiles, verify game files, configure Java runtimes, and inspect crash reports."
        actions={
          <GlassTabs
            layoutId="installations-tabs"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'profiles', label: 'Profiles' },
              { id: 'java', label: 'Java Manager' },
              { id: 'crashes', label: 'Crash Analyzer', badge: crashes.length },
            ]}
          />
        }
      />

      {tab === 'profiles' && (
        profiles.length === 0 ? (
          <EmptyState
            icon={<Wrench className="h-5 w-5" />}
            title="No profiles yet"
            description="Create a profile from the Versions page to manage isolated game directories, RAM, Java, and mods."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {profiles.map((p) => (
              <GlassCard key={p.id} className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-base font-semibold text-zinc-100">{p.name}</h3>
                      {p.is_default && (
                        <span className="rounded-md bg-cyan-400/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-cyan-300">
                          Default
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      MC {p.minecraft_version} • {p.loader}
                      {p.loader_version ? ` ${p.loader_version}` : ''} • {p.ram_min_mb}–{p.ram_max_mb} MB
                    </p>
                  </div>
                  <span className="text-[11px] text-zinc-500">{formatDate(p.last_played_at)}</span>
                </div>

                <p className="truncate font-mono text-[11px] text-zinc-500">{p.game_dir}</p>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    onClick={async () => {
                      setSelectedProfileId(p.id);
                      try {
                        await api.setDefaultProfile(p.id);
                        await refreshProfiles();
                      } catch (err) {
                        pushToast({ kind: 'error', title: 'Select failed', message: extractErrorMessage(err) });
                      }
                    }}
                    className="btn-primary py-1.5 text-xs"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" /> Select
                  </button>
                  <button onClick={() => setEditing(p)} className="btn-secondary py-1.5 text-xs">
                    Edit
                  </button>
                  <button
                    onClick={() =>
                      void api
                        .cloneProfile(p.id)
                        .then(() => {
                          void refreshProfiles();
                          pushToast({ kind: 'success', title: 'Profile cloned' });
                        })
                        .catch((e) => pushToast({ kind: 'error', title: 'Clone failed', message: extractErrorMessage(e) }))
                    }
                    className="btn-secondary py-1.5 text-xs"
                  >
                    <Copy className="h-3.5 w-3.5" /> Clone
                  </button>
                  <button
                    onClick={() => void handleRepair(p.minecraft_version)}
                    disabled={busy}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Repair
                  </button>
                  <button
                    onClick={() => void api.openFolderInOs(p.game_dir).catch(() => {})}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setConfirmDelete(p)}
                    className="btn-danger py-1.5 text-xs ml-auto"
                    aria-label={`Delete ${p.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </GlassCard>
            ))}
          </div>
        )
      )}

      {tab === 'java' && (
        <div className="space-y-4">
          <GlassCard className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-100">
                Detected Java Runtimes
              </h2>
              <p className="text-xs text-zinc-400">
                Matches Minecraft metadata requirements (Java 21 for 1.20.5+, Java 17 for 1.18–1.20.4, Java 8 for 1.16.5 and older).
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={async () => {
                  try {
                    const list = await api.detectJavaRuntimes();
                    setJavas(list);
                    pushToast({ kind: 'info', title: `Found ${list.length} Java runtime(s)` });
                  } catch (err) {
                    pushToast({ kind: 'error', title: 'Rescan failed', message: extractErrorMessage(err) });
                  }
                }}
                className="btn-secondary text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Rescan
              </button>
              {[21, 17, 8].map((major) => (
                <button
                  key={major}
                  disabled={busy}
                  onClick={() => void handleInstallJava(major)}
                  className="btn-primary text-xs"
                >
                  <Download className="h-3.5 w-3.5" /> Install Temurin {major}
                </button>
              ))}
            </div>
          </GlassCard>

          <div className="grid gap-3 md:grid-cols-2">
            {javas.length === 0 ? (
              <GlassCard className="md:col-span-2 text-center text-sm text-zinc-400">
                No Java runtimes detected yet. Click Rescan or install Eclipse Temurin above.
              </GlassCard>
            ) : (
              javas.map((rt) => (
                <GlassCard key={rt.path} className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-semibold text-zinc-100">
                      Java {rt.major} ({rt.vendor})
                    </span>
                    <span className="badge-glass">
                      {rt.arch} {rt.is_managed ? '• Managed' : '• System'}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-cyan-300">{rt.version}</p>
                  <p className="truncate font-mono text-[11px] text-zinc-500">{rt.path}</p>
                </GlassCard>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'crashes' && (
        <div className="space-y-4">
          <GlassCard className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-100">Crash Analyzer</h2>
              <p className="text-xs text-zinc-400">
                Scans local profile crash-reports locally. Nothing is ever uploaded automatically.
              </p>
            </div>
            <button onClick={handleScanCrashes} disabled={busy} className="btn-primary text-xs">
              <ShieldAlert className="h-4 w-4" /> Scan All Profiles
            </button>
          </GlassCard>

          {crashes.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="h-5 w-5" />}
              title="No crash reports found"
              description="Click Scan All Profiles to check instance crash-reports directories."
            />
          ) : (
            <div className="space-y-3">
              {crashes.map((c) => (
                <GlassCard key={c.id} className="flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          c.confidence === 'likely'
                            ? 'bg-rose-500/20 text-rose-300'
                            : c.confidence === 'possible'
                              ? 'bg-amber-400/20 text-amber-200'
                              : 'bg-white/10 text-zinc-300'
                        }`}
                      >
                        {c.confidence}
                      </span>
                      <p className="truncate text-sm font-semibold text-zinc-100">{c.summary}</p>
                    </div>
                    <p className="mt-1 text-xs text-zinc-400">{c.likely_cause}</p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setSelectedCrash(c)} className="btn-secondary text-xs">
                      Inspect
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          const dest = await saveFile({ defaultPath: `${c.file_name}.diagnostic.txt` });
                          if (dest) {
                            await api.exportCrashReport(c.id, dest);
                            pushToast({ kind: 'success', title: 'Report exported' });
                          }
                        } catch (err) {
                          pushToast({ kind: 'error', title: 'Export failed', message: extractErrorMessage(err) });
                        }
                      }}
                      className="btn-secondary text-xs"
                    >
                      Export
                    </button>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Edit Profile Modal */}
      <Modal
        open={Boolean(editing)}
        title={`Edit Profile: ${editing?.name ?? ''}`}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <form
            className="space-y-3.5"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.updateProfile(editing.id, {
                  name: editing.name,
                  ram_min_mb: editing.ram_min_mb,
                  ram_max_mb: editing.ram_max_mb,
                  resolution_width: editing.resolution_width,
                  resolution_height: editing.resolution_height,
                  fullscreen: editing.fullscreen,
                  java_path: editing.java_path ?? '',
                  jvm_args: editing.jvm_args,
                });
                await refreshProfiles();
                setEditing(null);
                pushToast({ kind: 'success', title: 'Profile saved' });
              } catch (err) {
                pushToast({ kind: 'error', title: 'Save failed', message: extractErrorMessage(err) });
              }
            }}
          >
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Profile Name</label>
              <input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="input-glass"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Min RAM (MB)</label>
                <input
                  type="number"
                  value={editing.ram_min_mb}
                  onChange={(e) => setEditing({ ...editing, ram_min_mb: Number(e.target.value) })}
                  className="input-glass"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Max RAM (MB)</label>
                <input
                  type="number"
                  value={editing.ram_max_mb}
                  onChange={(e) => setEditing({ ...editing, ram_max_mb: Number(e.target.value) })}
                  className="input-glass"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Width</label>
                <input
                  type="number"
                  value={editing.resolution_width}
                  onChange={(e) =>
                    setEditing({ ...editing, resolution_width: Number(e.target.value) })
                  }
                  className="input-glass"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Height</label>
                <input
                  type="number"
                  value={editing.resolution_height}
                  onChange={(e) =>
                    setEditing({ ...editing, resolution_height: Number(e.target.value) })
                  }
                  className="input-glass"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Java Executable Override</label>
              <select
                value={editing.java_path ?? ''}
                onChange={(e) => setEditing({ ...editing, java_path: e.target.value || null })}
                className="input-glass"
              >
                <option value="" className="bg-zinc-950">Auto-detect compatible Java</option>
                {javas.map((j) => (
                  <option key={j.path} value={j.path} className="bg-zinc-950">
                    Java {j.major} ({j.vendor}) — {j.path}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-300">JVM Arguments</label>
              <textarea
                rows={3}
                value={editing.jvm_args}
                onChange={(e) => setEditing({ ...editing, jvm_args: e.target.value })}
                className="input-glass font-mono text-xs"
              />
            </div>
            <GlassSwitch
              size="sm"
              checked={editing.fullscreen}
              onChange={(checked) => setEditing({ ...editing, fullscreen: checked })}
              label="Launch in fullscreen"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save Changes
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(confirmDelete)}
        title="Delete profile?"
        description="JABAZ Launcher automatically backs up config files into the backups directory before deleting."
        onClose={() => setConfirmDelete(null)}
        maxWidth="max-w-md"
      >
        {confirmDelete && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-300">
              Delete <strong className="text-white">{confirmDelete.name}</strong> and its isolated
              instance folder?
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDelete(null)} className="btn-secondary">
                Cancel
              </button>
              <button
                onClick={async () => {
                  try {
                    const backup = await api.deleteProfile(confirmDelete.id, true);
                    await refreshProfiles();
                    setConfirmDelete(null);
                    pushToast({
                      kind: 'success',
                      title: 'Profile deleted',
                      message: backup ? 'Configuration backup saved.' : undefined,
                    });
                  } catch (err) {
                    pushToast({ kind: 'error', title: 'Delete failed', message: extractErrorMessage(err) });
                  }
                }}
                className="btn-danger"
              >
                Delete Profile
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Crash Inspect Modal */}
      <Modal
        open={Boolean(selectedCrash)}
        title={selectedCrash?.file_name ?? 'Crash Report'}
        onClose={() => setSelectedCrash(null)}
        maxWidth="max-w-3xl"
      >
        {selectedCrash && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <p className="font-semibold text-zinc-100">{selectedCrash.likely_cause}</p>
              <p className="mt-1 text-zinc-400">
                Confidence: {selectedCrash.confidence} • MC: {selectedCrash.minecraft_version ?? 'Unknown'} • Java:{' '}
                {selectedCrash.java_version ?? 'Unknown'}
              </p>
            </div>
            <div>
              <p className="mb-1.5 font-semibold text-zinc-200">Troubleshooting Suggestions</p>
              <ul className="list-disc space-y-1 pl-5 text-zinc-300">
                {selectedCrash.suggestions.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
            <pre className="max-h-72 overflow-auto rounded-xl border border-white/[0.06] bg-black/60 p-3 font-mono text-[11px] text-zinc-300">
              {selectedCrash.excerpt}
            </pre>
          </div>
        )}
      </Modal>

      <FloatingSubDock
        layoutId="profiles-sub-dock"
        items={[
          { id: 'installations', label: 'Installations & Java', icon: Layers, to: '/installations', active: true },
          { id: 'versions', label: 'Version Manager', icon: Box, to: '/versions' },
        ]}
      />
    </div>
  );
}
