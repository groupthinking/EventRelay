// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DailyVideoCarousel from './DailyVideoCarousel';

const mocks = vi.hoisted(() => ({ useSWR: vi.fn(), mutate: vi.fn() }));
vi.mock('swr', () => ({ default: mocks.useSWR }));
vi.mock('next/image', () => ({ default: ({ unoptimized: _unoptimized, ...props }: React.ImgHTMLAttributes<HTMLImageElement> & { unoptimized?: boolean }) => React.createElement('img', props) }));
const videos = [
  { id: 'auJzb1D-fag', title: 'Latest tech video', topic: 'Tech', channel: 'The Verge', publishedAt: '2026-12-04T12:00:00Z' },
  { id: '6TrjBFW6EKg', title: 'Latest AI video', topic: 'AI', channel: 'Two Minute Papers', publishedAt: '2026-12-03T12:00:00Z' },
];
beforeEach(() => {
  vi.stubGlobal('React', React);
  mocks.useSWR.mockReturnValue({ data: { videos, partial: false, delayed: false }, isLoading: false, mutate: mocks.mutate });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

describe('YouTube-style video discovery', () => {
  it('renders real feed data with an encoded Studio handoff', () => {
    render(<DailyVideoCarousel />);
    expect(screen.getByRole('region', { name: 'Latest videos in tech, business and AI' })).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Latest tech video' });
    expect(new URL(link.getAttribute('href')!, 'http://localhost').searchParams.get('video')).toBe('https://www.youtube.com/watch?v=auJzb1D-fag');
  });
  it('loads one privacy-enhanced player only after explicit play, and closes it', () => {
    const { container } = render(<DailyVideoCarousel />);
    expect(container.querySelector('iframe')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play Latest tech video' }));
    expect(container.querySelector('iframe')?.src).toContain('youtube-nocookie.com/embed/auJzb1D-fag');
    fireEvent.click(screen.getByRole('button', { name: 'Play Latest AI video' }));
    expect(container.querySelectorAll('iframe')).toHaveLength(1);
    expect(container.querySelector('iframe')?.title).toBe('Latest AI video');
    fireEvent.click(screen.getByRole('button', { name: 'Close video player' }));
    expect(container.querySelector('iframe')).toBeNull();
  });
  it('combines topic and case-insensitive search without inventing results', () => {
    const { rerender } = render(<DailyVideoCarousel />);
    fireEvent.click(screen.getByRole('button', { name: 'Artificial intelligence' }));
    expect(screen.queryByRole('link', { name: 'Latest tech video' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Latest AI video' })).toBeTruthy();
    rerender(<DailyVideoCarousel query="THE VERGE" />);
    expect(screen.getByText('No matching videos')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All videos' }));
    expect(screen.getByRole('link', { name: 'Latest tech video' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Latest AI video' })).toBeNull();
  });
  it('handles loading, missing sources and retries honestly', () => {
    mocks.useSWR.mockReturnValue({ isLoading: true });
    const { rerender } = render(<DailyVideoCarousel />);
    expect(screen.getByText('Finding fresh inspiration…')).toBeTruthy();
    mocks.useSWR.mockReturnValue({ error: new Error('Unavailable'), mutate: mocks.mutate });
    rerender(<DailyVideoCarousel />);
    expect(screen.getByText('Fresh picks are taking a moment')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.mutate).toHaveBeenCalledOnce();
    mocks.useSWR.mockReturnValue({ data: { videos, partial: true, delayed: true } });
    rerender(<DailyVideoCarousel />);
    expect(screen.getByText(/Showing only the sources we could retrieve/)).toBeTruthy();
    expect(screen.getByText('Refresh delayed')).toBeTruthy();
  });
});
