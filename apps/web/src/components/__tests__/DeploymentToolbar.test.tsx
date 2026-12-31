// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeploymentToolbar } from '@/components/DeploymentToolbar';

const { query } = vi.hoisted(() => ({ query: { value: '' as string | null } }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => (query.value === null ? null : new URLSearchParams(query.value)),
}));

vi.mock('@vercel/toolbar/next', () => ({
  VercelToolbar: () => <div data-testid="vercel-toolbar" />,
}));

beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DeploymentToolbar', () => {
  it.each(['', 'vercel-toolbar=0', 'vercel-toolbar=false', 'vercel-toolbar=', 'other=1'])(
    'does not inject the toolbar without explicit opt-in (%s)',
    (value) => {
      query.value = value;
      render(<DeploymentToolbar />);
      expect(screen.queryByTestId('vercel-toolbar')).toBeNull();
    },
  );

  it('renders nothing when search params are unavailable outside the App Router', () => {
    query.value = null;
    render(<DeploymentToolbar />);
    expect(screen.queryByTestId('vercel-toolbar')).toBeNull();
  });

  it('injects only after explicit opt-in and stops rendering on navigation away', () => {
    query.value = 'vercel-toolbar=1';
    const { rerender } = render(<DeploymentToolbar />);
    expect(screen.queryByTestId('vercel-toolbar')).not.toBeNull();
    query.value = '';
    rerender(<DeploymentToolbar />);
    expect(screen.queryByTestId('vercel-toolbar')).toBeNull();
  });
});
