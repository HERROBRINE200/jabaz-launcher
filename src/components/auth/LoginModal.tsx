import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Gamepad2,
  KeyRound,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { Modal } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime, openExternalUrl } from '@/lib/api';
import type { DeviceCodeChallenge } from '@/types';

export function LoginModal() {
  const navigate = useNavigate();
  const open = useLauncherStore((s) => s.loginModalOpen);
  const initialTab = useLauncherStore((s) => s.loginModalTab);
  const setLoginModalOpen = useLauncherStore((s) => s.setLoginModalOpen);
  const accounts = useLauncherStore((s) => s.accounts);
  const refreshAccounts = useLauncherStore((s) => s.refreshAccounts);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [tab, setTab] = useState<'cracked' | 'microsoft'>(initialTab);
  const [crackedName, setCrackedName] = useState('');
  const [loggingInCracked, setLoggingInCracked] = useState(false);

  const [hasClientId, setHasClientId] = useState(false);
  const [clientIdInput, setClientIdInput] = useState('');
  const [showClientIdBox, setShowClientIdBox] = useState(false);
  const [savingClientId, setSavingClientId] = useState(false);
  const [challenge, setChallenge] = useState<DeviceCodeChallenge | null>(null);
  const [signingInMs, setSigningInMs] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setErrorMsg(null);
    if (isTauriRuntime()) {
      api.getMsClientIdStatus().then(setHasClientId).catch(() => {});
    }
  }, [open, initialTab]);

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

  async function handleSaveClientId(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!isTauriRuntime()) {
      pushToast({ kind: 'warning', title: 'Desktop .exe required to save Microsoft Client ID' });
      return;
    }
    setSavingClientId(true);
    try {
      await api.setMsClientId(clientIdInput.trim());
      const ok = await api.getMsClientIdStatus();
      setHasClientId(ok);
      setClientIdInput('');
      setShowClientIdBox(false);
      pushToast({ kind: 'success', title: 'Microsoft Client ID saved!' });
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    } finally {
      setSavingClientId(false);
    }
  }

  async function handleStartMicrosoftLogin() {
    setErrorMsg(null);
    if (!isTauriRuntime()) {
      pushToast({
        kind: 'info',
        title: 'Desktop .exe required',
        message: 'Microsoft OAuth Device Code sign-in desktop app mein run hota hai.',
      });
      return;
    }
    if (!hasClientId) {
      setShowClientIdBox(true);
      setErrorMsg(
        'Pehle apna Microsoft Entra (Azure AD) Client ID GUID daalo — ya turant play ke liye Cracked Login tab use karo.'
      );
      return;
    }

    setSigningInMs(true);
    try {
      const ch = await api.startMicrosoftLogin();
      setChallenge(ch);
      void navigator.clipboard?.writeText(ch.user_code).catch(() => {});
      void openExternalUrl(ch.verification_uri).catch(() => {});
      pushToast({
        kind: 'info',
        title: `Code ${ch.user_code} copied!`,
        message: 'Browser mein Microsoft page khula hai — code paste karke sign in complete karo.',
      });
      const account = await api.completeMicrosoftLogin(ch.device_code, ch.interval);
      await refreshAccounts();
      setChallenge(null);
      setLoginModalOpen(false);
      pushToast({
        kind: 'success',
        title: `Welcome, ${account.username}! (Microsoft)`,
        message: 'Official Minecraft account verified & logged in.',
      });
    } catch (err) {
      const msg = extractErrorMessage(err);
      if (!/cancel/i.test(msg)) {
        setErrorMsg(msg);
      }
      setChallenge(null);
    } finally {
      setSigningInMs(false);
    }
  }

  async function handleCancelMs() {
    setChallenge(null);
    setSigningInMs(false);
    if (isTauriRuntime()) {
      await api.cancelMicrosoftLogin().catch(() => {});
    }
  }

  return (
    <Modal
      open={open}
      title="Login to JABAZ Client"
      description="Apna account choose karo: Cracked Login (instant username) ya Microsoft Login (official online)."
      onClose={() => {
        if (!signingInMs && !loggingInCracked) setLoginModalOpen(false);
      }}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-2 rounded-2xl border border-white/[0.08] bg-black/45 p-1.5">
          <button
            type="button"
            onClick={() => {
              setTab('cracked');
              setErrorMsg(null);
            }}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition ${
              tab === 'cracked'
                ? 'bg-[var(--accent-primary)] text-white shadow-lg'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-white'
            }`}
          >
            <Gamepad2 className="h-4 w-4" />
            Cracked Login
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('microsoft');
              setErrorMsg(null);
            }}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition ${
              tab === 'microsoft'
                ? 'bg-emerald-600 text-white shadow-lg'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-white'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            Microsoft Login
          </button>
        </div>

        {tab === 'cracked' ? (
          <form onSubmit={handleCrackedLogin} className="space-y-4">
            <div className="flex items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5">
              <img
                src={`https://mc-heads.net/avatar/${encodeURIComponent(previewName)}/56`}
                alt={previewName}
                className="h-14 w-14 shrink-0 rounded-xl border border-white/15 bg-black object-cover"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-xs font-semibold text-white">Cracked Account (Offline Mode)</p>
                  <span className="rounded-full border border-amber-400/35 bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                    Cracked
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Sirf apna Minecraft username daalo. Singleplayer, LAN, aur Cracked multiplayer servers par turant chalega.
                </p>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Minecraft Username (Cracked)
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
              {loggingInCracked ? 'Logging in...' : 'Login (Cracked)'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            {challenge ? (
              <div className="space-y-3 text-center">
                <p className="text-xs text-zinc-300">{challenge.message}</p>
                <div className="flex items-center justify-center gap-2">
                  <div className="rounded-2xl border border-cyan-400/35 bg-cyan-400/10 px-6 py-3 font-mono text-2xl font-bold tracking-[0.22em] text-cyan-200 select-all">
                    {challenge.user_code}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(challenge.user_code);
                      pushToast({ kind: 'info', title: 'Code copied!' });
                    }}
                    className="btn-secondary p-3"
                    aria-label="Copy code"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void openExternalUrl(challenge.verification_uri).catch(() => {})}
                  className="btn-primary w-full text-xs"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open {challenge.verification_uri}
                </button>
                <button type="button" onClick={() => void handleCancelMs()} className="btn-danger w-full text-xs">
                  <X className="h-3.5 w-3.5" /> Cancel Login
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-start gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                  <CheckCircle2
                    className={`mt-0.5 h-5 w-5 shrink-0 ${hasClientId ? 'text-emerald-400' : 'text-amber-300'}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white">
                      Official Microsoft Account (Premium / Online Servers)
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      {hasClientId
                        ? 'Azure Client ID ready hai. Niche Sign in with Microsoft par click karo.'
                        : 'Hypixel / official servers ke liye Microsoft OAuth (Azure Client ID required).'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowClientIdBox((v) => !v)}
                    className="btn-secondary py-1 px-2.5 text-[11px]"
                  >
                    <KeyRound className="h-3 w-3" /> {hasClientId ? 'Edit ID' : 'Set ID'}
                  </button>
                </div>

                {showClientIdBox && (
                  <form onSubmit={handleSaveClientId} className="space-y-2 rounded-xl border border-white/10 bg-black/40 p-3">
                    <p className="text-[11px] text-zinc-300">
                      Azure Entra Portal → App Registration (Personal accounts, Public client flow ON) → Client ID GUID:
                    </p>
                    <div className="flex gap-2">
                      <input
                        value={clientIdInput}
                        onChange={(e) => setClientIdInput(e.target.value)}
                        placeholder="00000000-0000-0000-0000-000000000000"
                        className="input-glass flex-1 font-mono text-xs"
                      />
                      <button type="submit" disabled={savingClientId || !clientIdInput.trim()} className="btn-secondary text-xs">
                        {savingClientId ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  </form>
                )}

                {errorMsg && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleStartMicrosoftLogin()}
                  disabled={signingInMs}
                  className="btn-primary w-full py-2.5 text-xs"
                >
                  <UserPlus className="h-4 w-4" />
                  {signingInMs ? 'Waiting for Microsoft browser login...' : 'Sign in with Microsoft'}
                </button>
              </>
            )}
          </div>
        )}

        {/* Quick-switch existing accounts if any */}
        {accounts.length > 0 && (
          <div className="space-y-2 border-t border-white/[0.08] pt-3">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Saved Accounts (Quick Switch)</span>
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
              {accounts.map((acc) => {
                const isMs = acc.account_type === 'microsoft' || acc.entitlement_verified;
                return (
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
                      <p className="text-[10px] uppercase text-zinc-400">{isMs ? 'Microsoft' : 'Cracked'}</p>
                    </div>
                  </button>
                );
              })}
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
