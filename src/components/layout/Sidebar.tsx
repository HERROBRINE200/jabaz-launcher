import React from 'react';
import { NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Activity,
  Box,
  ChevronLeft,
  ChevronRight,
  Download,
  Gauge,
  Home,
  Image as ImageIcon,
  Info,
  Layers,
  Palette,
  Play,
  Puzzle,
  Server,
  Settings,
  Shield,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import jabazLogo from '@/assets/jabaz-logo.png';
import { useLauncherStore } from '@/store/useLauncherStore';
import { cn } from '@/lib/format';

interface NavGroup {
  label: string;
  items: { to: string; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Core',
    items: [
      { to: '/home', label: 'Home', icon: Home },
      { to: '/play', label: 'Play', icon: Play },
      { to: '/installations', label: 'Installations', icon: Layers },
      { to: '/versions', label: 'Versions', icon: Box },
    ],
  },
  {
    label: 'Ecosystem',
    items: [
      { to: '/mods', label: 'Mods', icon: Puzzle },
      { to: '/modpacks', label: 'Modpacks', icon: Activity },
      { to: '/resource-packs', label: 'Resource Packs', icon: Palette },
      { to: '/shaders', label: 'Shaders', icon: Sun },
    ],
  },
  {
    label: 'Client & Tools',
    items: [
      { to: '/performance', label: 'Performance Lab', icon: Gauge },
      { to: '/pvp-client', label: 'PvP Client', icon: Shield },
      { to: '/cosmetics', label: 'Cosmetics', icon: Sparkles },
      { to: '/servers', label: 'Servers', icon: Server },
      { to: '/media', label: 'Media Center', icon: ImageIcon },
      { to: '/downloads', label: 'Downloads', icon: Download },
    ],
  },
  {
    label: 'System',
    items: [
      { to: '/accounts', label: 'Accounts', icon: User },
      { to: '/settings', label: 'Settings', icon: Settings },
      { to: '/about', label: 'About', icon: Info },
    ],
  },
];

export function Sidebar() {
  const collapsed = useLauncherStore((s) => s.sidebarCollapsed);
  const setCollapsed = useLauncherStore((s) => s.setSidebarCollapsed);
  const activeDownloads = useLauncherStore(
    (s) => s.downloads.filter((d) => d.status === 'downloading' || d.status === 'queued').length
  );

  return (
    <aside
      className={cn(
        'glass-panel relative z-20 m-3 mr-0 flex flex-col rounded-2xl transition-[width] duration-250 ease-out select-none',
        collapsed ? 'w-[72px]' : 'w-[238px]'
      )}
    >
      {/* Brand header */}
      <div className="flex items-center gap-3 border-b border-white/[0.06] px-3.5 py-3.5">
        <img
          src={jabazLogo}
          alt="JABAZ Launcher"
          className="h-9 w-9 shrink-0 rounded-xl shadow-md"
        />
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-bold tracking-wide text-slate-50">
              JABAZ <span className="font-medium text-cyan-300">Launcher</span>
            </p>
            <p className="truncate text-[10px] tracking-wider uppercase text-slate-400">
              Minecraft Ecosystem
            </p>
          </div>
        )}
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-4" aria-label="Primary Navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  title={collapsed ? label : undefined}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60',
                      isActive ? 'text-slate-50' : 'text-slate-400 hover:text-slate-200',
                      collapsed && 'justify-center px-2'
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 rounded-xl border border-cyan-400/25 bg-gradient-to-r from-cyan-400/15 via-blue-500/10 to-violet-500/10"
                        />
                      )}
                      <Icon
                        className={cn(
                          'relative z-10 h-4 w-4 shrink-0 transition-colors',
                          isActive ? 'text-cyan-300' : 'text-slate-400 group-hover:text-slate-200'
                        )}
                      />
                      {!collapsed && (
                        <span className="relative z-10 flex-1 truncate">{label}</span>
                      )}
                      {to === '/downloads' && activeDownloads > 0 && !collapsed && (
                        <span className="relative z-10 rounded-full bg-cyan-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                          {activeDownloads}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      {/* Collapse button */}
      <div className="border-t border-white/[0.06] p-2">
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-2 text-xs font-medium text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
}
