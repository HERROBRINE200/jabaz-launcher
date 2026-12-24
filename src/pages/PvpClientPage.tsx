import React, { useEffect, useRef, useState } from 'react';
import { Download, Eye, EyeOff, Save, ShieldCheck, Upload } from 'lucide-react';
import { GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import type { PvpClientConfig, PvpPresetRecord } from '@/types';

const DEFAULT_CONFIG: PvpClientConfig = {
  profile_name: 'Default Competitive',
  hud_modules: [
    { id: 'fps', label: 'FPS Counter', enabled: true, x: 3, y: 4, scale: 1, opacity: 0.9 },
    { id: 'cps', label: 'CPS Counter', enabled: true, x: 3, y: 14, scale: 1, opacity: 0.9 },
    { id: 'ping', label: 'Ping Display', enabled: true, x: 3, y: 24, scale: 1, opacity: 0.9 },
    { id: 'coords', label: 'Coordinates', enabled: true, x: 3, y: 34, scale: 1, opacity: 0.9 },
    { id: 'direction', label: 'Direction', enabled: true, x: 44, y: 4, scale: 1, opacity: 0.9 },
    { id: 'armor', label: 'Armor Status', enabled: true, x: 82, y: 72, scale: 1, opacity: 0.9 },
    { id: 'potions', label: 'Potion Effects', enabled: true, x: 3, y: 58, scale: 1, opacity: 0.9 },
    { id: 'keystrokes', label: 'Keystrokes', enabled: true, x: 78, y: 10, scale: 1, opacity: 0.9 },
    { id: 'clock', label: 'Clock', enabled: false, x: 84, y: 4, scale: 1, opacity: 0.9 },
    { id: 'stopwatch', label: 'Stopwatch', enabled: false, x: 84, y: 16, scale: 1, opacity: 0.9 },
    { id: 'memory', label: 'Memory Usage', enabled: false, x: 3, y: 86, scale: 1, opacity: 0.9 },
  ],
  crosshair: {
    enabled: true,
    shape: 'cross',
    size: 10,
    thickness: 2,
    gap: 5,
    color: '#22d3ee',
    outline_enabled: true,
    outline_color: '#020617',
    dynamic_movement: true,
  },
  keystrokes: {
    enabled: true,
    show_wasd: true,
    show_mouse_buttons: true,
    show_space: true,
    show_cps: true,
    custom_keys: ['SHIFT', 'CTRL'],
    active_color: '#22d3ee',
    background_color: '#070b16cc',
    x: 78,
    y: 10,
  },
  animations: {
    smooth_sneak: true,
    item_pickup_pop: true,
    tab_list_fade: true,
    inventory_blur: true,
  },
  keybinds: [
    { action: 'Open HUD Editor', key: 'RSHIFT' },
    { action: 'Toggle Stopwatch', key: 'F9' },
    { action: 'Toggle Zoom', key: 'C' },
  ],
};

export function PvpClientPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;

  const [presets, setPresets] = useState<PvpPresetRecord[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [config, setConfig] = useState<PvpClientConfig>(DEFAULT_CONFIG);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [tab, setTab] = useState<'hud' | 'crosshair' | 'keystrokes' | 'binds'>('hud');
  const canvasRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api
      .listPvpPresets()
      .then((list) => {
        setPresets(list);
        const cur = list.find((p) => p.is_active) ?? list[0];
        if (cur) {
          setActivePresetId(cur.id);
          setConfig(cur.config);
        }
      })
      .catch(() => {});
  }, []);

  function handleCanvasMove(e: React.PointerEvent) {
    if (!draggingId || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Math.min(92, Math.max(1, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(90, Math.max(1, ((e.clientY - rect.top) / rect.height) * 100));
    setConfig((prev) => ({
      ...prev,
      hud_modules: prev.hud_modules.map((m) =>
        m.id === draggingId ? { ...m, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 } : m
      ),
    }));
  }

  async function handleSaveAndSync() {
    if (!isTauriRuntime()) {
      pushToast({ kind: 'info', title: 'Preview updated locally' });
      return;
    }
    try {
      const saved = await api.savePvpPreset(activePresetId, config.profile_name, config, true);
      setActivePresetId(saved.id);
      if (activeProfile) {
        const path = await api.syncPvpConfigToProfile(activeProfile.id, config);
        pushToast({
          kind: 'success',
          title: 'PvP preset saved & synced',
          message: `Wrote ${path}`,
        });
      } else {
        pushToast({ kind: 'success', title: 'PvP preset saved' });
      }
      setPresets(await api.listPvpPresets());
    } catch (err) {
      pushToast({ kind: 'error', title: 'Save failed', message: extractErrorMessage(err) });
    }
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `jabaz-pvp-${config.profile_name.toLowerCase().replace(/\s+/g, '-')}.json`;
    a.click();
  }

  function importJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((txt) => {
      try {
        const parsed = JSON.parse(txt) as PvpClientConfig;
        if (!Array.isArray(parsed.hud_modules) || !parsed.crosshair) {
          throw new Error('Invalid layout structure');
        }
        setConfig(parsed);
        pushToast({ kind: 'success', title: 'Config imported' });
      } catch {
        pushToast({ kind: 'error', title: 'Invalid PvP config JSON' });
      }
    });
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="JABAZ PvP Client Studio"
        subtitle="Fair-play, server-compliant Fabric HUD editor, crosshair designer, keystrokes, and keybind presets."
        actions={
          <>
            <button onClick={exportJson} className="btn-secondary text-xs">
              <Download className="h-3.5 w-3.5" /> Export JSON
            </button>
            <label className="btn-secondary text-xs cursor-pointer">
              <Upload className="h-3.5 w-3.5" /> Import JSON
              <input type="file" accept="application/json" onChange={importJson} className="hidden" />
            </label>
            <button onClick={() => void handleSaveAndSync()} className="btn-primary text-xs">
              <Save className="h-3.5 w-3.5" /> Save & Sync
            </button>
          </>
        }
      />

      <GlassCard className="flex items-center gap-3 p-3.5 border-emerald-400/20 text-xs text-slate-300">
        <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
        All JABAZ Client modules are strictly client-side display & QoL features. No combat automation, cheats, or hidden player tracking.
      </GlassCard>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-xl border border-white/10 bg-white/[0.04] p-1">
          {([
            ['hud', 'HUD Editor'],
            ['crosshair', 'Crosshair'],
            ['keystrokes', 'Keystrokes'],
            ['binds', 'Animations & Keys'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                tab === key ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            value={config.profile_name}
            onChange={(e) => setConfig({ ...config, profile_name: e.target.value })}
            aria-label="Preset name"
            className="input-glass w-48 py-1.5 text-xs"
          />
          {presets.length > 0 && (
            <select
              value={activePresetId ?? ''}
              onChange={(e) => {
                const p = presets.find((x) => x.id === e.target.value);
                if (p) {
                  setActivePresetId(p.id);
                  setConfig(p.config);
                }
              }}
              className="input-glass w-auto py-1.5 text-xs"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id} className="bg-obsidian-900">
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {tab === 'hud' && (
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Drag-and-drop viewport */}
          <div className="lg:col-span-2">
            <div
              ref={canvasRef}
              onPointerMove={handleCanvasMove}
              onPointerUp={() => setDraggingId(null)}
              onPointerLeave={() => setDraggingId(null)}
              className="glass-panel-elevated relative aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-[#0b1326] via-[#070d1c] to-[#04070f] select-none"
            >
              {/* Subtle center crosshair preview */}
              {config.crosshair.enabled && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <CrosshairPreview cfg={config.crosshair} />
                </div>
              )}

              {config.hud_modules
                .filter((m) => m.enabled)
                .map((m) => (
                  <div
                    key={m.id}
                    onPointerDown={() => setDraggingId(m.id)}
                    style={{
                      left: `${m.x}%`,
                      top: `${m.y}%`,
                      transform: `scale(${m.scale})`,
                      opacity: m.opacity,
                    }}
                    className={`absolute cursor-grab active:cursor-grabbing rounded-lg border px-2.5 py-1.5 text-[11px] font-mono backdrop-blur-md transition-colors ${
                      draggingId === m.id
                        ? 'border-cyan-400 bg-cyan-400/20 text-white'
                        : 'border-white/15 bg-obsidian-950/75 text-slate-100'
                    }`}
                  >
                    {m.id === 'fps' && 'FPS: --'}
                    {m.id === 'cps' && 'CPS: -- | --'}
                    {m.id === 'ping' && 'PING: -- ms'}
                    {m.id === 'coords' && 'X: 0  Y: 64  Z: 0'}
                    {m.id === 'direction' && '[ N ]'}
                    {m.id === 'armor' && 'ARMOR HUD'}
                    {m.id === 'potions' && 'EFFECTS'}
                    {m.id === 'clock' && '12:00'}
                    {m.id === 'stopwatch' && '00:00.0'}
                    {m.id === 'memory' && 'MEM: --%'}
                    {m.id === 'keystrokes' && 'W A S D'}
                  </div>
                ))}
              <span className="pointer-events-none absolute bottom-2 right-3 text-[10px] text-slate-500">
                Drag HUD widgets to position • Layout saves to config/jabaz-client.json
              </span>
            </div>
          </div>

          {/* Toggle & scale panel */}
          <GlassCard className="max-h-[460px] overflow-y-auto space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-slate-100">HUD Modules</h3>
            {config.hud_modules.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-2.5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-200">{m.label}</span>
                  <button
                    onClick={() =>
                      setConfig({
                        ...config,
                        hud_modules: config.hud_modules.map((x) =>
                          x.id === m.id ? { ...x, enabled: !x.enabled } : x
                        ),
                      })
                    }
                    className="rounded-lg p-1 hover:bg-white/10"
                    aria-label={`Toggle ${m.label}`}
                  >
                    {m.enabled ? (
                      <Eye className="h-3.5 w-3.5 text-cyan-300" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                    )}
                  </button>
                </div>
                {m.enabled && (
                  <div className="flex items-center gap-2 text-[10px] text-slate-400">
                    <span>Scale {m.scale.toFixed(1)}×</span>
                    <input
                      type="range"
                      min={0.6}
                      max={1.6}
                      step={0.1}
                      value={m.scale}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          hud_modules: config.hud_modules.map((x) =>
                            x.id === m.id ? { ...x, scale: Number(e.target.value) } : x
                          ),
                        })
                      }
                      className="flex-1 accent-cyan-400"
                    />
                  </div>
                )}
              </div>
            ))}
          </GlassCard>
        </div>
      )}

      {tab === 'crosshair' && (
        <div className="grid gap-5 md:grid-cols-2">
          <GlassCard elevated className="flex min-h-[280px] items-center justify-center bg-gradient-to-br from-[#0f172a] to-[#04070f]">
            <div className="scale-[2.2]">
              <CrosshairPreview cfg={config.crosshair} />
            </div>
          </GlassCard>
          <GlassCard className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-slate-400">Shape</label>
                <select
                  value={config.crosshair.shape}
                  onChange={(e) =>
                    setConfig({ ...config, crosshair: { ...config.crosshair, shape: e.target.value } })
                  }
                  className="input-glass"
                >
                  {['cross', 'dot', 'circle', 't_shape', 'diamond'].map((s) => (
                    <option key={s} value={s} className="bg-obsidian-900">
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Color</label>
                <input
                  type="color"
                  value={config.crosshair.color}
                  onChange={(e) =>
                    setConfig({ ...config, crosshair: { ...config.crosshair, color: e.target.value } })
                  }
                  className="h-10 w-full cursor-pointer rounded-xl border border-white/10 bg-transparent"
                />
              </div>
            </div>
            {(
              [
                ['size', 'Size', 4, 24],
                ['thickness', 'Thickness', 1, 6],
                ['gap', 'Gap', 0, 14],
              ] as const
            ).map(([field, label, min, max]) => (
              <label key={field} className="block space-y-1">
                <span className="flex justify-between text-slate-300">
                  <span>{label}</span>
                  <span className="font-mono">{config.crosshair[field]}px</span>
                </span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  value={config.crosshair[field]}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      crosshair: { ...config.crosshair, [field]: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-cyan-400"
                />
              </label>
            ))}
            <div className="flex gap-5 pt-2">
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={config.crosshair.outline_enabled}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      crosshair: { ...config.crosshair, outline_enabled: e.target.checked },
                    })
                  }
                />
                Outline
              </label>
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={config.crosshair.dynamic_movement}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      crosshair: { ...config.crosshair, dynamic_movement: e.target.checked },
                    })
                  }
                />
                Dynamic movement spread
              </label>
            </div>
          </GlassCard>
        </div>
      )}

      {tab === 'keystrokes' && (
        <div className="grid gap-5 md:grid-cols-2">
          <GlassCard className="flex flex-col items-center justify-center gap-1.5 py-8 font-mono text-xs font-semibold">
            {config.keystrokes.show_wasd && (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/15 bg-obsidian-950/75 text-slate-100">
                  W
                </div>
                <div className="flex gap-1.5">
                  {['A', 'S', 'D'].map((k) => (
                    <div
                      key={k}
                      className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/15 bg-obsidian-950/75 text-slate-100"
                    >
                      {k}
                    </div>
                  ))}
                </div>
              </>
            )}
            {config.keystrokes.show_mouse_buttons && (
              <div className="flex gap-1.5 pt-1">
                {['LMB', 'RMB'].map((b) => (
                  <div
                    key={b}
                    className="flex h-11 w-[75px] flex-col items-center justify-center rounded-xl border border-white/15 bg-obsidian-950/75 text-[10px]"
                    style={{ borderColor: `${config.keystrokes.active_color}55` }}
                  >
                    <span>{b}</span>
                    {config.keystrokes.show_cps && <span className="text-[9px] text-slate-400">CPS</span>}
                  </div>
                ))}
              </div>
            )}
            {config.keystrokes.show_space && (
              <div className="mt-1 flex h-8 w-[156px] items-center justify-center rounded-xl border border-white/15 bg-obsidian-950/75 text-[10px]">
                SPACE
              </div>
            )}
          </GlassCard>
          <GlassCard className="space-y-3 text-xs">
            {(
              [
                ['show_wasd', 'Show WASD keys'],
                ['show_mouse_buttons', 'Show LMB / RMB'],
                ['show_space', 'Show Space bar'],
                ['show_cps', 'Show CPS readout'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={config.keystrokes[k]}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      keystrokes: { ...config.keystrokes, [k]: e.target.checked },
                    })
                  }
                />
                {label}
              </label>
            ))}
            <div>
              <label className="mb-1 block text-slate-400">Active Key Accent</label>
              <input
                type="color"
                value={config.keystrokes.active_color}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    keystrokes: { ...config.keystrokes, active_color: e.target.value },
                  })
                }
                className="h-10 w-full rounded-xl border border-white/10 bg-transparent"
              />
            </div>
          </GlassCard>
        </div>
      )}

      {tab === 'binds' && (
        <div className="grid gap-5 md:grid-cols-2">
          <GlassCard className="space-y-3 text-xs">
            <h3 className="font-display text-sm font-semibold text-slate-100">Client Animations</h3>
            {(
              [
                ['smooth_sneak', 'Smooth sneak camera transition'],
                ['item_pickup_pop', 'Item pickup scale pop'],
                ['tab_list_fade', 'Tab list fade transition'],
                ['inventory_blur', 'Subtle inventory background blur'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={config.animations[k]}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      animations: { ...config.animations, [k]: e.target.checked },
                    })
                  }
                />
                {label}
              </label>
            ))}
          </GlassCard>
          <GlassCard className="space-y-3 text-xs">
            <h3 className="font-display text-sm font-semibold text-slate-100">Custom Keybinds</h3>
            {config.keybinds.map((kb, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3">
                <span className="text-slate-300">{kb.action}</span>
                <input
                  value={kb.key}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      keybinds: config.keybinds.map((x, i) =>
                        i === idx ? { ...x, key: e.target.value.toUpperCase() } : x
                      ),
                    })
                  }
                  className="input-glass w-28 py-1 text-center font-mono text-xs"
                />
              </div>
            ))}
          </GlassCard>
        </div>
      )}
    </div>
  );
}

function CrosshairPreview({ cfg }: { cfg: PvpClientConfig['crosshair'] }) {
  const stroke = cfg.outline_enabled ? `drop-shadow(0 0 1px ${cfg.outline_color})` : undefined;
  if (cfg.shape === 'dot') {
    return (
      <div
        style={{
          width: cfg.thickness * 2,
          height: cfg.thickness * 2,
          backgroundColor: cfg.color,
          borderRadius: 999,
          filter: stroke,
        }}
      />
    );
  }
  if (cfg.shape === 'circle') {
    return (
      <div
        style={{
          width: cfg.size * 2 + cfg.gap,
          height: cfg.size * 2 + cfg.gap,
          border: `${cfg.thickness}px solid ${cfg.color}`,
          borderRadius: 999,
          filter: stroke,
        }}
      />
    );
  }
  if (cfg.shape === 'diamond') {
    return (
      <div
        style={{
          width: cfg.size * 1.4,
          height: cfg.size * 1.4,
          border: `${cfg.thickness}px solid ${cfg.color}`,
          transform: 'rotate(45deg)',
          filter: stroke,
        }}
      />
    );
  }
  return (
    <div className="relative flex items-center justify-center" style={{ filter: stroke }}>
      {cfg.shape !== 't_shape' && (
        <span
          style={{
            position: 'absolute',
            bottom: cfg.gap,
            width: cfg.thickness,
            height: cfg.size,
            backgroundColor: cfg.color,
          }}
        />
      )}
      <span
        style={{
          position: 'absolute',
          top: cfg.gap,
          width: cfg.thickness,
          height: cfg.size,
          backgroundColor: cfg.color,
        }}
      />
      <span
        style={{
          position: 'absolute',
          right: cfg.gap,
          height: cfg.thickness,
          width: cfg.size,
          backgroundColor: cfg.color,
        }}
      />
      <span
        style={{
          position: 'absolute',
          left: cfg.gap,
          height: cfg.thickness,
          width: cfg.size,
          backgroundColor: cfg.color,
        }}
      />
    </div>
  );
}
