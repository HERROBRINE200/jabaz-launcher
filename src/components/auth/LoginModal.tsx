import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Gamepad2, Sparkles, User } from 'lucide-react';
import { Modal } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';

export function LoginModal() {
  const navigate = useNavigate();
  const open = useLauncherStore((s) => s.loginModalOpen);
  const setLoginModalOpen = useLauncherStore((s) => s.setLoginModalOpen);
  const accounts = useLauncherStore((s) => s.accounts);
  const refreshAccounts = useLauncherStore((s) => s.refreshAccounts);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [crackedName, setCrackedName] = useState('');
  const [loggingInCracked, setLoggingInCracked] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
  }, [open]);

  const trimmedName = crackedName.trim();
  const previewName =
    trimmedName.length >= 3 && /^[a-zA-Z0-9_]+$/.test(trimmedName) ? trimmedName : 'Steve';

  async function handleCrackedLogin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!/^[a-zA-Z0-9_]{3,16}$/.test(trimmedName)) {
      setErrorMsg('Username 3 se 16 characters ka hona chahiye (sirf A-Z, 0-9, aur _).');
      return;
    }
    if (!isTauriRuntime()) {
      pushToast({
        kind: 'info',
        title: `Cracked Login Ready (${trimmedName})`,
        message: 'Desktop .exe mein account save hokar turant Minecraft launch hoga.',
      });
      setLoginModalOpen(false);
      return;
    }

    setLoggingInCracked(true);
    try {
      const acc = await api.loginCracked(trimmedName);
      await refreshAccounts();
      setCrackedName('');
      setLoginModalOpen(false);
      pushToast({
        kind: 'success',
        title: `Logged in as ${acc.username} (Cracked)`,
        message: 'Singleplayer, LAN & Cracked servers ke liye ready hai!',
      });
    } catch (err) {
      const msg = extractErrorMessage(err);
      setErrorMsg(msg);
      pushToast({ kind: 'error', title: 'Cracked login failed', message: msg });
    } finally {
      setLoggingInCracked(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Cracked Login — JABAZ Client"
      description="Sirf apna Minecraft username daalo aur bina kisi password ya Client ID ke turant khelo."
      onClose={() => {
        if (!loggingInCracked) setLoginModalOpen(false);
      }}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        <form onSubmit={handleCrackedLogin} className="space-y-4">
          <div className="flex items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5">
            <img
              src={`https://mc-heads.net/avatar/${encodeURIComponent(previewName)}/56`}
              alt={previewName}
              className="h-14 w-14 shrink-0 rounded-xl border border-white/15 bg-black object-cover"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Gamepad2 className="h-4 w-4 text-[var(--accent-primary)]" />
                <p className="text-xs font-semibold text-white">Cracked Mode (Offline / Cracked Servers)</p>
                <span className="rounded-full border border-amber-400/35 bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                  Cracked Only
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                Singleplayer, LAN, aur Cracked multiplayer servers ke liye instant username login.
              </p>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Minecraft Username
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--accent-primary)]" />
              <input
                autoFocus
                required
                minLength={3}
                maxLength={16}
                value={crackedName}
                onChange={(e) => setCrackedName(e.target.value)}
                placeholder="Enter username (e.g. JabazPro, Steve)"
                className="input-glass pl-9"
              />
            </div>
            <p className="mt-1 text-[11px] text-zinc-500">
              3–16 characters • Letters, numbers, aur underscore (_) allowed.
            </p>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={loggingInCracked || trimmedName.length < 3}
            className="btn-primary w-full py-2.5 text-xs"
          >
            <Sparkles className="h-4 w-4" />
            {loggingInCracked ? 'Logging in...' : 'Cracked Login'}
          </button>
        </form>

        {/* Quick-switch existing accounts if any */}
        {accounts.length > 0 && (
          <div className="space-y-2 border-t border-white/[0.08] pt-3">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Saved Cracked Accounts (Quick Switch)</span>
              <button
                type="button"
                onClick={() => {
                  setLoginModalOpen(false);
                  navigate('/accounts');
                }}
                className="text-[var(--accent-primary)] hover:underline"
              >
                Manage Accounts →
              </button>
            </div>
            <div className="grid max-h-32 grid-cols-2 gap-2 overflow-y-auto pr-1">
              {accounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={async () => {
                    if (!isTauriRuntime()) return;
                    await api.setActiveAccount(acc.id);
                    await refreshAccounts();
                    setLoginModalOpen(false);
                    pushToast({ kind: 'success', title: `Switched to ${acc.username}` });
                  }}
                  className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition ${
                    acc.is_active
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-white'
                      : 'border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                  }`}
                >
                  <img
                    src={`https://mc-heads.net/avatar/${encodeURIComponent(acc.username)}/24`}
                    alt=""
                    className="h-6 w-6 rounded-md bg-black"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{acc.username}</p>
                    <p className="text-[10px] uppercase text-zinc-400">Cracked</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-white/[0.08] pt-3 text-[11px] text-zinc-400">
          <button
            type="button"
            onClick={() => {
              setLoginModalOpen(false);
              navigate('/accounts');
            }}
            className="hover:text-white"
          >
            Open Full Accounts Manager →
          </button>
          <button
            type="button"
            onClick={() => setLoginModalOpen(false)}
            className="text-zinc-400 hover:text-white"
          >
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
