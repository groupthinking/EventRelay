// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StudioIdeShell from '@/components/studio/StudioIdeShell';

beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const props = { toolbar: <span>Run controls</span>, videoPane: <p>Source evidence</p>, chatPane: <input aria-label="Draft" defaultValue="" />, outputPane: <p>Deliverables</p> };

describe('Creation shell navigation', () => {
  it('preserves a conversation draft when switching to results and back', () => {
    render(<StudioIdeShell {...props} />);
    fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'Which step is unclear?' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Tasks' }));
    expect(screen.getByTestId('studio-ide-chat-pane').hidden).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
    expect((screen.getByLabelText('Draft') as HTMLInputElement).value).toBe('Which step is unclear?');
  });
  it('supports arrows, Home, and End with roving tab focus', () => {
    render(<StudioIdeShell {...props} launchPane={<p>Launch</p>} />);
    const agent = screen.getByRole('tab', { name: 'Agent' });
    agent.focus();
    fireEvent.keyDown(agent, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Transcript' }));
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Launch' }));
    expect(screen.getByRole('tab', { name: 'Launch' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(document.activeElement).toBe(agent);
  });
  it('opens the requested launch panel and lets its parent return to chat', () => {
    const onLaunchChange = vi.fn();
    const { rerender } = render(<StudioIdeShell {...props} launchPane={<p>Launch steps</p>} launchRequested onLaunchChange={onLaunchChange} />);
    expect(screen.getByRole('tabpanel', { name: 'Launch' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
    expect(onLaunchChange).toHaveBeenCalledWith(false);
    rerender(<StudioIdeShell {...props} launchPane={<p>Launch steps</p>} launchRequested={false} onLaunchChange={onLaunchChange} />);
    expect(screen.getByTestId('studio-ide-chat-pane').hidden).toBe(false);
  });
  it('retains optional workspace details without a second main landmark', () => {
    render(<StudioIdeShell {...props} detailsRail={<aside aria-label="Workspace details">Details</aside>} />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('complementary', { name: 'Workspace details' })).toBeTruthy();
  });
});
