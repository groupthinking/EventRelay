// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VideoAppShell from '../VideoAppShell';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
vi.mock('@/components/Nav', () => ({ ThemeBar: () => null }));
vi.mock('@/components/StudioAuthNavLink', () => ({ StudioAuthNavLink: () => <a href="/auth/signin">Sign in</a> }));

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Video navigation accessibility', () => {
  it('announces a closed mobile drawer, opens a dialog, and restores focus on Escape', () => {
    render(<VideoAppShell><main>Workspace</main></VideoAppShell>);
    const toggle = screen.getByRole('button', { name: 'Toggle navigation' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    const drawer = screen.getByRole('dialog', { name: 'Workspace navigation' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.body.style.overflow).toBe('hidden');
    expect(drawer.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(drawer, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
    expect(document.body.style.overflow).toBe('');
  });
});
