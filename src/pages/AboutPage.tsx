import { useEffect, useState } from 'react';
import { Info, KeyRound, Lock, RefreshCw, Settings, ShieldCheck, User } from 'lucide-react';
import jabazLogo from '@/assets/jabaz-logo.png';
import { FloatingSubDock, GlassCard, Modal, PageHeader } from '@/components/ui/GlassPrimitives';
import { api, extractErrorMessage, isTauriRuntime } from '@/lib/api';
import { useLauncherStore } from '@/store/useLauncherStore';
import type { UpdateCheckResult } from '@/types';

export function AboutPage() {
  const pushToast = useLauncherStore((s) => s.pushToast);
  const [update, setUpdate] = useState<UpdateCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [hasPubKey, setHasPubKey] = useState(false);
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [keyInput, setKeyInput] = useState('');

  useEffect(() => {
    if (!isTauriRuntime()) return;
    api.getUpdatePublicKeyStatus().then(setHasPubKey).catch(() => {});
  }, []);

  async function checkUpdates() {
    setChecking(true);
    try {
      const res = await api.checkForUpdates();
      setUpdate(res);
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Update check fail hua',
        message: extractErrorMessage(err),
      });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader title="About JABAZ Client" subtitle="Your Minecraft. Your Rules. Your Ecosystem." />

      <GlassCard elevated rimGlow shine className="flex flex-wrap items-center justify-between gap-6 p-7">
        <div className="flex items-center gap-4">
          <img src={jabazLogo} alt="JABAZ Client" className="h-16 w-16 rounded-2xl shadow-xl" />
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-2xl font-bold text-white">JABAZ Client</h2>
              <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                V1 Release
              </span>
            </div>
            <p className="text-sm font-medium text-[var(--accent-primary)]">Version 1.2.6 • Cracked Edition (Windows x64)</p>
            <p className="mt-1 text-xs text-zinc-400">
              Built with Tauri 2, Rust, SQLite, React, TypeScript, Tailwind CSS & Framer Motion.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setKeyModalOpen(true)} className="btn-secondary text-xs">
            <KeyRound className="h-4 w-4" />
            {hasPubKey ? 'Ed25519 Key Configured' : 'Set Release Public Key'}
          </button>
          <button onClick={() => void checkUpdates()} disabled={checking} className="btn-primary text-xs">
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
            Check for Updates
          </button>
        </div>
      </GlassCard>

      {update && (
        <GlassCard className="space-y-1.5 text-xs">
          <p className="font-semibold text-zinc-100">
            Update Status ({update.channel} channel): {update.status.replace(/_/g, ' ')}
            {update.signature_verified && (
              <span className="ml-2 rounded bg-emerald-400/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                Ed25519 Verified
              </span>
            )}
          </p>
          <p className="text-zinc-300">{update.message}</p>
          {update.changelog && (
            <pre className="mt-2 rounded-xl bg-black/70 p-3 font-mono text-[11px] text-zinc-300 whitespace-pre-wrap">
              {update.changelog}
            </pre>
          )}
        </GlassCard>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <GlassCard className="space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-zinc-100">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Security Architecture
          </div>
          <ul className="space-y-1 text-zinc-400">
            <li>• Strict frontend/backend IPC separation via Tauri 2 capabilities.</li>
            <li>• OS credential storage with AES-256-GCM encrypted fallback.</li>
            <li>• Instant Cracked-Only login with zero passwords or Client ID setup.</li>
            <li>• HTTPS-only downloads + SHA-1 / SHA-256 / SHA-512 &amp; size verification.</li>
            <li>• Zip-slip, symlink &amp; zip-bomb guards on all archive extractions.</li>
            <li>• Canonical Ed25519 signed update manifest + downgrade rejection.</li>
          </ul>
        </GlassCard>

        <GlassCard className="space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-zinc-100">
            <Lock className="h-4 w-4 text-[var(--accent-primary)]" />
            Compliance &amp; Notice
          </div>
          <p className="text-zinc-400 leading-relaxed">
            JABAZ Client is an independent Cracked-Only Minecraft client &amp; launcher and is not affiliated with, endorsed by, or sponsored by Mojang AB, Microsoft Corporation, Modrinth, or CurseForge. Official assets and modpacks are retrieved from legitimate distribution endpoints with automatic integrity checks.
          </p>
        </GlassCard>
      </div>

      <Modal
        open={keyModalOpen}
        title="Configure Update Signing Public Key"
        description="64-character hex Ed25519 public key. Unsigned ya tampered updates hamesha reject honge."
        onClose={() => setKeyModalOpen(false)}
        maxWidth="max-w-md"
      >
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.setUpdatePublicKey(keyInput);
              setHasPubKey(await api.getUpdatePublicKeyStatus());
              setKeyInput('');
              setKeyModalOpen(false);
              pushToast({ kind: 'success', title: 'Release public key save ho gayi' });
            } catch (err) {
              pushToast({
                kind: 'error',
                title: 'Invalid public key',
                message: extractErrorMessage(err),
              });
            }
          }}
        >
          <input
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="64 hex chars Ed25519 public key"
            className="input-glass font-mono text-xs"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setKeyModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Save Key
            </button>
          </div>
        </form>
      </Modal>

      <FloatingSubDock
        layoutId="system-sub-dock"
        items={[
          { id: 'settings', label: 'Settings', icon: Settings, to: '/settings' },
          { id: 'accounts', label: 'Accounts', icon: User, to: '/accounts' },
          { id: 'about', label: 'About', icon: Info, to: '/about', active: true },
        ]}
      />
    </div>
  );
}
