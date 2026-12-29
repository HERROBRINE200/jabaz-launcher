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

  return (
    <div className="space-y-5">
      <PageHeader
        title="Accounts & Authentication"
        subtitle="Official Microsoft OAuth → Xbox Live → XSTS → Minecraft Services sign-in with encrypted OS credential storage."
        actions={
          <button
            onClick={() => void startLogin()}
            disabled={signingIn}
            className="btn-primary text-xs px-5 py-2.5"
          >
            <UserPlus className="h-4 w-4" />
            {signingIn ? 'Microsoft verification chal raha hai...' : 'Sign in with Microsoft'}
          </button>
        }
      />

      {/* Inline Setup Wizard when Client ID is missing or user wants to update it */}
      <GlassCard elevated={!hasClientId} className={!hasClientId ? 'border-amber-400/35 space-y-4' : 'space-y-3'}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className={`h-5 w-5 ${hasClientId ? 'text-emerald-400' : 'text-amber-300'}`} />
            <div>
              <h2 className="font-display text-sm font-semibold text-zinc-100">
                {hasClientId
                  ? 'Microsoft Entra Client ID Configured ✓'
                  : 'Step 1: Microsoft Entra (Azure AD) Client ID Set Karo'}
              </h2>
              <p className="text-xs text-zinc-400">
                Login fail hone ka sabse common reason missing ya galat configured Client ID hai.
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
              <strong className="text-cyan-300">1. App register karo:</strong> Entra Portal → <em>App registrations → New registration</em> → <strong>Personal Microsoft accounts only</strong>.
            </li>
            <li className="rounded-xl border border-white/[0.06] bg-black/50 p-3">
              <strong className="text-cyan-300">2. Public client ON karo:</strong> Authentication → Advanced settings → <strong>Allow public client flows = Yes</strong> → Save.
            </li>
            <li className="rounded-xl border border-white/[0.06] bg-black/50 p-3">
              <strong className="text-cyan-300">3. GUID paste karo:</strong> Overview se <strong>Application (client) ID</strong> copy karke neeche save karo.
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
          <button type="submit" disabled={savingId || !clientIdInput.trim()} className="btn-primary text-xs">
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
        <GlassCard className="flex items-start gap-3 border-cyan-400/20 p-4 text-xs text-zinc-300">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
          <span>
            JABAZ Launcher password kabhi store nahi karta aur tokens JavaScript ko expose nahi karta. Har login official <code className="font-mono text-cyan-200">entitlements/mcstore</code> ownership check verify karta hai.
          </span>
        </GlassCard>
        <GlassCard className="flex items-start gap-3 border-white/10 p-4 text-xs text-zinc-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
          <span>
            <strong>Important:</strong> Cracked / offline IGN login bypass ownership check todta hai, isliye vo supported nahi hai. Lekin aap <strong>Play</strong> aur <strong>Cosmetics</strong> mein bina login kiye apna custom <strong>3D Skin & Cape preview</strong> customize kar sakte ho.
          </span>
        </GlassCard>
      </div>

      {/* Linked accounts */}
      {accounts.length === 0 ? (
        <EmptyState
          icon={<UserPlus className="h-5 w-5" />}
          title="Koi Microsoft account linked nahi hai"
          description="Official Microsoft account se sign in karke Minecraft: Java Edition launch karo."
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
                  <div className="flex items-center gap-2">
                    <h3 className="truncate font-display text-base font-semibold text-white">
                      {acc.username}
                    </h3>
                    {acc.entitlement_verified && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                  </div>
                  <p className="truncate font-mono text-[11px] text-white0">{acc.uuid}</p>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    {acc.session_expired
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
                <button
                  onClick={async () => {
                    try {
                      await api.logoutAccount(acc.id);
                      await refreshAccounts();
                      pushToast({ kind: 'info', title: `${acc.username} sign out ho gaya` });
                    } catch (err) {
                      pushToast({ kind: 'error', title: 'Sign out failed', message: extractErrorMessage(err) });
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
