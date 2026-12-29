import { useEffect, useState } from 'react';
import { Check, Download, Gauge, Home, Play, Sliders } from 'lucide-react';
import { FloatingSubDock, GlassCard, Modal, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import type { PerformancePreset, SettingChange } from '@/types';

const FALLBACK_PRESETS: PerformancePreset[] = [
  {
    id: 'low-ram',
    name: 'Low RAM',
    summary: 'Compact heap & conservative view distance for smooth stability on 4 GB+ profiles.',
    ram_min_mb: 1024,
    ram_max_mb: 2048,
    jvm_args: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=120',
    render_distance_suggestion: 8,
    simulation_distance_suggestion: 6,
    graphics_guidance: ['Fast Clouds & Smooth Lighting OFF', 'Entity Shadows OFF', 'Particles: Decreased'],
    background_tips: ['Close heavy background apps while gaming'],
    recommended_mods: ['Sodium', 'Lithium', 'FerriteCore'],
  },
  {
    id: 'balanced',
    name: 'Balanced',
    summary: 'Recommended G1GC tuning with crisp render distance for survival & modded play.',
    ram_min_mb: 2048,
    ram_max_mb: 4096,
    jvm_args: '-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions -XX:G1NewSizePercent=20',
    render_distance_suggestion: 12,
    simulation_distance_suggestion: 8,
    graphics_guidance: ['Fancy Graphics', 'Entity Distance 100%', 'Biome Blend 5x5'],
    background_tips: ['Avoid allocating more than half of total RAM'],
    recommended_mods: ['Sodium', 'Lithium', 'ImmediatelyFast', 'Entity Culling'],
  },
  {
    id: 'high-fps',
    name: 'High FPS PvP',
    summary: 'Low-latency GC pauses and lean frame pacing tuned for competitive PvP & arenas.',
    ram_min_mb: 3072,
    ram_max_mb: 6144,
    jvm_args: '-XX:+UseG1GC -XX:+AlwaysPreTouch -XX:MaxGCPauseMillis=50',
    render_distance_suggestion: 10,
    simulation_distance_suggestion: 8,
    graphics_guidance: ['Fast Leaves', 'Max Framerate: Unlimited / VSync', 'View Bobbing OFF'],
    background_tips: ['Prefer wired Ethernet for stable PvP ping'],
    recommended_mods: ['Sodium', 'Lithium', 'FerriteCore', 'ModernFix'],
  },
];

export function PerformancePage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const setSelectedProfileId = useLauncherStore((s) => s.setSelectedProfileId);
  const refreshProfiles = useLauncherStore((s) => s.refreshProfiles);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const active = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;

  const [presets, setPresets] = useState<PerformancePreset[]>(() =>
    isTauriRuntime() ? [] : FALLBACK_PRESETS
  );
  const [previewPreset, setPreviewPreset] = useState<PerformancePreset | null>(null);
  const [diffs, setDiffs] = useState<SettingChange[]>([]);
  const [boosting, setBoosting] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.listPerformancePresets().then(setPresets).catch(() => {});
  }, []);

  async function handleMaxFpsBoost() {
    if (!active) {
      pushToast({ kind: 'warning', title: 'Select a profile first' });
      return;
    }
    if (!isTauriRuntime()) {
      pushToast({ kind: 'info', title: 'Desktop app required to optimize profile & install FPS mods' });
      return;
    }
    setBoosting(true);
    try {
      const msg = await api.applyMaxFpsToProfile(active.id, true);
      await refreshProfiles();
      pushToast({ kind: 'success', title: 'Max FPS Boost Applied!', message: msg });
    } catch (err) {
      pushToast({ kind: 'error', title: 'FPS boost failed', message: extractErrorMessage(err) });
    } finally {
      setBoosting(false);
    }
  }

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
        subtitle="Configure JVM heap memory, low-latency GC, Max-FPS video settings, and Sodium/Lithium FPS mods."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {profiles.length > 0 && (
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
            )}
            <button
              type="button"
              disabled={boosting || !active}
              onClick={() => void handleMaxFpsBoost()}
              className="btn-primary text-xs"
            >
              <Sliders className="h-3.5 w-3.5" />
              {boosting ? 'Optimizing FPS...' : '1-Click Boost FPS'}
            </button>
          </div>
        }
      />

      <GlassCard elevated className="flex flex-wrap items-center justify-between gap-4 border-emerald-400/25 bg-emerald-500/[0.06] p-4">
        <div className="space-y-1">
          <p className="font-display text-sm font-semibold text-white">
            JABAZ Client FPS Booster (VSync OFF + Fast Graphics + G1GC + Sodium/Lithium)
          </p>
          <p className="text-xs text-zinc-300">
            Applies low-stutter JVM GC flags, sets <code className="font-mono">options.txt</code> for max frame rate, and installs Sodium, Lithium, FerriteCore &amp; Entity Culling on Fabric/Quilt/NeoForge (Embeddium on Forge).
          </p>
        </div>
        <button
          type="button"
          disabled={boosting || !active}
          onClick={() => void handleMaxFpsBoost()}
          className="btn-primary shrink-0 text-xs"
        >
          {boosting ? 'Applying FPS Boost...' : 'Boost Active Profile FPS'}
        </button>
      </GlassCard>

      <div className="grid gap-4 lg:grid-cols-3">
        {presets.map((preset) => {
          const isActive = active?.performance_preset === preset.id;
          return (
            <GlassCard key={preset.id} elevated={isActive} className="flex flex-col gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-semibold text-white">{preset.name}</h3>
                  {isActive && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-white">
                      <Check className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-zinc-400 leading-relaxed">{preset.summary}</p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-2.5">
                  <p className="text-[10px] text-zinc-500">RAM Range</p>
                  <p className="font-mono font-semibold text-zinc-100">
                    {preset.ram_min_mb}–{preset.ram_max_mb} MB
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-2.5">
                  <p className="text-[10px] text-zinc-500">Render / Sim</p>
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

            <p className="text-[11px] text-zinc-500">
              Note: Actual FPS depends on hardware, mods, drivers, and world complexity. JABAZ Client optimizes JVM flags, video defaults, and optional performance mods cleanly.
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
