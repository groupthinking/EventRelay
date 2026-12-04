// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import StudioIdeShell from '@/components/studio/StudioIdeShell';

afterEach(cleanup);

const panes = {
  toolbar: <input aria-label="YouTube URL" />,
  videoPane: <p>Source video</p>,
  chatPane: <p>Video conversation</p>,
  outputPane: <p>Task proposals</p>,
};

describe('Progressive Studio shell', () => {
  it('starts with one input, not an empty dashboard or proposed badge', () => {
    render(<StudioIdeShell {...panes} hasSource={false} emptyPane={<h1>Start with a video</h1>} />);
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Start with a video' })).toBeTruthy();
    expect(screen.queryByTestId('studio-ide-video-pane')).toBeNull();
    expect(screen.queryByTestId('studio-ide-output-pane')).toBeNull();
    expect(screen.queryByTestId('studio-stage-plane')).toBeNull();
    expect(screen.queryByRole('button', { name: /Ask about/ })).toBeNull();
  });

  it('shows source evidence without empty results while awaiting data', () => {
    render(<StudioIdeShell {...panes} hasSource hasResults={false} />);
    expect(screen.getByTestId('studio-ide-video-pane')).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByText(/Advanced:/)).toBeNull();
  });

  it('reveals only Tasks and Transcript as primary result tabs', () => {
    render(<StudioIdeShell {...panes} hasPack />);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Tasks', 'Transcript']);
    expect(screen.queryByTestId('studio-activity-rail')).toBeNull();
    const advanced = screen.getByText('Advanced: code, checks and hosted preview').closest('details');
    expect(advanced?.open).toBe(false);
    expect(advanced?.querySelector('[data-testid="studio-activity-code"]')).toBeTruthy();
  });
});
