// @vitest-environment jsdom
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import StudioIdeShell from '@/components/studio/StudioIdeShell';
import StudioIdeOutput, { type OutputSection } from '@/components/studio/StudioIdeOutput';
import { studioOutputSectionForActivity, type StudioActivityMode } from '@/lib/studio-ia-modes';

afterEach(cleanup);

function Workspace() {
  const [activityMode, setActivityMode] = useState<StudioActivityMode>('tools');
  const [outputSection, setOutputSection] = useState<OutputSection>('tasks');
  return (
    <StudioIdeShell
      hasPack
      activityMode={activityMode}
      activeSection={outputSection}
      onActivityChange={(mode) => {
        setActivityMode(mode);
        const section = studioOutputSectionForActivity(mode);
        if (section) setOutputSection(section);
      }}
      toolbar={null}
      videoPane={<div data-testid="fixture-player">auJzb1D-fag</div>}
      chatPane={null}
      outputPane={<StudioIdeOutput video={undefined} activeSection={outputSection} />}
    />
  );
}

describe('Studio task-first navigation', () => {
  it('opens tasks by default, keeps transcript one click away and preserves advanced output', () => {
    render(<Workspace />);
    const player = screen.getByTestId('fixture-player');
    expect(screen.getByTestId('studio-ide-output-tasks')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Transcript' }));
    expect(screen.getByTestId('studio-ide-output-transcript')).toBeTruthy();
    fireEvent.click(screen.getByText('Advanced: code, checks and hosted preview'));
    fireEvent.click(screen.getByTestId('studio-activity-code'));
    expect(screen.getByTestId('studio-ide-output-code')).toBeTruthy();
    fireEvent.click(screen.getByTestId('studio-activity-canvas'));
    expect(screen.getByTestId('studio-ide-output-preview')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Tasks' }));
    expect(screen.getByTestId('studio-ide-output-tasks')).toBeTruthy();
    expect(screen.getByTestId('fixture-player')).toBe(player);
  });
});
