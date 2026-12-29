import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useLauncherStore } from '@/store/useLauncherStore';
import { cn } from '@/lib/format';

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="mb-4 flex flex-wrap items-center justify-between gap-3"
    >
      <div>
        <h1 className="font-display text-xl font-bold tracking-tight text-white md:text-2xl">
          {title}
        </h1>
        {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </motion.div>
  );
}

export function GlassCard({
  children,
  className,
  interactive = false,
  elevated = false,
  shine = false,
  rimGlow = false,
  spotlight = false,
  delay,
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
  elevated?: boolean;
  shine?: boolean;
  rimGlow?: boolean;
  spotlight?: boolean;
  delay?: number;
  onClick?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const enableSpot = spotlight || interactive;

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!enableSpot || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    setSpot({ x: e.clientX - rect.left, y: e.clientY - rect.top, active: true });
  }

  const classes = cn(
    elevated ? 'glass-panel-elevated' : 'glass-panel',
    'rounded-2xl p-4 overflow-hidden',
    interactive && 'glass-card-3d glass-shine cursor-pointer',
    shine && !interactive && 'glass-shine',
    rimGlow && 'glass-rim-glow',
    className
  );

  const spotlightOverlay =
    enableSpot && spot.active ? (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-200"
        style={{
          background: `radial-gradient(240px circle at ${spot.x}px ${spot.y}px, rgba(255, 255, 255, 0.08), transparent 70%)`,
        }}
      />
    ) : null;

  if (typeof delay === 'number') {
    return (
      <motion.div
        ref={ref}
        initial={{ opacity: 0, y: 10, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, delay, ease: [0.22, 1, 0.36, 1] }}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => enableSpot && setSpot((s) => ({ ...s, active: false }))}
        onClick={onClick}
        className={classes}
      >
        {spotlightOverlay}
        <div className="relative z-10">{children}</div>
      </motion.div>
    );
  }

  return (
    <div
      ref={ref}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => enableSpot && setSpot((s) => ({ ...s, active: false }))}
      onClick={onClick}
      className={classes}
    >
      {spotlightOverlay}
      <div className="relative z-10">{children}</div>
    </div>
  );
}

export function GlassTabs<T extends string>({
  tabs,
  value,
  onChange,
  layoutId = 'glass-tabs-pill',
  className,
}: {
  tabs: { id: T; label: string; badge?: string | number }[];
  value: T;
  onChange: (id: T) => void;
  layoutId?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.11] bg-black/40 p-1 backdrop-blur-xl',
        className
      )}
    >
      {tabs.map((t) => {
        const active = value === t.id;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            className={cn(
              'relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
              active ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="absolute inset-0 rounded-lg border border-white/15 bg-white/[0.12] shadow-sm"
              />
            )}
            <span className="relative z-10">{t.label}</span>
            {t.badge !== undefined && (
              <span className="relative z-10 rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold">
                {t.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Floating bottom frosted glass capsule dock (inspired by FastClient screenshots).
 * Supports both route links (to) and local tab switching (onClick).
 */
export interface DockItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  to?: string;
  active?: boolean;
  onClick?: () => void;
}

export function FloatingSubDock({
  items,
  layoutId = 'floating-sub-dock',
}: {
  items: DockItem[];
  layoutId?: string;
}) {
  return (
    <div className="pointer-events-none sticky bottom-3 z-30 mt-6 flex justify-center">
      <nav
        aria-label="Section Navigation"
        className="glass-dock pointer-events-auto inline-flex flex-wrap items-center gap-1 rounded-2xl p-1.5"
      >
        {items.map((item) => {
          const Icon = item.icon;
          const content = (
            <>
              {item.active && (
                <motion.span
                  layoutId={layoutId}
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-xl border border-white/15 bg-white/[0.14] shadow-sm"
                />
              )}
              <Icon
                className={cn(
                  'relative z-10 h-3.5 w-3.5 transition-colors',
                  item.active ? 'text-[var(--accent-primary)]' : 'text-zinc-400'
                )}
              />
              <span className="relative z-10">{item.label}</span>
            </>
          );

          const cls = cn(
            'relative flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors',
            item.active ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
          );

          if (item.to) {
            return (
              <Link key={item.id} to={item.to} className={cls}>
                {content}
              </Link>
            );
          }

          return (
            <button key={item.id} type="button" onClick={item.onClick} className={cls}>
              {content}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export function StatusPulse({
  active = true,
  color = 'accent',
  size = 'sm',
}: {
  active?: boolean;
  color?: 'accent' | 'cyan' | 'emerald' | 'amber' | 'rose';
  size?: 'sm' | 'md';
}) {
  const palette = {
    accent: 'bg-[var(--accent-primary)]',
    cyan: 'bg-cyan-400',
    emerald: 'bg-emerald-400',
    amber: 'bg-amber-400',
    rose: 'bg-rose-400',
  }[color];
  const dim = size === 'sm' ? 'h-2 w-2' : 'h-2.5 w-2.5';

  return (
    <span className={cn('relative inline-flex shrink-0', dim)}>
      {active && (
        <span
          className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-75', palette)}
        />
      )}
      <span className={cn('relative inline-flex rounded-full', dim, palette)} />
    </span>
  );
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="absolute inset-0 bg-black/70 backdrop-blur-md"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className={cn(
              'glass-panel-elevated glass-rim-glow relative z-10 w-full rounded-2xl p-6 max-h-[88vh] overflow-y-auto',
              maxWidth
            )}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-white">{title}</h2>
                {description && <p className="mt-1 text-xs text-zinc-400">{description}</p>}
              </div>
              <button
                onClick={onClose}
                className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <GlassCard delay={0.04} spotlight className="flex flex-col items-center justify-center py-10 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.06] text-[var(--accent-primary)]">
        {icon}
      </div>
      <h3 className="font-display text-base font-semibold text-white">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-zinc-400 leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </GlassCard>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-xl border border-white/[0.08] bg-white/[0.06] backdrop-blur-md',
        className
      )}
    />
  );
}

export function ToastStack() {
  const toasts = useLauncherStore((s) => s.toasts);
  const dismiss = useLauncherStore((s) => s.dismissToast);

  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-84 max-w-[90vw] flex-col gap-2.5">
      <AnimatePresence>
        {toasts.map((t) => {
          const Icon =
            t.kind === 'success'
              ? CheckCircle2
              : t.kind === 'error'
                ? XCircle
                : t.kind === 'warning'
                  ? AlertTriangle
                  : Info;
          const color =
            t.kind === 'success'
              ? 'text-emerald-400'
              : t.kind === 'error'
                ? 'text-rose-400'
                : t.kind === 'warning'
                  ? 'text-amber-300'
                  : 'text-[var(--accent-primary)]';
          const barColor =
            t.kind === 'success'
              ? 'bg-emerald-400/80'
              : t.kind === 'error'
                ? 'bg-rose-400/80'
                : t.kind === 'warning'
                  ? 'bg-amber-300/80'
                  : 'bg-[var(--accent-primary)]';
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, x: 24, scale: 0.95 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="glass-panel-elevated pointer-events-auto relative overflow-hidden flex items-start gap-3 rounded-xl p-3.5"
            >
              <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', color)} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white">{t.title}</p>
                {t.message && <p className="mt-0.5 text-xs text-zinc-400 leading-relaxed">{t.message}</p>}
              </div>
              <button
                onClick={() => dismiss(t.id)}
                className="rounded p-0.5 text-zinc-500 transition hover:bg-white/10 hover:text-white"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <motion.span
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: 5, ease: 'linear' }}
                style={{ transformOrigin: 'left' }}
                className={cn('absolute bottom-0 left-0 right-0 h-[2px]', barColor)}
              />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

export function GlassSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  size = 'md',
  fullWidth = false,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}) {
  const trackCls = size === 'sm' ? 'h-5 w-9' : 'h-6 w-11';
  const thumbCls = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const shiftPx = size === 'sm' ? 16 : 20;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ?? 'Toggle option'}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={cn(
        'group items-center gap-2.5 text-left transition',
        fullWidth ? 'flex w-full' : 'inline-flex',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        className
      )}
    >
      <span
        className={cn(
          'relative inline-flex shrink-0 items-center rounded-full border p-0.5 transition-colors duration-200',
          trackCls,
          checked
            ? 'border-[var(--accent-primary)]/60 bg-[var(--accent-primary)]/30 shadow-[0_0_16px_var(--accent-glow)]'
            : 'border-white/15 bg-black/50 group-hover:border-white/25'
        )}
      >
        <motion.span
          animate={{ x: checked ? shiftPx : 0 }}
          transition={{ type: 'spring', stiffness: 520, damping: 32 }}
          className={cn(
            'block rounded-full shadow-sm transition-colors',
            thumbCls,
            checked
              ? 'bg-[var(--accent-primary)] shadow-[0_0_10px_var(--accent-glow)]'
              : 'bg-zinc-400 group-hover:bg-zinc-200'
          )}
        />
      </span>
      {(label || description) && (
        <span className="min-w-0">
          {label && <span className="block text-xs font-medium text-zinc-200">{label}</span>}
          {description && <span className="block text-[11px] text-zinc-500">{description}</span>}
        </span>
      )}
    </button>
  );
}

