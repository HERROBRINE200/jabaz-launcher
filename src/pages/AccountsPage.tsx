import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, KeyRound, LogOut, RefreshCw, Shield, UserPlus } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { EmptyState, GlassCard, Modal, PageHeader } from '@/components/ui/GlassPrimitives';
import { useLauncherStore } from '@/store/useLauncherStore';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type { DeviceCodeChallenge } from '@/types';

export function AccountsPage() {
  const accounts = useLauncherStore((s) => s.accounts);
  const refreshAccounts = useLauncherStore((s) => s.refreshAccounts);
  const pushToast = useLauncherStore((s) => s.pushToast);

  const [hasClientId, setHasClientId] = useState(false);
  const [clientIdInput, setClientIdInput] = useState('');
  const [configOpen, setConfigOpen] = useState(false);
  const [challenge, setChallenge] = useState<DeviceCodeChallenge | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.getMsClientIdStatus().then(setHasClientId).catch(() => {});
  }, []);

  async function startLogin() {
    setSigningIn(true);
    try {
      const ch = await api.startMicrosoftLogin();
      setChallenge(ch);
      const account = await api.completeMicrosoftLogin(ch.device_code, ch.interval);
      await refreshAccounts();
      setChallenge(null);
      pushToast({
        kind: 'success',
        title: `Signed in as ${account.username}`,
        message: 'Minecraft ownership entitlement verified.',
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Sign-in could not complete',
        message: extractErrorMessage(err),
      });
      setChallenge(null);
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Accounts"
        subtitle="Official Microsoft OAuth -> Xbox Live -> XSTS -> Minecraft Services authentication with encrypted OS credential storage."
        actions={
          <>
            <button onClick={() => setConfigOpen(true)} className="btn-secondary text-xs">
              <KeyRound className="h-3.5 w-3.5" />
              {hasClientId ? 'Update Entra Client ID' : 'Configure Client ID'}
            </button>
            <button
              onClick={() => void startLogin()}
              disabled={signingIn}
              className="btn-primary text-xs"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {signingIn ? 'Waiting for Microsoft...' : 'Sign in with Microsoft'}
            </button>
          </>
        }
      />

      <GlassCard className="flex items-start gap-3 border-cyan-400/20 p-4 text-xs text-slate-300">
        <Shield className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
        <div>
          JABAZ Launcher never asks for your password, never exposes OAuth or Minecraft tokens to JavaScript, and always verifies official Minecraft: Java Edition ownership via <code className="font-mono text-cyan-200">entitlements/mcstore</code>. Credentials are encrypted using your OS credential store (Windows Credential Manager / macOS Keychain / Secret Service).
        </div>
      </GlassCard>

      {!hasClientId && (
        <GlassCard className="border-amber-400/30 bg-amber-400/[0.06] text-xs text-amber-100 space-y-2">
          <p className="font-semibold">Microsoft Entra / Azure AD Client ID required</p>
          <p className="text-amber-100/80">
            Because JABAZ Launcher is an independent build without embedded third-party secrets, configure your own Azure App Registration Client ID (with <em>Allow public client flows</em> enabled and <em>Personal Microsoft accounts</em> supported) or set <code className="font-mono">JABAZ_MS_CLIENT_ID</code>.
          </p>
        </GlassCard>
      )}

      {accounts.length === 0 ? (
        <EmptyState
          icon={<UserPlus className="h-5 w-5" />}
          title="No Microsoft accounts linked"
          description="Sign in with a Microsoft account that owns Minecraft: Java Edition to launch the game."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {accounts.map((acc) => (
            <GlassCard key={acc.id} elevated={acc.is_active} className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-gradient-to-br from-cyan-400/20 to-violet-500/20 font-display text-lg font-bold text-cyan-200">
                  {acc.username.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate font-display text-base font-semibold text-slate-50">
                      {acc.username}
                    </h3>
                    {acc.entitlement_verified && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                  </div>
                  <p className="truncate font-mono text-[11px] text-slate-500">{acc.uuid}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {acc.session_expired ? 'Session expired — refresh required' : `Valid until ${formatDate(acc.expires_at)}`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!acc.is_active && (
                  <button
                    onClick={async () => {
                      await api.setActiveAccount(acc.id);
                      await refreshAccounts();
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
                      pushToast({ kind: 'success', title: 'Session refreshed' });
                    } catch (err) {
                      pushToast({ kind: 'error', title: 'Refresh failed', message: extractErrorMessage(err) });
                    }
                  }}
                  className="btn-secondary p-2"
                  aria-label="Refresh session"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={async () => {
                    await api.logoutAccount(acc.id);
                    await refreshAccounts();
                    pushToast({ kind: 'info', title: `Signed out ${acc.username}` });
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

      {/* Device Code Challenge Modal */}
      <Modal
        open={Boolean(challenge)}
        title="Sign in with Microsoft"
        description="Complete verification directly on Microsoft's official website."
        onClose={() => setChallenge(null)}
        maxWidth="max-w-md"
      >
        {challenge && (
          <div className="space-y-4 text-center">
            <p className="text-xs text-slate-300">{challenge.message}</p>
            <div className="rounded-2xl border border-cyan-400/35 bg-cyan-400/10 py-4 font-mono text-2xl font-bold tracking-[0.2em] text-cyan-200 select-all">
              {challenge.user_code}
            </div>
            <button
              onClick={() => void openUrl(challenge.verification_uri).catch(() => {})}
              className="btn-primary w-full"
            >
              <ExternalLink className="h-4 w-4" />
              Open {challenge.verification_uri}
            </button>
            <p className="text-[11px] text-slate-500">
              Waiting automatically for Microsoft confirmation...
            </p>
          </div>
        )}
      </Modal>

      {/* Entra Client ID Modal */}
      <Modal
        open={configOpen}
        title="Configure Microsoft OAuth Client ID"
        description="Stored encrypted in OS secure storage. Only the public application GUID is stored here."
        onClose={() => setConfigOpen(false)}
        maxWidth="max-w-md"
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.setMsClientId(clientIdInput);
              setHasClientId(await api.getMsClientIdStatus());
              setConfigOpen(false);
              setClientIdInput('');
              pushToast({ kind: 'success', title: 'Microsoft OAuth Client ID saved' });
            } catch (err) {
              pushToast({ kind: 'error', title: 'Invalid Client ID', message: extractErrorMessage(err) });
            }
          }}
        >
          <input
            value={clientIdInput}
            onChange={(e) => setClientIdInput(e.target.value)}
            placeholder="00000000-0000-0000-0000-000000000000"
            className="input-glass font-mono text-xs"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfigOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Save Client ID
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
