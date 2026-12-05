// @vitest-environment jsdom
/**
 * Cut 1 exit checks: Hybrid D activity + stage + context; collapse; no persona grid.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StudioIdeShell from '@/components/studio/StudioIdeShell';

const ACTIVITY_MODES = ['video', 'agents', 'tools', 'files', 'canvas', 'code'] as const;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Cut 1 stage shell layout contract', () => {
  it('exposes Video · Agents · Tools · Files · Canvas · Code activity modes only', () => {
    vi.stubGlobal('React', React);
    render(
      <StudioIdeShell
        toolbar={null}
        videoPane={<div data-testid="fixture-player">player</div>}
        chatPane={<p>chat</p>}
        outputPane={<p>output</p>}
      />,
    );

    const railButtons = screen
      .getByTestId('studio-activity-rail')
      .querySelectorAll('button[data-testid^="studio-activity-"]');
    expect([...railButtons].map((button) => button.getAttribute('data-testid'))).toEqual(
      ACTIVITY_MODES.map((mode) => `studio-activity-${mode}`),
    );
    expect(screen.queryByText(/HIRE/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /hire/i })).toBeNull();
    expect(screen.getByTestId('studio-activity-get-pro').getAttribute('href')).toBe('/pricing');
  });

  it('keeps the stage mounted while context collapses and restores', () => {
    vi.stubGlobal('React', React);
    render(
      <StudioIdeShell
        toolbar={<button type="button">Analyze</button>}
        videoPane={<div data-testid="fixture-player">auJzb1D-fag</div>}
        chatPane={<p>Agents stream</p>}
        outputPane={<p>Pack tools</p>}
      />,
    );

    expect(screen.getByTestId('fixture-player').textContent).toBe('auJzb1D-fag');
    fireEvent.click(screen.getByTestId('studio-context-collapse'));
    expect(screen.getByTestId('studio-ide-video-pane')).toBeTruthy();
    expect(screen.getByTestId('fixture-player')).toBeTruthy();
    fireEvent.click(screen.getByTestId('studio-context-rail-collapsed'));
    expect(screen.getByTestId('studio-ide-chat-pane').hasAttribute('hidden')).toBe(false);
  });

  it('maps Files / Canvas / Code activity onto the output context pane', () => {
    vi.stubGlobal('React', React);
    render(
      <StudioIdeShell
        toolbar={null}
        videoPane={<p>stage</p>}
        chatPane={<p>agents</p>}
        outputPane={<p>deliverables</p>}
      />,
    );

    for (const mode of ['files', 'canvas', 'code'] as const) {
      fireEvent.click(screen.getByTestId(`studio-activity-${mode}`));
      expect(screen.getByTestId('studio-ide-shell').dataset.activity).toBe(mode);
      expect(screen.getByTestId('studio-ide-shell').dataset.mobilePane).toBe('output');
      expect(screen.getByTestId('studio-ide-shell').dataset.contextMode).toBe('output');
      expect(screen.getByTestId('studio-ide-output-pane').hasAttribute('hidden')).toBe(false);
      expect(screen.getByTestId('studio-ide-chat-pane').hasAttribute('hidden')).toBe(true);
    }
  });
});
