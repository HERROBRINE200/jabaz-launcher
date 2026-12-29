import { useState } from 'react';
import {
  Gamepad2,
  Info,
  LogOut,
  Settings,
  Shield,
  Sparkles,
  User,
  UserPlus,
} from 'lucide-react';
import { EmptyState, FloatingSubDock, GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';

export function AccountsPage() {
  const accounts = useLauncherStore((s) => s.accounts);
  const refreshAccounts = useLauncherStore((s) => s.refreshAccounts);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [offlineName, setOfflineName] = useState('');
  const [creatingOffline, setCreatingOffline] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);

  const trimmedName = offlineName.trim();
  const previewName =
    trimmedName.length >= 3 && /^[a-zA-Z0-9_]+$/.test(trimmedName) ? trimmedName : 'Steve';

  async function handleCreateCracked(e: React.FormEvent) {
    e.preventDefault();
    if (!trimmedName) return;
    if (!/^[a-zA-Z0-9_]{3,16}$/.test(trimmedName)) {
      setLastError('Username 3 se 16 characters ka hona chahiye (sirf A-Z, 0-9, aur _).');
      return;
    }
    if (!isTauriRuntime()) {
      pushToast({
        kind: 'info',
        title: `Cracked Login Ready (${trimmedName})`,
        message: 'Desktop .exe mein account save hokar turant Play hoga.',
      });
      return;
    }
    setCreatingOffline(true);
    setLastError(null);
    try {
      const acc = await api.loginCracked(trimmedName);
      await refreshAccounts();
      setOfflineName('');
      pushToast({
        kind: 'success',
        title: `${acc.username} logged in (Cracked)!`,
        message: 'Singleplayer, LAN & Cracked servers ke liye ready.',
      });
    } catch (err) {
      const msg = extractErrorMessage(err);
      setLastError(msg);
      pushToast({ kind: 'error', title: 'Cracked login error', message: msg });
    } finally {
      setCreatingOffline(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Cracked Accounts"
        subtitle="Instant Cracked Login — Singleplayer, LAN worlds, aur Cracked multiplayer servers ke liye bina password ya Client ID ke ready."
        actions={
          <button
            type="button"
            onClick={() => document.getElementById('cracked-login-input')?.focus()}
            className="btn-primary text-xs px-5 py-2.5"
          >
            <UserPlus className="h-4 w-4" />
            Add Cracked Player
          </button>
        }
      />

      {/* Quick Cracked Login Card (Instant Play) */}
      <GlassCard elevated className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <img
              src={`https://mc-heads.net/avatar/${encodeURIComponent(previewName)}/48`}
              alt={previewName}
              className="h-12 w-12 shrink-0 rounded-xl border border-white/15 bg-black object-cover"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-sm font-semibold text-white">
                  Cracked Login (Instant Offline Mode)
                </h2>
                <span className="rounded-full border border-amber-400/35 bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                  No Password / No Client ID
                </span>
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Sirf apna Minecraft username daalo aur turant Cracked login karke Play karo.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleCreateCracked} className="flex flex-wrap gap-2">
          <input
            id="cracked-login-input"
            value={offlineName}
            onChange={(e) => setOfflineName(e.target.value)}
            placeholder="Enter Cracked username (e.g. Steve, JabazPro)..."
            maxLength={16}
            className="input-glass flex-1 min-w-[220px] text-xs"
          />
          <button
            type="submit"
            disabled={creatingOffline || trimmedName.length < 3}
            className="btn-primary text-xs"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {creatingOffline ? 'Logging in...' : 'Cracked Login'}
          </button>
        </form>

        {lastError && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
            <strong>Error:</strong> {lastError}
          </div>
        )}
      </GlassCard>

      {/* Info cards */}
      <div className="grid gap-4 md:grid-cols-2">
        <GlassCard className="flex items-start gap-3 border-white/10 p-4 text-xs text-zinc-300">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
          <span>
            <strong>Cracked-Only Edition:</strong> Koi external login wall, password, ya Azure Client ID nahi lagta. Aapke saved player names local database mein securely store rehte hain.
          </span>
        </GlassCard>
        <GlassCard className="flex items-start gap-3 border-white/10 p-4 text-xs text-zinc-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            <strong>In-Game Skin &amp; Cape Sync:</strong> Cracked mode mein bhi aapki chosen Skin aur Cape automatically <code className="font-mono text-white">JABAZ_Client_Cosmetics.zip</code> pack ke through game ke andar lagti hai.
          </span>
        </GlassCard>
      </div>

      {/* Linked accounts */}
      {accounts.length === 0 ? (
        <EmptyState
          icon={<Gamepad2 className="h-5 w-5" />}
          title="Koi Cracked account added nahi hai"
          description="Upar apna Minecraft username daal kar Cracked Login par click karo."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {accounts.map((acc) => (
            <GlassCard key={acc.id} elevated={acc.is_active} className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <img
                  src={`https://mc-heads.net/avatar/${encodeURIComponent(acc.username)}/48`}
                  alt={acc.username}
                  className="h-12 w-12 shrink-0 rounded-xl border border-white/15 bg-black object-cover"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate font-display text-base font-semibold text-white">
                      {acc.username}
                    </h3>
                    <span className="rounded-full border border-amber-400/35 bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                      Cracked
                    </span>
                  </div>
                  <p className="truncate font-mono text-[11px] text-zinc-500">{acc.uuid}</p>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    Cracked Account • No expiry (Singleplayer, LAN &amp; Cracked Servers)
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!acc.is_active && (
                  <button
                    onClick={async () => {
                      try {
                        await api.setActiveAccount(acc.id);
                        await refreshAccounts();
                        pushToast({ kind: 'success', title: `Switched to ${acc.username}` });
                      } catch (err) {
                        pushToast({ kind: 'error', title: 'Switch failed', message: extractErrorMessage(err) });
                      }
                    }}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    Use
                  </button>
                )}
                <button
                  onClick={async () => {
                    try {
                      await api.logoutAccount(acc.id);
                      await refreshAccounts();
                      pushToast({ kind: 'info', title: `${acc.username} removed` });
                    } catch (err) {
                      pushToast({ kind: 'error', title: 'Remove failed', message: extractErrorMessage(err) });
                    }
                  }}
                  className="btn-danger p-2"
                  aria-label="Log out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <FloatingSubDock
        layoutId="system-hub-dock"
        items={[
          { id: 'accounts', label: 'Accounts', icon: User, to: '/accounts', active: true },
          { id: 'settings', label: 'Settings', icon: Settings, to: '/settings' },
          { id: 'about', label: 'About', icon: Info, to: '/about' },
        ]}
      />
    </div>
  );
}
