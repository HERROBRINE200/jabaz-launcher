import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Info,
  KeyRound,
  LogOut,
  RefreshCw,
  Settings,
  Shield,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { EmptyState, FloatingSubDock, GlassCard, Modal, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime, openExternalUrl } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type { DeviceCodeChallenge } from '@/types';

export function AccountsPage() {
  const accounts = useLauncherStore((s) => s.accounts);
  const refreshAccounts = useLauncherStore((s) => s.refreshAccounts);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [hasClientId, setHasClientId] = useState(false);
  const [clientIdInput, setClientIdInput] = useState('');
  const [challenge, setChallenge] = useState<DeviceCodeChallenge | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [savingId, setSavingId] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.getMsClientIdStatus().then(setHasClientId).catch(() => {});
  }, []);

  async function saveClientId(e: React.FormEvent) {
    e.preventDefault();
    setSavingId(true);
    setLastError(null);
    try {
      await api.setMsClientId(clientIdInput.trim());
      setHasClientId(await api.getMsClientIdStatus());
      setClientIdInput('');
      pushToast({
        kind: 'success',
        title: 'Azure Entra Client ID save ho gaya!',
        message: 'Ab aap Microsoft se Sign In kar sakte ho.',
      });
    } catch (err) {
      const msg = extractErrorMessage(err);
      setLastError(msg);
      pushToast({ kind: 'error', title: 'Client ID invalid hai', message: msg });
    } finally {
      setSavingId(false);
    }
  }

  async function startLogin() {
    setLastError(null);
    if (!hasClientId) {
      setLastError(
        'Pehle neeche Step 1 mein apna Microsoft Entra (Azure AD) Client ID GUID save karo — bina Client ID ke Microsoft OAuth start nahi ho sakta.'
      );
      pushToast({
        kind: 'warning',
        title: 'Client ID missing hai',
        message: 'Neeche inline setup box mein apna Client ID daalo.',
      });
      return;
    }

    setSigningIn(true);
    try {
      const ch = await api.startMicrosoftLogin();
      setChallenge(ch);
      void navigator.clipboard?.writeText(ch.user_code).catch(() => {});
      void openExternalUrl(ch.verification_uri).catch(() => {});
      pushToast({
        kind: 'info',
        title: `Code ${ch.user_code} copied!`,
        message: 'Browser mein Microsoft sign-in page khula hai — code paste karke verify karo.',
      });
      const account = await api.completeMicrosoftLogin(ch.device_code, ch.interval);
      await refreshAccounts();
      setChallenge(null);
      pushToast({
        kind: 'success',
        title: `${account.username} login ho gaya!`,
        message: 'Minecraft ownership entitlement verify ho gayi.',
      });
    } catch (err) {
      const msg = extractErrorMessage(err);
      if (!/cancel/i.test(msg)) {
        setLastError(msg);
        pushToast({ kind: 'error', title: 'Microsoft login fail hua', message: msg });
      }
      setChallenge(null);
    } finally {
      setSigningIn(false);
    }
  }

  async function cancelLogin() {
    setChallenge(null);
    setSigningIn(false);
    if (isTauriRuntime()) {
      await api.cancelMicrosoftLogin().catch(() => {});
    }
    pushToast({ kind: 'info', title: 'Microsoft login cancel ho gaya' });
  }

  const [offlineName, setOfflineName] = useState('');
  const [creatingOffline, setCreatingOffline] = useState(false);

  async function handleCreateCracked(e: React.FormEvent) {
    e.preventDefault();
    if (!offlineName.trim()) return;
    setCreatingOffline(true);
    setLastError(null);
    try {
      const acc = await api.loginCracked(offlineName.trim());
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
        title="Accounts & Login"
        subtitle="Use Cracked Login (instant username for Singleplayer, LAN & Cracked servers) or Microsoft Login (official online servers)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => document.getElementById('cracked-login-input')?.focus()}
              className="btn-secondary text-xs px-4 py-2.5"
            >
              <User className="h-4 w-4 text-[var(--accent-primary)]" />
              Cracked Login
            </button>
            <button
              onClick={() => void startLogin()}
              disabled={signingIn}
              className="btn-primary text-xs px-5 py-2.5"
            >
              <UserPlus className="h-4 w-4" />
              {signingIn ? 'Microsoft verification chal raha hai...' : 'Microsoft Login'}
            </button>
          </div>
        }
      />

      {/* Quick Cracked Login Card (Instant Play) */}
      <GlassCard elevated className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <User className="h-5 w-5 text-[var(--accent-primary)]" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-semibold text-white">
                  Cracked Login (Offline / Cracked Servers &amp; Singleplayer)
                </h2>
                <span className="rounded-full border border-amber-400/35 bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                  No Password / No Client ID
                </span>
              </div>
              <p className="text-xs text-zinc-400">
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
            disabled={creatingOffline || offlineName.trim().length < 3}
            className="btn-primary text-xs"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {creatingOffline ? 'Logging in...' : 'Login (Cracked)'}
          </button>
        </form>
      </GlassCard>

      {/* Inline Setup Wizard when Client ID is missing or user wants to update it */}
      <GlassCard className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className={`h-5 w-5 ${hasClientId ? 'text-emerald-400' : 'text-amber-300'}`} />
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                {hasClientId
                  ? 'Microsoft Entra Client ID Configured ✓'
                  : 'Microsoft Login Setup (Azure Entra Client ID for Premium Servers)'}
              </h2>
              <p className="text-xs text-zinc-400">
                Official Microsoft sign-in ke liye apna Azure Entra Client ID GUID paste karein.
              </p>
            </div>
          </div>
          <button
            onClick={() => void openExternalUrl('https://entra.microsoft.com/').catch(() => {})}
            className="btn-secondary py-1.5 text-xs"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open Entra Portal
          </button>
        </div>

        {!hasClientId && (
          <ol className="grid gap-2 md:grid-cols-3 text-xs text-zinc-300">
            <li className="rounded-xl border border-white/[0.06] bg-black/50 p-3">
              <strong className="text-[var(--accent-primary)]">1. App register karo:</strong> Entra Portal → <em>App registrations → New registration</em> → <strong>Personal Microsoft accounts only</strong>.
            </li>
            <li className="rounded-xl border border-white/[0.06] bg-black/50 p-3">
              <strong className="text-[var(--accent-primary)]">2. Public client ON karo:</strong> Authentication → Advanced settings → <strong>Allow public client flows = Yes</strong> → Save.
            </li>
            <li className="rounded-xl border border-white/[0.06] bg-black/50 p-3">
              <strong className="text-[var(--accent-primary)]">3. GUID paste karo:</strong> Overview se <strong>Application (client) ID</strong> copy karke neeche save karo.
            </li>
          </ol>
        )}

        <form onSubmit={saveClientId} className="flex flex-wrap gap-2">
          <input
            value={clientIdInput}
            onChange={(e) => setClientIdInput(e.target.value)}
            placeholder={
              hasClientId
                ? 'Paste new Client ID GUID to replace existing...'
                : '00000000-0000-0000-0000-000000000000'
            }
            className="input-glass flex-1 min-w-[260px] font-mono text-xs"
          />
          <button type="submit" disabled={savingId || !clientIdInput.trim()} className="btn-secondary text-xs">
            {savingId ? 'Saving...' : 'Save Client ID'}
          </button>
        </form>

        {lastError && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
            <strong>Error Detail:</strong> {lastError}
          </div>
        )}
      </GlassCard>

      {/* Honest policy / security note */}
      <div className="grid gap-4 md:grid-cols-2">
        <GlassCard className="flex items-start gap-3 border-white/10 p-4 text-xs text-zinc-300">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
          <span>
            JABAZ Client password kabhi store nahi karta aur tokens JavaScript ko expose nahi karta. Microsoft sign-in official <code className="font-mono text-white">entitlements/mcstore</code> check verify karta hai.
          </span>
        </GlassCard>
        <GlassCard className="flex items-start gap-3 border-white/10 p-4 text-xs text-zinc-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            <strong>Cracked Login Mode:</strong> Singleplayer, LAN worlds, aur cracked multiplayer servers ke liye instant username login. Official premium online servers ke liye Microsoft Login required hota hai.
          </span>
        </GlassCard>
      </div>

      {/* Linked accounts */}
      {accounts.length === 0 ? (
        <EmptyState
          icon={<UserPlus className="h-5 w-5" />}
          title="Koi account logged in nahi hai"
          description="Upar Cracked Login se username daalo ya Microsoft Login use karo."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {accounts.map((acc) => {
            const isMicrosoft = acc.account_type === 'microsoft' || acc.entitlement_verified;
            return (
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
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          isMicrosoft
                            ? 'border border-emerald-400/35 bg-emerald-400/15 text-emerald-300'
                            : 'border border-amber-400/35 bg-amber-400/15 text-amber-200'
                        }`}
                      >
                        {isMicrosoft ? 'Microsoft' : 'Cracked'}
                      </span>
                      {acc.entitlement_verified && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                    </div>
                    <p className="truncate font-mono text-[11px] text-zinc-500">{acc.uuid}</p>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      {!isMicrosoft
                        ? 'Cracked Account • No expiry (Offline & Cracked Servers)'
                        : acc.session_expired
                          ? 'Session expired — refresh dabao'
                          : `Valid until ${formatDate(acc.expires_at)}`}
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
                        } catch (err) {
                          pushToast({ kind: 'error', title: 'Switch failed', message: extractErrorMessage(err) });
                        }
                      }}
                      className="btn-secondary py-1.5 text-xs"
                    >
                      Use
                    </button>
                  )}
                  {isMicrosoft && (
                    <button
                      onClick={async () => {
                        try {
                          await api.refreshAccount(acc.id);
                          await refreshAccounts();
                          pushToast({ kind: 'success', title: 'Session refresh ho gaya' });
                        } catch (err) {
                          pushToast({ kind: 'error', title: 'Refresh fail hua', message: extractErrorMessage(err) });
                        }
                      }}
                      className="btn-secondary p-2"
                      aria-label="Refresh session"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      try {
                        await api.logoutAccount(acc.id);
                        await refreshAccounts();
                        pushToast({ kind: 'info', title: `${acc.username} logged out` });
                      } catch (err) {
                        pushToast({ kind: 'error', title: 'Log out failed', message: extractErrorMessage(err) });
                      }
                    }}
                    className="btn-danger p-2"
                    aria-label="Log out"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Device Code Challenge Modal with Copy + Cancel */}
      <Modal
        open={Boolean(challenge)}
        title="Complete Microsoft Sign-In"
        description="Official Microsoft website par jaakar ye code enter karo."
        onClose={() => void cancelLogin()}
        maxWidth="max-w-md"
      >
        {challenge && (
          <div className="space-y-4 text-center">
            <p className="text-xs text-zinc-300">{challenge.message}</p>
            <div className="flex items-center justify-center gap-2">
              <div className="rounded-2xl border border-cyan-400/35 bg-cyan-400/10 px-6 py-4 font-mono text-2xl font-bold tracking-[0.22em] text-cyan-200 select-all">
                {challenge.user_code}
              </div>
              <button
                onClick={() => {
                  void navigator.clipboard?.writeText(challenge.user_code);
                  pushToast({ kind: 'info', title: 'Code copy ho gaya!' });
                }}
                className="btn-secondary p-3.5"
                aria-label="Copy code"
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
            <button
              onClick={() => void openExternalUrl(challenge.verification_uri).catch(() => {})}
              className="btn-primary w-full"
            >
              <ExternalLink className="h-4 w-4" />
              Open {challenge.verification_uri}
            </button>
            <button onClick={() => void cancelLogin()} className="btn-danger w-full text-xs">
              <X className="h-3.5 w-3.5" /> Cancel Login
            </button>
            <p className="text-[11px] text-zinc-500">
              Confirmation milte hi Xbox Live → XSTS → Ownership → Profile automatically complete hoga.
            </p>
          </div>
        )}
      </Modal>

      <FloatingSubDock
        layoutId="system-sub-dock"
        items={[
          { id: 'settings', label: 'Settings', icon: Settings, to: '/settings' },
          { id: 'accounts', label: 'Accounts', icon: User, to: '/accounts', active: true },
          { id: 'about', label: 'About', icon: Info, to: '/about' },
        ]}
      />
    </div>
  );
}
