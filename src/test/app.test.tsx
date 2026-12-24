import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { App } from '@/App';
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

  it('renders JABAZ Launcher shell, all 17 navigation routes, and honest empty states', async () => {
    render(<App />);
    const nav = within(screen.getByRole('navigation', { name: 'Primary Navigation' }));
    for (const label of [
      'Home',
      'Play',
      'Installations',
      'Versions',
      'Mods',
      'Modpacks',
      'Resource Packs',
      'Shaders',
      'Performance Lab',
      'PvP Client',
      'Cosmetics',
      'Servers',
      'Media Center',
      'Downloads',
      'Accounts',
      'Settings',
      'About',
    ]) {
      expect(nav.getByRole('link', { name: label })).toBeInTheDocument();
    }
    await waitFor(
      () => {
        expect(screen.getByRole('button', { name: /PLAY/i })).toBeInTheDocument();
        expect(screen.getAllByText(/JABAZ Launcher/i).length).toBeGreaterThan(0);
      },
      { timeout: 5000 }
    );
  });
});
