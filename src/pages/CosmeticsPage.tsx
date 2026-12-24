import { useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { Check, Info, Sparkles, Trash2, Upload } from 'lucide-react';
import capeObsidian from '@/assets/cape-obsidian.webp';
import { GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import type { CosmeticItem } from '@/types';

export function CosmeticsPage() {
  const accounts = useLauncherStore((s) => s.accounts);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const activeAccount = accounts.find((a) => a.is_active) ?? null;
  const [items, setItems] = useState<CosmeticItem[]>([]);

  async function load() {
    if (!isTauriRuntime()) return;
    setItems(await api.listCosmetics().catch(() => []));
  }

  useEffect(() => {
    void load();
  }, []);

  const equipped = items.find((i) => i.equipped) ?? items[0] ?? null;
  const previewSrc =
    equipped?.preview_data_url ??
    (equipped?.preview_key === 'obsidian_prism' || !equipped ? capeObsidian : capeObsidian);

  async function handleImportCape() {
    const picked = await open({
      filters: [{ name: 'Cape Texture', extensions: ['png', 'webp'] }],
    });
    if (typeof picked !== 'string') return;
    const base = picked.split(/[\\/]/).pop()?.replace(/\.(png|webp)$/i, '') ?? 'Custom Cape';
    try {
      await api.importCustomCape(base, picked, activeAccount?.uuid);
      await load();
      pushToast({ kind: 'success', title: 'Custom cape imported' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Import failed', message: extractErrorMessage(err) });
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Cosmetic Studio"
        subtitle="Preview capes and manage account cosmetics with clear visibility transparency."
        actions={
          <button onClick={() => void handleImportCape()} className="btn-primary text-xs">
            <Upload className="h-3.5 w-3.5" /> Import Custom Cape
          </button>
        }
      />

      <GlassCard className="flex items-start gap-3 border-cyan-400/20 p-4 text-xs text-slate-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
        <span>
          Custom capes imported into Cosmetic Studio are <strong>local previews</strong> unless paired with an authorized cosmetic sync mod or official Mojang cape. JABAZ Launcher never claims a local cape is visible to other multiplayer players without server/client support.
        </span>
      </GlassCard>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* 3D tilt cape preview */}
        <GlassCard elevated className="flex flex-col items-center justify-center gap-4 py-8">
          <div className="glass-card-3d overflow-hidden rounded-2xl border border-white/15 bg-obsidian-950/70 p-3 shadow-2xl">
            <img
              src={previewSrc}
              alt={equipped?.name ?? 'JABAZ Obsidian Prism Cape'}
              className="h-72 w-48 rounded-xl object-cover"
            />
          </div>
          <div className="text-center">
            <p className="font-display text-base font-semibold text-slate-100">
              {equipped?.name ?? 'JABAZ Obsidian Prism Cape'}
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              Account: {activeAccount ? activeAccount.username : 'Not signed in'}
            </p>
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
