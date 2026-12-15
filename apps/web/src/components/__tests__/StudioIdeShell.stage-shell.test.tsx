// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StudioIdeShell from '@/components/studio/StudioIdeShell';

beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const props = { toolbar: <button>Analyze</button>, videoPane: <div data-testid="fixture-player">auJzb1D-fag</div>, chatPane: <p>Grounded chat</p>, outputPane: <p>Deliverables</p> };

describe('Source-first creation workspace', () => {
  it('exposes one coherent set of consumer-facing creation views', () => {
    render(<StudioIdeShell {...props} launchPane={<p>Launch steps</p>} />);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Agent', 'Transcript', 'Tasks', 'Code', 'Preview', 'Launch']);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main').contains(screen.getByTestId('fixture-player'))).toBe(true);
    expect(screen.queryByText(/HIRE/i)).toBeNull();
  });
  it('collapses the workspace without unmounting source evidence or drafts', () => {
    render(<StudioIdeShell {...props} />);
    fireEvent.click(screen.getByTestId('studio-context-collapse'));
    expect(screen.getByTestId('studio-ide-shell').dataset.contextCollapsed).toBe('true');
    expect(screen.getByTestId('fixture-player').isConnected).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Show build workspace' }));
    expect(screen.getByTestId('studio-ide-shell').dataset.contextCollapsed).toBeUndefined();
  });
  it('switches each evidence view while preserving the source player', () => {
    render(<StudioIdeShell {...props} />);
    for (const mode of ['files', 'tools', 'canvas', 'code'] as const) {
      fireEvent.click(screen.getByTestId(`studio-activity-${mode}`));
      expect(screen.getByTestId('studio-ide-shell').dataset.activity).toBe(mode);
      expect(screen.getByTestId('studio-ide-output-pane').hidden).toBe(false);
      expect(screen.getByTestId('studio-ide-chat-pane').hidden).toBe(true);
      expect(screen.getByTestId('fixture-player').isConnected).toBe(true);
    }
  });
});
