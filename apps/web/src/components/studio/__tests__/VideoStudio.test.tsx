// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import VideoStudio from '../VideoStudio';

beforeEach(() => { vi.stubGlobal('React', React); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('keeps the source and review intact when changing layout and delegates to current Studio actions', () => {
  const change = vi.fn();
  render(<VideoStudio toolbar={<button>Check preflight</button>} activityMode="tools" onActivityChange={change}
    videoPane={<video data-testid="player" />} chatPane={<div>Conversation</div>}
    outputPane={<input type="checkbox" aria-label="Reviewed" />} />);
  const player = screen.getByTestId('player');
  fireEvent.click(screen.getByRole('checkbox'));
  for (const label of ['Focus', 'Split']) {
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(screen.getByTestId('studio-ide-shell').dataset.focus).toBe(String(label === 'Focus'));
    expect(screen.getByTestId('player')).toBe(player);
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
  }
  expect(change).not.toHaveBeenCalled();
  for (const label of ['Transcript', 'Agent', 'Code', 'Preview', 'Tasks']) {
    fireEvent.click(screen.getByRole('button', { name: label }));
  }
  expect(change.mock.calls.flat()).toEqual(['files', 'agents', 'code', 'canvas', 'tools']);
});
