import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Compass,
  Clock,
  Cpu,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Gauge,
  Heart,
  Keyboard,
  Layers,
  MapPin,
  Save,
  Search,
  Settings,
  Shield,
  Sparkles,
  Timer,
  Upload,
  Wifi,
} from 'lucide-react';
import { FloatingSubDock, GlassCard, GlassSwitch } from '@/components/ui/GlassPrimitives';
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
    color: '#ff6b1a',
    outline_enabled: true,
    outline_color: '#08090c',
    dynamic_movement: true,
  },
  keystrokes: {
    enabled: true,
    show_wasd: true,
    show_mouse_buttons: true,
    show_space: true,
    show_cps: true,
    custom_keys: ['SHIFT', 'CTRL'],
    active_color: '#ff6b1a',
    background_color: '#0b0d12cc',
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

const MODULE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  fps: Gauge,
  cps: Activity,
  ping: Wifi,
  coords: MapPin,
  direction: Compass,
  armor: Shield,
  potions: Heart,
  keystrokes: Keyboard,
  clock: Clock,
  stopwatch: Timer,
  memory: Cpu,
};

type PvpTab = 'all' | 'hud' | 'crosshair' | 'keystrokes' | 'binds';

export function PvpClientPage() {
  const profiles = useLauncherStore((s) => s.profiles);
  const selectedProfileId = useLauncherStore((s) => s.selectedProfileId);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;

  const [presets, setPresets] = useState<PvpPresetRecord[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [config, setConfig] = useState<PvpClientConfig>(DEFAULT_CONFIG);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [tab, setTab] = useState<PvpTab>('all');
  const [search, setSearch] = useState('');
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
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jabaz-pvp-${config.profile_name.toLowerCase().replace(/\s+/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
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

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return config.hud_modules.filter((m) => (q ? m.label.toLowerCase().includes(q) : true));
  }, [config.hud_modules, search]);

  return (
    <div className="space-y-4">
      {/* Top FastClient-style Module Search & Action Bar (Screenshot 1) */}
      <GlassCard className="flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div className="flex items-center gap-3 flex-1 min-w-[240px]">
          <h1 className="font-display text-lg font-bold text-white pl-1">PvP HUD</h1>
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${config.hud_modules.length} modules...`}
              className="input-glass py-1.5 pl-8 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
                <option key={p.id} value={p.id} className="bg-zinc-900">
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={() => {
              setConfig(DEFAULT_CONFIG);
              pushToast({ kind: 'info', title: 'Reset to default HUD layout' });
            }}
            className="btn-secondary py-1.5 text-xs"
          >
            Reset
          </button>
          <button onClick={exportJson} className="btn-secondary py-1.5 text-xs">
            <Download className="h-3.5 w-3.5" /> Export
          </button>
          <label className="btn-secondary py-1.5 text-xs cursor-pointer">
            <Upload className="h-3.5 w-3.5" /> Import
            <input type="file" accept="application/json" onChange={importJson} className="hidden" />
          </label>
          <button onClick={() => void handleSaveAndSync()} className="btn-primary py-1.5 text-xs">
            <Save className="h-3.5 w-3.5" /> Save &amp; Sync
          </button>
        </div>
      </GlassCard>

      {/* SCREENSHOT 1 SIGNATURE 4-COLUMN MODULE TOGGLE GRID */}
      {tab === 'all' && (
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {filteredModules.map((m) => {
            const Icon = MODULE_ICONS[m.id] ?? Shield;
            return (
              <div
                key={m.id}
                onClick={() =>
                  setConfig({
                    ...config,
                    hud_modules: config.hud_modules.map((x) =>
                      x.id === m.id ? { ...x, enabled: !x.enabled } : x
                    ),
                  })
                }
                className="glass-panel glass-card-3d relative flex h-36 cursor-pointer flex-col justify-between overflow-hidden rounded-2xl p-0"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTab('hud');
                  }}
                  aria-label={`Configure ${m.label}`}
                  className="absolute right-3 top-3 rounded-lg p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  <Settings className="h-3.5 w-3.5" />
                </button>

                <div className="flex flex-1 items-center justify-center pt-2">
                  <Icon
                    className={`h-8 w-8 transition ${
                      m.enabled ? 'text-white' : 'text-zinc-500'
                    }`}
                  />
                </div>

                {/* Bottom Status Strip matching Screenshot 1! */}
                <div
                  className="w-full py-2 text-center text-xs font-semibold transition-colors"
                  style={
                    m.enabled
                      ? { backgroundColor: 'var(--accent-primary)', color: 'var(--accent-contrast)' }
                      : { backgroundColor: 'rgba(255,255,255,0.04)', color: '#a1a1aa' }
                  }
                >
                  {m.label}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'hud' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <div
              ref={canvasRef}
              onPointerMove={handleCanvasMove}
              onPointerUp={() => setDraggingId(null)}
              onPointerLeave={() => setDraggingId(null)}
              className="glass-panel-elevated relative aspect-video w-full overflow-hidden rounded-2xl select-none"
            >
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
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-white'
                        : 'border-white/15 bg-black/70 text-zinc-100'
                    }`}
                  >
                    {m.id === 'fps' && 'FPS: 240'}
                    {m.id === 'cps' && 'CPS: 12 | 8'}
                    {m.id === 'ping' && 'PING: 24 ms'}
                    {m.id === 'coords' && 'X: 0  Y: 64  Z: 0'}
                    {m.id === 'direction' && '[ N ]'}
                    {m.id === 'armor' && 'ARMOR HUD'}
                    {m.id === 'potions' && 'EFFECTS'}
                    {m.id === 'clock' && '12:00'}
                    {m.id === 'stopwatch' && '00:00.0'}
                    {m.id === 'memory' && 'MEM: 42%'}
                    {m.id === 'keystrokes' && 'W A S D'}
                  </div>
                ))}
              <span className="pointer-events-none absolute bottom-2 right-3 text-[10px] text-zinc-500">
                Drag HUD widgets to position • Layout saves to config/jabaz-client.json
              </span>
            </div>
          </div>

          <GlassCard className="max-h-[440px] overflow-y-auto space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-white">HUD Modules</h3>
            {config.hud_modules.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-zinc-200">{m.label}</span>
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
                      <Eye className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-zinc-500" />
                    )}
                  </button>
                </div>
                {m.enabled && (
                  <div className="flex items-center gap-2 text-[10px] text-zinc-400">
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
                      className="flex-1 accent-[var(--accent-primary)]"
                    />
                  </div>
                )}
              </div>
            ))}
          </GlassCard>
        </div>
      )}

      {tab === 'crosshair' && (
        <div className="grid gap-4 md:grid-cols-2">
          <GlassCard elevated className="flex min-h-[280px] items-center justify-center">
            <div className="scale-[2.2]">
              <CrosshairPreview cfg={config.crosshair} />
            </div>
          </GlassCard>
          <GlassCard className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-zinc-400">Shape</label>
                <select
                  value={config.crosshair.shape}
                  onChange={(e) =>
                    setConfig({ ...config, crosshair: { ...config.crosshair, shape: e.target.value } })
                  }
                  className="input-glass"
                >
                  {['cross', 'dot', 'circle', 't_shape', 'diamond'].map((s) => (
                    <option key={s} value={s} className="bg-zinc-900">
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-zinc-400">Color</label>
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
                <span className="flex justify-between text-zinc-300">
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
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            ))}
            <div className="flex flex-wrap gap-5 pt-2">
              <GlassSwitch
                size="sm"
                checked={config.crosshair.outline_enabled}
                onChange={(checked) =>
                  setConfig({
                    ...config,
                    crosshair: { ...config.crosshair, outline_enabled: checked },
                  })
                }
                label="Outline"
              />
              <GlassSwitch
                size="sm"
                checked={config.crosshair.dynamic_movement}
                onChange={(checked) =>
                  setConfig({
                    ...config,
                    crosshair: { ...config.crosshair, dynamic_movement: checked },
                  })
                }
                label="Dynamic movement spread"
              />
            </div>
          </GlassCard>
        </div>
      )}

      {tab === 'keystrokes' && (
        <div className="grid gap-4 md:grid-cols-2">
          <GlassCard className="flex flex-col items-center justify-center gap-1.5 py-8 font-mono text-xs font-semibold">
            {config.keystrokes.show_wasd && (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/15 bg-black/50 text-white">
                  W
                </div>
                <div className="flex gap-1.5">
                  {['A', 'S', 'D'].map((k) => (
                    <div
                      key={k}
                      className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/15 bg-black/50 text-white"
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
                    className="flex h-11 w-[75px] flex-col items-center justify-center rounded-xl border bg-black/50 text-[10px]"
                    style={{ borderColor: `${config.keystrokes.active_color}66` }}
                  >
                    <span>{b}</span>
                    {config.keystrokes.show_cps && <span className="text-[9px] text-zinc-400">CPS</span>}
                  </div>
                ))}
              </div>
            )}
            {config.keystrokes.show_space && (
              <div className="mt-1 flex h-8 w-[156px] items-center justify-center rounded-xl border border-white/15 bg-black/50 text-[10px]">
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
              <GlassSwitch
                key={k}
                size="sm"
                fullWidth
                checked={config.keystrokes[k]}
                onChange={(checked) =>
                  setConfig({
                    ...config,
                    keystrokes: { ...config.keystrokes, [k]: checked },
                  })
                }
                label={label}
              />
            ))}
            <div>
              <label className="mb-1 block text-zinc-400">Active Key Accent</label>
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
        <div className="grid gap-4 md:grid-cols-2">
          <GlassCard className="space-y-3 text-xs">
            <h3 className="font-display text-sm font-semibold text-white">Client Animations</h3>
            {(
              [
                ['smooth_sneak', 'Smooth sneak camera transition'],
                ['item_pickup_pop', 'Item pickup scale pop'],
                ['tab_list_fade', 'Tab list fade transition'],
                ['inventory_blur', 'Subtle inventory background blur'],
              ] as const
            ).map(([k, label]) => (
              <GlassSwitch
                key={k}
                size="sm"
                fullWidth
                checked={config.animations[k]}
                onChange={(checked) =>
                  setConfig({
                    ...config,
                    animations: { ...config.animations, [k]: checked },
                  })
                }
                label={label}
              />
            ))}
          </GlassCard>
          <GlassCard className="space-y-3 text-xs">
            <h3 className="font-display text-sm font-semibold text-white">Custom Keybinds</h3>
            {config.keybinds.map((kb, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3">
                <span className="text-zinc-300">{kb.action}</span>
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

      {/* Floating Bottom Glass Pill Dock (Screenshot 1 signature!) */}
      <FloatingSubDock
        layoutId="pvp-sub-dock"
        items={[
          { id: 'all', label: 'All Modules', icon: Layers, active: tab === 'all', onClick: () => setTab('all') },
          { id: 'hud', label: 'HUD Editor', icon: Shield, active: tab === 'hud', onClick: () => setTab('hud') },
          { id: 'crosshair', label: 'Crosshair', icon: Crosshair, active: tab === 'crosshair', onClick: () => setTab('crosshair') },
          { id: 'keystrokes', label: 'Keystrokes', icon: Keyboard, active: tab === 'keystrokes', onClick: () => setTab('keystrokes') },
          { id: 'binds', label: 'Animations & Binds', icon: Sparkles, active: tab === 'binds', onClick: () => setTab('binds') },
        ]}
      />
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
