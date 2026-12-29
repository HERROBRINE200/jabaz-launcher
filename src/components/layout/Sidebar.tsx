import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Activity,
  Box,
  Compass,
  Download,
  Gamepad2,
  Gauge,
  Home,
  Image as ImageIcon,
  Info,
  Layers,
  LayoutGrid,
  Palette,
  Play,
  Puzzle,
  Server,
  Settings,
  Shield,
  Shirt,
  Sun,
  User,
} from 'lucide-react';
import jabazLogo from '@/assets/jabaz-logo.png';
import { useLauncherStore } from '@/store/useLauncherStore';
import { cn } from '@/lib/format';

export interface RailHub {
  id: string;
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPaths: string[];
}

export const RAIL_HUBS: RailHub[] = [
  {
    id: 'play',
    to: '/home',
    label: 'PLAY',
    icon: Gamepad2,
    matchPaths: ['/', '/home', '/play', '/performance', '/downloads'],
  },
  {
    id: 'profiles',
    to: '/installations',
    label: 'PROFILES',
    icon: LayoutGrid,
    matchPaths: ['/installations', '/versions'],
  },
  {
    id: 'explore',
    to: '/mods',
    label: 'EXPLORE',
    icon: Compass,
    matchPaths: ['/mods', '/modpacks', '/resource-packs', '/shaders'],
  },
  {
    id: 'pvp',
    to: '/pvp-client',
    label: 'PVP HUD',
    icon: Shield,
    matchPaths: ['/pvp-client'],
  },
  {
    id: 'looks',
    to: '/cosmetics',
    label: 'LOOKS',
    icon: Shirt,
    matchPaths: ['/cosmetics'],
  },
  {
    id: 'servers',
    to: '/servers',
    label: 'SERVERS',
    icon: Server,
    matchPaths: ['/servers', '/media'],
  },
];

export const BOTTOM_HUBS: RailHub[] = [
  {
    id: 'accounts',
    to: '/accounts',
    label: 'ACCOUNTS',
    icon: User,
    matchPaths: ['/accounts'],
  },
  {
    id: 'settings',
    to: '/settings',
    label: 'SETTINGS',
    icon: Settings,
    matchPaths: ['/settings', '/about'],
  },
];

/** Complete catalog of all 17 routes for Quick Jump (Ctrl+K) & tests */
export const ALL_NAV_ITEMS: {
  to: string;
  label: string;
  group: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { to: '/home', label: 'Home', group: 'Play', icon: Home },
  { to: '/play', label: 'Play Cockpit', group: 'Play', icon: Play },
  { to: '/performance', label: 'Performance Lab', group: 'Play', icon: Gauge },
  { to: '/downloads', label: 'Downloads', group: 'Play', icon: Download },
  { to: '/installations', label: 'Installations & Java', group: 'Profiles', icon: Layers },
  { to: '/versions', label: 'Version Manager', group: 'Profiles', icon: Box },
  { to: '/mods', label: 'Mods', group: 'Explore', icon: Puzzle },
  { to: '/modpacks', label: 'Modpacks', group: 'Explore', icon: Activity },
  { to: '/resource-packs', label: 'Resource Packs', group: 'Explore', icon: Palette },
  { to: '/shaders', label: 'Shaders', group: 'Explore', icon: Sun },
  { to: '/pvp-client', label: 'PvP Client HUD', group: 'Client', icon: Shield },
  { to: '/cosmetics', label: '3D Looks & Skins', group: 'Client', icon: Shirt },
  { to: '/servers', label: 'Servers', group: 'Social', icon: Server },
  { to: '/media', label: 'Media Center', group: 'Social', icon: ImageIcon },
  { to: '/accounts', label: 'Accounts', group: 'System', icon: User },
  { to: '/settings', label: 'Settings', group: 'System', icon: Settings },
  { to: '/about', label: 'About', group: 'System', icon: Info },
];

export function Sidebar() {
  const location = useLocation();
  const activeDownloads = useLauncherStore(
    (s) => s.downloads.filter((d) => d.status === 'downloading' || d.status === 'queued').length
  );

  const renderItem = (hub: RailHub) => {
    const Icon = hub.icon;
    const active = hub.matchPaths.includes(location.pathname);
    return (
      <NavLink
        key={hub.id}
        to={hub.to}
        className={cn(
          'group relative flex flex-col items-center justify-center gap-1 rounded-xl py-2.5 px-1 text-[9.5px] font-semibold tracking-wider transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40',
          active ? 'text-white' : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'
        )}
      >
        {active && (
          <motion.span
            layoutId="rail-active-pill"
            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            className="absolute inset-0 rounded-xl border border-white/15 bg-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
          />
        )}
        <Icon
          className={cn(
            'relative z-10 h-5 w-5 transition-transform duration-150 group-hover:scale-110',
            active ? 'text-[var(--accent-primary)] drop-shadow-[0_0_8px_var(--accent-glow)]' : ''
          )}
        />
        <span className="relative z-10">{hub.label}</span>
        {hub.id === 'play' && activeDownloads > 0 && (
          <span className="absolute right-1.5 top-1.5 z-20 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--accent-primary)] px-1 text-[9px] font-bold text-white">
            {activeDownloads}
          </span>
        )}
      </NavLink>
    );
  };

  return (
    <aside className="glass-panel-elevated relative z-20 flex w-[76px] shrink-0 flex-col items-center justify-between border-y-0 border-l-0 py-3 select-none">
      {/* Brand Emblem */}
      <NavLink to="/home" className="group relative mb-3 flex items-center justify-center">
        <div
          className="absolute -inset-1.5 rounded-2xl opacity-50 blur-md transition group-hover:opacity-85"
          style={{ backgroundColor: 'var(--accent-primary)' }}
        />
        <img
          src={jabazLogo}
          alt="JABAZ Launcher"
          className="relative h-10 w-10 rounded-xl border border-white/20 shadow-lg transition-transform duration-200 group-hover:scale-105"
        />
      </NavLink>

      {/* Primary + Bottom Slim Icon Rail */}
      <nav
        className="flex w-full flex-1 flex-col justify-between gap-1 px-1.5 overflow-y-auto"
        aria-label="Primary Navigation"
      >
        <div className="flex flex-col gap-1">
          {RAIL_HUBS.map(renderItem)}
        </div>
        <div className="flex flex-col gap-1 border-t border-white/[0.08] pt-2.5">
          {BOTTOM_HUBS.map(renderItem)}
          <p className="mt-1 text-center font-mono text-[9px] text-zinc-600">v1.2.0</p>
        </div>
      </nav>
    </aside>
  );
}
