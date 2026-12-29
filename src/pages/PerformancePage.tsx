import { useEffect, useState } from 'react';
import { Check, Cpu, Download, Gauge, HardDrive, Home, MemoryStick, Play, Sliders } from 'lucide-react';
import { FloatingSubDock, GlassCard, Modal, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import type { PerformancePreset, SettingChange } from '@/types';

export function PerformancePage() {
  const system = useLauncherStore((s) => s.system);
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const refreshProfiles = useLauncherStore((s) => s.refreshProfiles);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const active = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;

  const [presets, setPresets] = useState<PerformancePreset[]>([]);
  const [previewPreset, setPreviewPreset] = useState<PerformancePreset | null>(null);
  const [diffs, setDiffs] = useState<SettingChange[]>([]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.listPerformancePresets().then(setPresets).catch(() => {});
  }, []);

  async function openDiff(preset: PerformancePreset) {
    if (!active) {
      pushToast({ kind: 'warning', title: 'Select a profile first' });
      return;
    }
    try {
      const changes = await api.previewPerformanceDiff(active.id, preset.id);
      setDiffs(changes);
      setPreviewPreset(preset);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Preview failed', message: extractErrorMessage(err) });
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Performance Lab"
        subtitle="Inspect hardware capacity and preview exact JVM & memory changes before applying any profile preset. No unsafe OS changes are ever performed."
        actions={
          profiles.length > 0 && (
            <select
              value={active?.id ?? ''}
              onChange={(e) => setSelectedProfileId(e.target.value)}
              className="input-glass w-auto py-2 text-xs"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id} className="bg-zinc-950">
                  {p.name} ({p.ram_min_mb}–{p.ram_max_mb} MB)
                </option>
              ))}
            </select>
          )
        }
      />

      {system && (
        <div className="grid gap-4 sm:grid-cols-3">
          <GlassCard className="flex items-center gap-3">
            <Cpu className="h-5 w-5 text-cyan-300" />
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-400">CPU</p>
              <p className="text-sm font-semibold text-zinc-100">{system.cpu_cores} logical cores</p>
              <p className="truncate text-[11px] text-white0 max-w-[200px]">{system.cpu_brand}</p>
            </div>
          </GlassCard>
          <GlassCard className="flex items-center gap-3">
            <MemoryStick className="h-5 w-5 text-violet-300" />
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-400">System Memory</p>
              <p className="text-sm font-semibold text-zinc-100">
                {(system.total_memory_mb / 1024).toFixed(1)} GB total
              </p>
              <p className="text-[11px] text-white0">
                {(system.available_memory_mb / 1024).toFixed(1)} GB available
              </p>
            </div>
          </GlassCard>
          <GlassCard className="flex items-center gap-3">
            <HardDrive className="h-5 w-5 text-blue-300" />
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-400">Storage</p>
              <p className="text-sm font-semibold text-zinc-100">
                {system.disk_available_gb} GB free
              </p>
              <p className="text-[11px] text-white0">of {system.disk_total_gb} GB total</p>
            </div>
          </GlassCard>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {presets.map((preset) => {
          const isActive = active?.performance_preset === preset.id;
          return (
            <GlassCard key={preset.id} elevated={isActive} className="flex flex-col gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-semibold text-white">{preset.name}</h3>
                  {isActive && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-cyan-400/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                      <Check className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-zinc-400 leading-relaxed">{preset.summary}</p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-2.5">
                  <p className="text-[10px] text-white0">RAM Range</p>
                  <p className="font-mono font-semibold text-zinc-100">
                    {preset.ram_min_mb}–{preset.ram_max_mb} MB
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-2.5">
                  <p className="text-[10px] text-white0">Render / Sim</p>
                  <p className="font-mono font-semibold text-zinc-100">
                    {preset.render_distance_suggestion} / {preset.simulation_distance_suggestion} chunks
                  </p>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <p className="font-semibold text-zinc-300">Graphics Guidance</p>
                <ul className="space-y-1 text-zinc-400">
                  {preset.graphics_guidance.map((g, i) => (
                    <li key={i}>• {g}</li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {preset.recommended_mods.map((m) => (
                  <span key={m} className="badge-glass py-0.5 text-[10px]">
                    {m}
                  </span>
                ))}
              </div>

              <button
                onClick={() => void openDiff(preset)}
                className="btn-primary mt-auto w-full text-xs"
              >
                <Sliders className="h-3.5 w-3.5" />
                Preview & Apply
              </button>
            </GlassCard>
          );
        })}
      </div>

      {!system && !isTauriRuntime() && (
        <GlassCard className="flex items-center gap-3 text-xs text-zinc-400">
          <Gauge className="h-4 w-4 text-cyan-300" />
          Hardware-aware performance presets load from the Rust `sysinfo` backend inside the desktop app.
        </GlassCard>
      )}

      <Modal
        open={Boolean(previewPreset)}
        title={`Review Changes: ${previewPreset?.name ?? ''}`}
        description="Confirm the exact launcher settings that will change for your selected profile."
        onClose={() => setPreviewPreset(null)}
        maxWidth="max-w-2xl"
      >
        {previewPreset && (
          <div className="space-y-4">
            {diffs.length === 0 ? (
              <p className="text-sm text-zinc-300">
                This profile already matches the {previewPreset.name} preset.
              </p>
            ) : (
              <div className="space-y-3">
                {diffs.map((d, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs space-y-1"
                  >
                    <p className="font-semibold text-zinc-100">{d.field}</p>
                    <p className="font-mono text-[11px] text-rose-300/80 break-all">
                      Before: {d.current_value}
                    </p>
                    <p className="font-mono text-[11px] text-emerald-300 break-all">
                      After: {d.proposed_value}
                    </p>
                    <p className="text-zinc-400">{d.rationale}</p>
                  </div>
                ))}
              </div>
            )}

            <p className="text-[11px] text-white0">
              Note: Actual FPS depends on hardware, mods, drivers, and world complexity. JABAZ Launcher does not promise guaranteed FPS gains.
            </p>

            <div className="flex justify-end gap-2">
              <button onClick={() => setPreviewPreset(null)} className="btn-secondary">
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (!active) return;
                  try {
                    await api.applyPerformancePreset(active.id, previewPreset.id);
                    await refreshProfiles();
                    setPreviewPreset(null);
                    pushToast({
                      kind: 'success',
                      title: `Applied ${previewPreset.name}`,
                      message: `Updated ${active.name}.`,
                    });
                  } catch (err) {
                    pushToast({ kind: 'error', title: 'Apply failed', message: extractErrorMessage(err) });
                  }
                }}
                className="btn-primary"
              >
                Apply to {active?.name}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <FloatingSubDock
        layoutId="play-hub-dock"
        items={[
          { id: 'overview', label: 'Overview', icon: Home, to: '/home' },
          { id: 'cockpit', label: 'Play Cockpit', icon: Play, to: '/play' },
          { id: 'perf', label: 'Performance', icon: Gauge, to: '/performance', active: true },
          { id: 'downloads', label: 'Downloads', icon: Download, to: '/downloads' },
        ]}
      />
    </div>
  );
}
