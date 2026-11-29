// @vitest-environment jsdom
/**
 * Site shell collapse + Cut 4: activity rail alone drives output sections;
 * no deliverable tab dual-nav; no persona grid; fixture auJzb1D-fag only.
 */
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StudioIdeShell from '@/components/studio/StudioIdeShell';
import StudioIdeOutput, { type OutputSection } from '@/components/studio/StudioIdeOutput';
import {
  studioOutputSectionForActivity,
  type StudioActivityMode,
} from '@/lib/studio-ia-modes';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function RailOnlyHarness() {
  const [activityMode, setActivityMode] = useState<StudioActivityMode>('video');
  const [outputSection, setOutputSection] = useState<OutputSection>('tasks');

  return (
    <StudioIdeShell
      activityMode={activityMode}
      onActivityChange={(mode) => {
        setActivityMode(mode);
        const section = studioOutputSectionForActivity(mode);
        if (section) setOutputSection(section);
      }}
      toolbar={<span>auJzb1D-fag</span>}
      videoPane={<div data-testid="fixture-player">auJzb1D-fag</div>}
      chatPane={<p data-testid="agents-chat">Agents stream</p>}
      outputPane={
        <StudioIdeOutput video={undefined} activeSection={outputSection} />
      }
    />
  );
}

describe('Studio IA — activity rail only (shell collapse)', () => {
  it('wires Tools / Files / Canvas / Code to output sections without a tablist', () => {
    vi.stubGlobal('React', React);
    render(<RailOnlyHarness />);

    expect(screen.queryByTestId('studio-ide-output-tablist')).toBeNull();

    const cases: Array<{ mode: StudioActivityMode; section: OutputSection }> = [
      { mode: 'tools', section: 'tasks' },
      { mode: 'files', section: 'transcript' },
      { mode: 'canvas', section: 'preview' },
      { mode: 'code', section: 'code' },
    ];

    for (const { mode, section } of cases) {
      fireEvent.click(screen.getByTestId(`studio-activity-${mode}`));
      expect(screen.getByTestId('studio-ide-shell').dataset.activity).toBe(mode);
      expect(screen.getByTestId('studio-ide-output-pane').hasAttribute('hidden')).toBe(false);
      expect(screen.getByTestId('studio-ide-chat-pane').hasAttribute('hidden')).toBe(true);
      expect(screen.getByTestId('studio-ide-output-section-label').textContent).toMatch(/./);
      expect(screen.getByTestId(`studio-ide-output-${section}`)).toBeTruthy();
    }
  });

  it('keeps Agents on chat and never renders a persona / hire grid', () => {
    vi.stubGlobal('React', React);
    render(<RailOnlyHarness />);

    fireEvent.click(screen.getByTestId('studio-activity-tools'));
    fireEvent.click(screen.getByTestId('studio-activity-agents'));

    expect(screen.getByTestId('studio-ide-shell').dataset.activity).toBe('agents');
    expect(screen.getByTestId('studio-ide-chat-pane').hasAttribute('hidden')).toBe(false);
    expect(screen.getByTestId('studio-ide-output-pane').hasAttribute('hidden')).toBe(true);
    expect(screen.getByTestId('agents-chat')).toBeTruthy();
    expect(screen.queryByText(/HIRE/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /hire/i })).toBeNull();
    expect(screen.queryByText(/persona/i)).toBeNull();
  });

  it('keeps the stage fixture player mounted while switching IA modes', () => {
    vi.stubGlobal('React', React);
    render(<RailOnlyHarness />);

    for (const mode of ['agents', 'tools', 'files', 'canvas', 'code', 'video'] as const) {
      fireEvent.click(screen.getByTestId(`studio-activity-${mode}`));
      expect(screen.getByTestId('fixture-player').textContent).toBe('auJzb1D-fag');
    }
  });

  it('mobile Deliverables reaches Preview / Code / Transcript via rail modes (no dual tabs)', () => {
    vi.stubGlobal('React', React);
    render(<RailOnlyHarness />);

    fireEvent.click(screen.getByRole('tab', { name: 'Deliverables' }));
    expect(screen.getByTestId('studio-ide-shell').dataset.mobilePane).toBe('output');
    expect(screen.getByTestId('studio-mobile-activity')).toBeTruthy();
    expect(screen.queryByTestId('studio-ide-output-tablist')).toBeNull();

    const cases: Array<{
      mode: 'tools' | 'files' | 'canvas' | 'code';
      section: OutputSection;
    }> = [
      { mode: 'tools', section: 'tasks' },
      { mode: 'canvas', section: 'preview' },
      { mode: 'code', section: 'code' },
      { mode: 'files', section: 'transcript' },
    ];

    for (const { mode, section } of cases) {
      fireEvent.click(screen.getByTestId(`studio-mobile-activity-${mode}`));
      expect(screen.getByTestId('studio-ide-shell').dataset.activity).toBe(mode);
      expect(screen.getByTestId('studio-ide-shell').dataset.mobilePane).toBe('output');
      expect(screen.getByTestId(`studio-ide-output-${section}`)).toBeTruthy();
      expect(screen.getByTestId('studio-mobile-activity-' + mode).getAttribute('aria-pressed')).toBe(
        'true',
      );
    }

    // Re-tapping Deliverables preserves the current output-bound mode (not forced Tools).
    fireEvent.click(screen.getByTestId('studio-mobile-activity-code'));
    fireEvent.click(screen.getByRole('tab', { name: 'Deliverables' }));
    expect(screen.getByTestId('studio-ide-shell').dataset.activity).toBe('code');
    expect(screen.getByTestId('studio-ide-output-code')).toBeTruthy();
  });
});
