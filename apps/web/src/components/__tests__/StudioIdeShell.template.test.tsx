// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StudioIdeShell from '@/components/studio/StudioIdeShell';

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value: function (this: HTMLDialogElement) { this.open = false; } },
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  vi.restoreAllMocks();
});

function renderWorkspace() {
  return render(<StudioIdeShell
    hasPack
    toolbar={<input aria-label="YouTube URL" />}
    videoPane={<div data-testid="fixture-player">Source</div>}
    chatPane={<input aria-label="Chat draft" />}
    outputPane={<p>Results</p>}
  />);
}

describe('Studio result navigation and drawer', () => {
  it('supports arrow keys, Home and End with selection and focus in sync', () => {
    renderWorkspace();
    const tasks = screen.getByRole('tab', { name: 'Tasks' });
    const transcript = screen.getByRole('tab', { name: 'Transcript' });
    fireEvent.keyDown(tasks, { key: 'ArrowRight' });
    expect(transcript.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(transcript);
    fireEvent.keyDown(transcript, { key: 'Home' });
    expect(document.activeElement).toBe(tasks);
    fireEvent.keyDown(tasks, { key: 'End' });
    expect(document.activeElement).toBe(transcript);
  });

  it('preserves the source, selected result and draft across drawer close/reopen', () => {
    renderWorkspace();
    const player = screen.getByTestId('fixture-player');
    fireEvent.click(screen.getByRole('tab', { name: 'Transcript' }));
    const trigger = screen.getByRole('button', { name: 'Ask about this video' });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Ask about this video' });
    fireEvent.change(screen.getByLabelText('Chat draft'), { target: { value: 'Explain this step' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close chat' }));
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByRole('tab', { name: 'Transcript' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('fixture-player')).toBe(player);
    fireEvent.click(trigger);
    expect((screen.getByLabelText('Chat draft') as HTMLInputElement).value).toBe('Explain this step');
    fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }));
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('uses explicit mobile source/results controls without unmounting the player', () => {
    renderWorkspace();
    const player = screen.getByTestId('fixture-player');
    fireEvent.click(screen.getByRole('button', { name: 'Video' }));
    expect(screen.getByTestId('studio-ide-video-pane').dataset.mobileHidden).toBe('false');
    expect(screen.getByTestId('studio-ide-output-pane').dataset.mobileHidden).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Results' }));
    expect(screen.getByTestId('fixture-player')).toBe(player);
    expect(screen.getByTestId('studio-ide-output-pane').dataset.mobileHidden).toBe('false');
  });

  it('returns focus to the quotation that opened chat, not a different control', () => {
    function QuotationWorkspace() {
      const [activity, setActivity] = React.useState<'files' | 'agents'>('files');
      return <StudioIdeShell hasPack activityMode={activity} activeSection="transcript"
        onActivityChange={(mode) => setActivity(mode === 'agents' ? 'agents' : 'files')}
        toolbar={null} videoPane={null} chatPane={<input aria-label="Chat draft" />}
        outputPane={<button onClick={() => setActivity('agents')}>Quote transcript</button>} />;
    }
    render(<QuotationWorkspace />);
    const quote = screen.getByRole('button', { name: 'Quote transcript' });
    quote.focus();
    fireEvent.click(quote);
    fireEvent.click(screen.getByRole('button', { name: 'Close chat' }));
    expect(document.activeElement).toBe(quote);
    expect(screen.getByRole('tab', { name: 'Transcript' }).getAttribute('aria-selected')).toBe('true');
  });
});
