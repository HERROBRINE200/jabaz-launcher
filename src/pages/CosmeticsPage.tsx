import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Eye,
  EyeOff,
  Layers,
  Plus,
  RotateCcw,
  RotateCw,
  Shirt,
  Sparkles,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { MinecraftPlayer3D, type PlayerPose } from '@/components/player/MinecraftPlayer3D';
import { FloatingSubDock, GlassCard, GlassTabs } from '@/components/ui/GlassPrimitives';
import { useLauncherStore, type SkinLayerVisibility } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime, pickFile } from '@/lib/api';
import {
  generateCapeCardPreview,
  generateMinecraftPresetSkin,
  generatePresetHeadPreview,
  SKIN_PRESETS,
} from '@/lib/skinPresets';
import type { CosmeticItem } from '@/types';

const LAYER_CONTROLS: { key: keyof SkinLayerVisibility; label: string; desc: string }[] = [
  { key: 'hat', label: 'Hat / Hair 3D', desc: 'Outer head layer' },
  { key: 'jacket', label: 'Jacket / Armor 3D', desc: 'Outer torso layer' },
  { key: 'sleeves', label: 'Sleeves 3D', desc: 'Left & right outer arms' },
  { key: 'pants', label: 'Pants / Boots 3D', desc: 'Left & right outer legs' },
  { key: 'cape', label: '3D Cape', desc: 'Flowing back cape' },
];

type LooksTab = 'skins' | 'capes' | 'layers';

export function CosmeticsPage() {
  const accounts = useLauncherStore((s) => s.accounts);
  const refreshAccounts = useLauncherStore((s) => s.refreshAccounts);
  const localPreviewSkin = useLauncherStore((s) => s.localPreviewSkin);
  const setLocalPreviewSkin = useLauncherStore((s) => s.setLocalPreviewSkin);
  const selectedSkinPreset = useLauncherStore((s) => s.selectedSkinPreset);
  const setSelectedSkinPreset = useLauncherStore((s) => s.setSelectedSkinPreset);
  const skinModelType = useLauncherStore((s) => s.skinModelType);
  const setSkinModelType = useLauncherStore((s) => s.setSkinModelType);
  const skinLayers = useLauncherStore((s) => s.skinLayers);
  const setSkinLayer = useLauncherStore((s) => s.setSkinLayer);
  const setAllSkinOuterLayers = useLauncherStore((s) => s.setAllSkinOuterLayers);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const activeAccount = accounts.find((a) => a.is_active) ?? null;
  const [tab, setTab] = useState<LooksTab>('skins');
  const [items, setItems] = useState<CosmeticItem[]>([]);
  const [pose, setPose] = useState<PlayerPose>('idle');
  const [autoRotate, setAutoRotate] = useState(true);
  const [capeEnabled, setCapeEnabled] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [syncingSkin, setSyncingSkin] = useState(false);

  async function load() {
    if (!isTauriRuntime()) return;
    const [cosmeticsList, capeOn] = await Promise.all([
      api.listCosmetics().catch(() => []),
      api.getCapeEnabled().catch(() => true),
    ]);
    setItems(cosmeticsList);
    setCapeEnabled(capeOn);
  }

  useEffect(() => {
    void load();
  }, []);

  const equipped = items.find((i) => i.equipped) ?? items[0] ?? null;
  const capePreviewSrc = capeEnabled ? (equipped?.preview_data_url ?? null) : null;
  const skinSrc =
    localPreviewSkin ??
    activeAccount?.skin_url ??
    (activeAccount ? `https://mc-heads.net/skin/${encodeURIComponent(activeAccount.username)}` : null);

  function resolveVariantForSave(presetId?: string): string {
    if (skinModelType === 'slim') return 'slim';
    if (skinModelType === 'default') return 'classic';
    const targetPreset = presetId ?? selectedSkinPreset;
    const found = SKIN_PRESETS.find((p) => p.id === targetPreset);
    return found?.model === 'slim' ? 'slim' : 'classic';
  }

  async function persistSkinInGame(dataUrl: string, variant: string, syncMojang = false) {
    if (!isTauriRuntime() || !dataUrl) return;
    try {
      const updated = await api.setActiveSkin(dataUrl, variant, syncMojang);
      if (updated) {
        await refreshAccounts();
      }
      pushToast({
        kind: 'success',
        title: syncMojang ? 'Skin synced to Microsoft & Game!' : 'Skin applied in-game!',
        message: syncMojang
          ? 'Official Minecraft profile + local resource pack updated.'
          : 'Minecraft launch karne par yeh skin auto-apply hogi.',
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Skin sync failed', message: extractErrorMessage(err) });
    }
  }

  async function handleImportCape() {
    try {
      const picked = await pickFile({
        filters: [{ name: 'Cape Texture', extensions: ['png', 'webp'] }],
      });
      if (!picked) return;
      const base = picked.split(/[\\/]/).pop()?.replace(/\.(png|webp)$/i, '') ?? 'Custom Cape';
      await api.importCustomCape(base, picked, activeAccount?.uuid);
      await load();
      setCapeEnabled(true);
      setSkinLayer('cape', true);
      pushToast({ kind: 'success', title: 'Custom cape imported & applied in-game!' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Import fail hua', message: extractErrorMessage(err) });
    }
  }

  function handleSkinFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/png')) {
      pushToast({ kind: 'warning', title: 'Sirf PNG skin upload karo', message: 'Standard 64×64 Minecraft PNG skin select karo.' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      pushToast({ kind: 'warning', title: 'File bahut badi hai', message: 'Maximum 2 MB PNG allowed hai.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        setLocalPreviewSkin(dataUrl);
        setAllSkinOuterLayers(true);
        void persistSkinInGame(dataUrl, resolveVariantForSave(), false);
      }
    };
    reader.readAsDataURL(file);
  }

  const headThumbnails = useMemo(
    () =>
      Object.fromEntries(
        SKIN_PRESETS.map((preset) => [preset.id, generatePresetHeadPreview(preset.id, 64)])
      ),
    []
  );
  const defaultCapeThumb = useMemo(() => generateCapeCardPreview(), []);

  const allOuterEnabled =
    skinLayers.hat && skinLayers.jacket && skinLayers.sleeves && skinLayers.pants;

  const cyclePose = () => {
    const order: PlayerPose[] = ['idle', 'walk', 'run', 'wave', 'fly'];
    setPose(order[(order.indexOf(pose) + 1) % order.length]);
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-12">
        {/* LEFT 2/3 AREA — FastClient Screenshot 5 "LOOKS" Layout */}
        <GlassCard className="lg:col-span-8 flex flex-col justify-between min-h-[540px] p-5">
          <div>
            {/* Top Bar */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h1 className="font-display text-lg font-bold text-white">
                  {tab === 'skins' ? 'Skins' : tab === 'capes' ? 'Capes' : '3D Outer Layers'}
                </h1>
                <span className="rounded-md border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  In-Game Sync Active
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeAccount?.entitlement_verified && (
                  <button
                    type="button"
                    disabled={syncingSkin}
                    onClick={async () => {
                      const url = localPreviewSkin ?? generateMinecraftPresetSkin(selectedSkinPreset);
                      if (!url) return;
                      setSyncingSkin(true);
                      await persistSkinInGame(url, resolveVariantForSave(), true);
                      setSyncingSkin(false);
                    }}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    {syncingSkin ? 'Syncing...' : 'Sync to Microsoft'}
                  </button>
                )}
                {localPreviewSkin && (
                  <button
                    onClick={() => {
                      setLocalPreviewSkin(null);
                      if (isTauriRuntime()) void api.clearActiveSkin().catch(() => {});
                      pushToast({ kind: 'info', title: 'Preset skin restored' });
                    }}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reset Upload
                  </button>
                )}
                <label className="btn-primary py-1.5 text-xs cursor-pointer">
                  <Upload className="h-3.5 w-3.5" /> Upload Skin PNG
                  <input
                    type="file"
                    accept="image/png"
                    onChange={(e) => {
                      handleSkinFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* TAB: SKINS */}
            {tab === 'skins' && (
              <div className="grid gap-3.5 sm:grid-cols-3">
                {SKIN_PRESETS.map((preset) => {
                  const isSelected = !localPreviewSkin && selectedSkinPreset === preset.id;
                  const headSrc = headThumbnails[preset.id];
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setLocalPreviewSkin(null);
                        setSelectedSkinPreset(preset.id);
                        setAllSkinOuterLayers(true);
                        const dataUrl = generateMinecraftPresetSkin(preset.id);
                        if (dataUrl) {
                          void persistSkinInGame(dataUrl, resolveVariantForSave(preset.id), false);
                        }
                      }}
                      className={`glass-card-3d relative flex h-40 flex-col items-center justify-between rounded-2xl border p-4 text-center ${
                        isSelected
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                          : 'border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="text-xs font-semibold text-white">{preset.name}</span>
                      {isSelected && (
                        <span
                          className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full text-white"
                          style={{ backgroundColor: 'var(--accent-primary)' }}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                      {headSrc ? (
                        <img
                          src={headSrc}
                          alt={preset.name}
                          className="h-14 w-14 rounded-xl border border-white/20 shadow-lg"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      ) : (
                        <div
                          className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/20 text-sm font-extrabold text-white shadow-lg"
                          style={{ backgroundColor: preset.accent }}
                        >
                          3D
                        </div>
                      )}
                      <span className="text-[10px] uppercase tracking-wider text-zinc-400">
                        {preset.model} • 4/4 Layers
                      </span>
                    </button>
                  );
                })}

                {/* + ADD SKIN CARD */}
                <label className="glass-card-3d flex h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 bg-white/[0.02] p-4 text-center hover:border-white/40 hover:bg-white/[0.05]">
                  <Plus className="h-6 w-6 text-zinc-400" />
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Add Skin PNG
                  </span>
                  <span className="text-[10px] text-zinc-500">64×64 with 3D layers</span>
                  <input
                    type="file"
                    accept="image/png"
                    onChange={(e) => {
                      handleSkinFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            )}

            {/* TAB: CAPES (Screenshot 5 layout!) */}
            {tab === 'capes' && (
              <div className="grid gap-3.5 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    setCapeEnabled(false);
                    setSkinLayer('cape', false);
                    if (isTauriRuntime()) void api.setCapeEnabled(false).catch(() => {});
                  }}
                  className={`glass-card-3d relative flex h-44 flex-col items-center justify-between rounded-2xl border p-4 ${
                    !capeEnabled
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                      : 'border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.06]'
                  }`}
                >
                  <span className="text-xs font-semibold text-white">No Cape</span>
                  <Ban className="h-10 w-10 text-zinc-500" />
                  <span className="text-[10px] text-zinc-500">Hidden</span>
                </button>

                {(items.length > 0
                  ? items
                  : [
                      {
                        id: 'preview-builtin',
                        account_uuid: null,
                        name: 'JABAZ Cape',
                        category: 'cape',
                        asset_path: null,
                        preview_key: 'obsidian_prism',
                        preview_data_url: null,
                        equipped: true,
                        requires_mod_sync: true,
                        visibility_notice: 'Local preview.',
                        created_at: '',
                      },
                    ]
                ).map((item) => {
                  const isActive = capeEnabled && item.equipped;
                  const capeImg = item.preview_data_url ?? defaultCapeThumb;
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        setCapeEnabled(true);
                        setSkinLayer('cape', true);
                        if (isTauriRuntime()) void api.setCapeEnabled(true).catch(() => {});
                        if (item.id !== 'preview-builtin') {
                          void api
                            .equipCosmetic(item.id)
                            .then(load)
                            .catch((err) =>
                              pushToast({ kind: 'error', title: 'Equip failed', message: extractErrorMessage(err) })
                            );
                        }
                      }}
                      className={`glass-card-3d relative flex h-44 cursor-pointer flex-col items-center justify-between rounded-2xl border p-4 ${
                        isActive
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                          : 'border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="text-xs font-semibold text-white">{item.name}</span>
                      {isActive && (
                        <span
                          className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full text-white"
                          style={{ backgroundColor: 'var(--accent-primary)' }}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                      {capeImg ? (
                        <img
                          src={capeImg}
                          alt={item.name}
                          className="h-20 w-12 rounded-lg border border-white/20 object-cover shadow-lg"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      ) : (
                        <div className="flex h-20 w-12 items-center justify-center rounded-lg border border-white/20 bg-zinc-900 shadow-lg">
                          <Sparkles className="h-5 w-5 text-[var(--accent-primary)]" />
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-zinc-400">In-Game Pack</span>
                        {item.asset_path && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void api
                                .removeCosmetic(item.id)
                                .then(load)
                                .catch((err) =>
                                  pushToast({
                                    kind: 'error',
                                    title: 'Remove failed',
                                    message: extractErrorMessage(err),
                                  })
                                );
                            }}
                            className="rounded p-1 text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => void handleImportCape()}
                  className="glass-card-3d flex h-44 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 bg-white/[0.02] p-4 hover:border-white/40 hover:bg-white/[0.05]"
                >
                  <Plus className="h-6 w-6 text-zinc-400" />
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Add Cape
                  </span>
                </button>
              </div>
            )}

            {/* TAB: 3D OUTER LAYERS */}
            {tab === 'layers' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <GlassTabs
                    layoutId="skin-model-tabs"
                    value={skinModelType}
                    onChange={setSkinModelType}
                    tabs={[
                      { id: 'auto-detect', label: 'Auto-Detect' },
                      { id: 'default', label: 'Classic (4px)' },
                      { id: 'slim', label: 'Slim (3px)' },
                    ]}
                  />
                  <button
                    type="button"
                    onClick={() => setAllSkinOuterLayers(!allOuterEnabled)}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    {allOuterEnabled ? 'Hide All Outer Layers' : 'Show All 3D Layers'}
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {LAYER_CONTROLS.map(({ key, label, desc }) => {
                    const active = key === 'cape' ? capeEnabled && skinLayers.cape : skinLayers[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          if (key === 'cape') {
                            const nextCape = !active;
                            setCapeEnabled(nextCape);
                            if (isTauriRuntime()) void api.setCapeEnabled(nextCape).catch(() => {});
                          }
                          setSkinLayer(key, !active);
                        }}
                        className={`flex items-center justify-between rounded-2xl border p-4 text-left transition ${
                          active
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-white'
                            : 'border-white/[0.09] bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <div>
                          <p className="text-sm font-semibold">{label}</p>
                          <p className="mt-0.5 text-xs opacity-75">{desc}</p>
                        </div>
                        {active ? (
                          <Eye className="h-4 w-4 text-[var(--accent-primary)]" />
                        ) : (
                          <EyeOff className="h-4 w-4 text-zinc-500" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <p className="mt-6 text-[11px] text-zinc-500">
            Selected skin &amp; cape textures automatically generate and enable <code className="font-mono text-zinc-300">JABAZ_Client_Cosmetics.zip</code> inside your game instance on every launch (and Microsoft accounts can also sync live to Mojang servers via &ldquo;Sync to Microsoft&rdquo;).
          </p>
        </GlassCard>

        {/* RIGHT 1/3 AREA — Dedicated Full-Height 3D Preview Panel (Screenshot 5 style!) */}
        <GlassCard
          elevated
          spotlight
          className={`lg:col-span-4 flex flex-col items-center justify-between min-h-[540px] p-5 transition ${
            dragOver ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]' : ''
          }`}
        >
          <div className="flex w-full items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">Preview</h2>
            <span className="rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[10px] uppercase text-zinc-300">
              {pose}
            </span>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              handleSkinFile(e.dataTransfer.files?.[0]);
            }}
            className="flex flex-col items-center"
          >
            <MinecraftPlayer3D
              skinUrl={skinSrc}
              capeUrl={capePreviewSrc}
              layers={{ ...skinLayers, cape: capeEnabled && skinLayers.cape }}
              pose={pose}
              width={275}
              height={345}
              zoom={0.88}
              autoRotate={autoRotate}
              showPedestal={false}
            />
          </div>

          <div className="w-full space-y-3">
            <p className="text-center text-[11px] text-zinc-500">
              Drag to rotate • Drop PNG skin
            </p>

            {/* 4-Icon Floating Control Strip matching Screenshot 5 */}
            <div className="mx-auto flex w-fit items-center gap-1 rounded-xl border border-white/[0.12] bg-black/40 p-1 backdrop-blur-md">
              <button
                type="button"
                onClick={cyclePose}
                title={`Pose: ${pose} (click to switch)`}
                className="rounded-lg p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white"
              >
                <User className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setAllSkinOuterLayers(!allOuterEnabled)}
                title={`3D Outer Layers: ${allOuterEnabled ? 'ON' : 'OFF'}`}
                className={`rounded-lg p-2 transition ${
                  allOuterEnabled ? 'bg-white/15 text-[var(--accent-primary)]' : 'text-zinc-400 hover:bg-white/10'
                }`}
              >
                <Layers className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setSkinModelType(
                    skinModelType === 'default' ? 'slim' : skinModelType === 'slim' ? 'auto-detect' : 'default'
                  )
                }
                title={`Arm Model: ${skinModelType}`}
                className="rounded-lg px-2 py-1.5 font-mono text-[11px] font-semibold text-zinc-300 transition hover:bg-white/10 hover:text-white"
              >
                {skinModelType === 'slim' ? '3px' : skinModelType === 'default' ? '4px' : 'Auto'}
              </button>
              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                title="Toggle Auto-Rotate"
                className={`rounded-lg p-2 transition ${
                  autoRotate ? 'bg-white/15 text-[var(--accent-primary)]' : 'text-zinc-400 hover:bg-white/10'
                }`}
              >
                <RotateCw className={`h-4 w-4 ${autoRotate ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
              </button>
            </div>

            <div className="flex items-center justify-center gap-2 rounded-xl border border-white/[0.10] bg-white/[0.04] py-2.5 text-xs font-medium text-zinc-200">
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              Currently equipped: {localPreviewSkin ? 'Custom PNG' : selectedSkinPreset}
            </div>
          </div>
        </GlassCard>
      </div>

      {/* Floating Bottom Glass Pill Dock (Skins | Capes | 3D Layers) */}
      <FloatingSubDock
        layoutId="looks-sub-dock"
        items={[
          { id: 'skins', label: 'Skins', icon: User, active: tab === 'skins', onClick: () => setTab('skins') },
          { id: 'capes', label: 'Capes', icon: Shirt, active: tab === 'capes', onClick: () => setTab('capes') },
          { id: 'layers', label: '3D Layers', icon: Layers, active: tab === 'layers', onClick: () => setTab('layers') },
        ]}
      />
    </div>
  );
}
