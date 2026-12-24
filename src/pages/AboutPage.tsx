import { useState } from 'react';
import { Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import jabazLogo from '@/assets/jabaz-logo.png';
import { GlassCard, PageHeader } from '@/components/ui/GlassPrimitives';
import { api, extractErrorMessage } from '@/lib/api';
import { useLauncherStore } from '@/store/useLauncherStore';
import type { UpdateCheckResult } from '@/types';

export function AboutPage() {
  const pushToast = useLauncherStore((s) => s.pushToast);
  const [update, setUpdate] = useState<UpdateCheckResult | null>(null);
  const [checking, setChecking] = useState(false);

  async function checkUpdates() {
    setChecking(true);
    try {
      const res = await api.checkForUpdates();
      setUpdate(res);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Update check failed', message: extractErrorMessage(err) });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader title="About JABAZ Launcher" subtitle="Your Minecraft. Your Rules. Your Ecosystem." />

      <GlassCard elevated className="flex flex-wrap items-center justify-between gap-6 p-7">
        <div className="flex items-center gap-4">
          <img src={jabazLogo} alt="JABAZ Launcher" className="h-16 w-16 rounded-2xl shadow-xl" />
          <div>
            <h2 className="font-display text-2xl font-bold text-white">JABAZ Launcher</h2>
            <p className="text-sm text-cyan-300">Version 1.0.0</p>
            <p className="mt-1 text-xs text-slate-400">
              Built with Tauri 2, Rust, SQLite, React, TypeScript, Tailwind CSS & Framer Motion.
            </p>
          </div>
        </div>
        <button onClick={() => void checkUpdates()} disabled={checking} className="btn-primary text-xs">
          <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
          Check for Updates
        </button>
      </GlassCard>

      {update && (
        <GlassCard className="space-y-1.5 text-xs">
          <p className="font-semibold text-slate-100">
            Update Status ({update.channel} channel): {update.status.replace(/_/g, ' ')}
          </p>
          <p className="text-slate-300">{update.message}</p>
          {update.changelog && (
            <pre className="mt-2 rounded-xl bg-obsidian-950/70 p-3 font-mono text-[11px] text-slate-300 whitespace-pre-wrap">
              {update.changelog}
            </pre>
          )}
        </GlassCard>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <GlassCard className="space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-100">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Security Architecture
          </div>
          <ul className="space-y-1 text-slate-400">
            <li>• Strict frontend/backend IPC separation via Tauri 2 capabilities.</li>
            <li>• OS credential storage with AES-256-GCM encrypted fallback.</li>
            <li>• Zero plaintext tokens or passwords stored or sent to JS.</li>
            <li>• SHA-1 / SHA-256 / SHA-512 verification on downloaded files.</li>
            <li>• Zip-slip & path traversal guards on all archive extractions.</li>
            <li>• Ed25519 signature verification before update staging.</li>
          </ul>
        </GlassCard>

        <GlassCard className="space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-100">
            <Lock className="h-4 w-4 text-cyan-300" />
            Compliance & Notice
          </div>
          <p className="text-slate-400 leading-relaxed">
            JABAZ Launcher is an independent Minecraft launcher and is not affiliated with, endorsed by, or sponsored by Mojang AB, Microsoft Corporation, Modrinth, or CurseForge. Official game files are retrieved strictly from legitimate distribution endpoints and require verified game ownership.
          </p>
        </GlassCard>
      </div>
    </div>
  );
}
