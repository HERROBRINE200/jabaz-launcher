import { useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { Check, Info, RotateCcw, Sparkles, Trash2, Upload } from 'lucide-react';
import capeObsidian from '@/assets/cape-obsidian.webp';
import { MinecraftPlayer3D, type PlayerPose } from '@/components/player/MinecraftPlayer3D';
import { GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import type { CosmeticItem } from '@/types';

export function CosmeticsPage() {
  const accounts = useLauncherStore((s) => s.accounts);
  const localPreviewSkin = useLauncherStore((s) => s.localPreviewSkin);
  const setLocalPreviewSkin = useLauncherStore((s) => s.setLocalPreviewSkin);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const activeAccount = accounts.find((a) => a.is_active) ?? null;
  const [items, setItems] = useState<CosmeticItem[]>([]);
  const [pose, setPose] = useState<PlayerPose>('idle');

  async function load() {
    if (!isTauriRuntime()) return;
    setItems(await api.listCosmetics().catch(() => []));
  }

  useEffect(() => {
    void load();
  }, []);

  const equipped = items.find((i) => i.equipped) ?? items[0] ?? null;
  const capePreviewSrc = equipped?.preview_data_url ?? capeObsidian;
  const skinSrc =
    localPreviewSkin ??
    activeAccount?.skin_url ??
    (activeAccount ? `https://mc-heads.net/skin/${encodeURIComponent(activeAccount.username)}` : null);

  async function handleImportCape() {
    const picked = await open({
      filters: [{ name: 'Cape Texture', extensions: ['png', 'webp'] }],
    });
    if (typeof picked !== 'string') return;
    const base = picked.split(/[\\/]/).pop()?.replace(/\.(png|webp)$/i, '') ?? 'Custom Cape';
    try {
      await api.importCustomCape(base, picked, activeAccount?.uuid);
      await load();
      pushToast({ kind: 'success', title: 'Custom cape import ho gaya!' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Import fail hua', message: extractErrorMessage(err) });
    }
  }

  function handleSkinUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/png')) {
      pushToast({ kind: 'warning', title: 'Sirf PNG skin upload karo' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLocalPreviewSkin(reader.result);
        pushToast({ kind: 'success', title: '3D Skin preview update ho gaya!' });
      }
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="3D Cosmetic Studio"
        subtitle="Apna skin aur cape ek saath interactive 3D player model par preview karo."
        actions={
          <>
            <label className="btn-secondary text-xs cursor-pointer">
              <Upload className="h-3.5 w-3.5 text-cyan-300" /> Upload Skin PNG
              <input type="file" accept="image/png" onChange={handleSkinUpload} className="hidden" />
            </label>
            {localPreviewSkin && (
              <button
                onClick={() => {
                  setLocalPreviewSkin(null);
                  pushToast({ kind: 'info', title: 'Default skin restore ho gaya' });
                }}
                className="btn-secondary text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Skin
              </button>
            )}
            <button onClick={() => void handleImportCape()} className="btn-primary text-xs">
              <Upload className="h-3.5 w-3.5" /> Import Custom Cape
            </button>
          </>
        }
      />

      <GlassCard className="flex items-start gap-3 border-cyan-400/20 p-4 text-xs text-slate-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
        <span>
          Custom skins aur capes yahan <strong>local 3D launcher preview</strong> hain. Multiplayer servers par doosre players ko dikhne ke liye official Mojang skin/cape ya supported cosmetic sync mod zaroori hota hai.
        </span>
      </GlassCard>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Live 3D Player + Cape Viewer */}
        <GlassCard elevated className="flex flex-col items-center justify-between gap-4 py-6 min-h-[420px]">
          <div className="flex rounded-xl border border-white/10 bg-obsidian-950/70 p-1">
            {(['idle', 'walk', 'wave'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPose(p)}
                className={`rounded-lg px-3 py-1 text-[11px] font-medium capitalize ${
                  pose === p ? 'bg-cyan-400/20 text-cyan-200' : 'text-slate-400'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <MinecraftPlayer3D
            skinUrl={skinSrc}
            capeUrl={capePreviewSrc}
            username={activeAccount?.username ?? 'Local Preview'}
            pose={pose}
            scale={1.0}
            autoRotate
          />

          <div className="text-center">
            <p className="font-display text-sm font-semibold text-slate-100">
              {equipped?.name ?? 'JABAZ Obsidian Prism Cape'}
            </p>
            <p className="text-[11px] text-slate-400">Drag 3D player to inspect front & cape back</p>
          </div>
        </GlassCard>

        {/* Cosmetic inventory */}
        <div className="lg:col-span-2 grid gap-3 sm:grid-cols-2 content-start">
          {(items.length > 0
            ? items
            : [
                {
                  id: 'preview-builtin',
                  account_uuid: null,
                  name: 'JABAZ Obsidian Prism Cape',
                  category: 'cape',
                  asset_path: null,
                  preview_key: 'obsidian_prism',
                  preview_data_url: null,
                  equipped: true,
                  requires_mod_sync: true,
                  visibility_notice: 'Local preview only.',
                  created_at: '',
                },
              ]
          ).map((item) => (
            <GlassCard key={item.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-cyan-300" />
                  <h3 className="text-sm font-semibold text-slate-100">{item.name}</h3>
                </div>
                <span className="badge-glass py-0.5 text-[10px] capitalize">{item.category}</span>
              </div>
              <p className="text-[11px] text-slate-400">{item.visibility_notice}</p>
              <div className="flex gap-2 mt-auto">
                <button
                  disabled={item.equipped || item.id === 'preview-builtin'}
                  onClick={async () => {
                    await api.equipCosmetic(item.id);
                    await load();
                  }}
                  className={item.equipped ? 'btn-secondary py-1.5 text-xs flex-1' : 'btn-primary py-1.5 text-xs flex-1'}
                >
                  {item.equipped ? (
                    <>
                      <Check className="h-3.5 w-3.5" /> Equipped
                    </>
                  ) : (
                    'Equip'
                  )}
                </button>
                {item.asset_path && (
                  <button
                    onClick={async () => {
                      await api.removeCosmetic(item.id);
                      await load();
                    }}
                    className="btn-danger py-1.5 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </GlassCard>
          ))}
        </div>
      </div>
    </div>
  );
}
