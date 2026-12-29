import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '@/App';
import { ALL_NAV_ITEMS } from '@/components/layout/Sidebar';
import { formatBytes, formatCompactNumber, formatDuration } from '@/lib/format';

describe('JABAZ Launcher UI & Formatters', () => {
  it('formats bytes, durations, and compact download counts accurately', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(3720)).toBe('1h 2m');
    expect(formatCompactNumber(1_250_000)).toBe('1.3M');
    expect(formatCompactNumber(4200)).toBe('4.2K');
  });

  it('renders JABAZ Client icon rail, Login modal (Cracked & Microsoft), and zero system info', async () => {
    render(<App />);
    const nav = within(screen.getByRole('navigation', { name: 'Primary Navigation' }));
    for (const label of ['PLAY', 'PROFILES', 'EXPLORE', 'PVP HUD', 'LOOKS', 'SERVERS', 'ACCOUNTS', 'SETTINGS']) {
      expect(nav.getByRole('link', { name: label })).toBeInTheDocument();
    }
    expect(ALL_NAV_ITEMS).toHaveLength(17);

    await waitFor(
      () => {
        expect(screen.getByRole('button', { name: /^PLAY$/i })).toBeInTheDocument();
        expect(screen.queryByText(/CPU Load/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/Free Disk/i)).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Login \(Cracked \/ MS\)$/i })).toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    fireEvent.click(screen.getByRole('button', { name: /^Login \(Cracked \/ MS\)$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Login to JABAZ Launcher/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Cracked Login/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Microsoft Login/i })).toBeInTheDocument();
    });
  });
});
