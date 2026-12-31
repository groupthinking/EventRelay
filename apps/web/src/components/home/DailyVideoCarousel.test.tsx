// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DailyVideoCarousel from './DailyVideoCarousel';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const mocks = vi.hoisted(() => ({ useSWR: vi.fn(), mutate: vi.fn() }));
vi.mock('swr', () => ({ default: mocks.useSWR }));
vi.mock('next/image', () => ({ default: ({ unoptimized: _unoptimized, ...props }: React.ImgHTMLAttributes<HTMLImageElement> & { unoptimized?: boolean }) => React.createElement('img', props) }));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }));

const videos = [
  { id: 'auJzb1D-fag', title: 'Latest tech video', topic: 'Tech', channel: 'The Verge', publishedAt: '2026-12-04T12:00:00Z' },
  { id: '6TrjBFW6EKg', title: 'Latest AI video', topic: 'AI', channel: 'Two Minute Papers', publishedAt: '2026-12-03T12:00:00Z' },
];

beforeEach(() => {
  vi.stubGlobal('React', React);
  mocks.useSWR.mockReturnValue({ data: { videos, partial: false, delayed: false }, isLoading: false, mutate: mocks.mutate });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('DailyVideoCarousel', () => {
  it('renders a labelled carousel region and is mounted on the Home page', () => {
    render(<DailyVideoCarousel />);
    expect(screen.getByRole('region', { name: 'Latest videos in tech, business and AI' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Tech. Business. AI.');
    const home = readFileSync(join(process.cwd(), 'src/app/page.tsx'), 'utf8');
    expect(home).toContain("import DailyVideoCarousel from '@/components/home/DailyVideoCarousel'");
    expect(home).toContain('<DailyVideoCarousel />');
    expect(home).toContain('<Nav showContrastToggle={false} />');
    expect(home).not.toContain('UVAI builds a hashed Video Pack in front of you');
    expect(home).not.toContain('Transcript quality varies by source. Checks stay proposed until they run.');
  });

  it('loads only one privacy-enhanced embed after an explicit play action', () => {
    const { container } = render(<DailyVideoCarousel />);
    expect(container.querySelector('iframe')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play Latest tech video' }));
    expect(container.querySelector('iframe')?.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/auJzb1D-fag?autoplay=1&rel=0');
    fireEvent.click(screen.getByRole('button', { name: 'Play Latest AI video' }));
    expect(container.querySelectorAll('iframe')).toHaveLength(1);
    expect(container.querySelector('iframe')?.title).toBe('Latest AI video');
    expect(screen.getByRole('link', { name: 'Watch Latest AI video on YouTube (opens in a new tab)' }).getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('scrolls via labelled controls and respects reduced motion', () => {
    const { container } = render(<DailyVideoCarousel />);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const track = container.querySelector('.live-video-track')!;
    const scrollTo = vi.fn();
    Object.defineProperties(track, { clientWidth: { value: 300 }, scrollWidth: { value: 900 }, scrollLeft: { value: 0, writable: true }, scrollTo: { value: scrollTo } });
    fireEvent.click(screen.getByRole('button', { name: 'Next videos' }));
    expect(scrollTo).toHaveBeenCalledWith({ left: 300, behavior: 'instant' });
    fireEvent.click(screen.getByRole('button', { name: 'Previous videos' }));
    expect(scrollTo).toHaveBeenCalledWith({ left: 600, behavior: 'instant' });
  });

  it('shows honest loading, empty, unavailable and partial-source states', () => {
    mocks.useSWR.mockReturnValue({ isLoading: true });
    const { rerender } = render(<DailyVideoCarousel />);
    expect(screen.getByRole('status').textContent).toContain('Finding the latest');
    mocks.useSWR.mockReturnValue({ data: { videos: [] }, mutate: mocks.mutate });
    rerender(<DailyVideoCarousel />);
    expect(screen.getByRole('status').textContent).toContain('No new videos');
    mocks.useSWR.mockReturnValue({ error: new Error(), mutate: mocks.mutate });
    rerender(<DailyVideoCarousel />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.mutate).toHaveBeenCalledOnce();
    mocks.useSWR.mockReturnValue({ data: { videos, partial: true, delayed: true } });
    rerender(<DailyVideoCarousel />);
    expect(screen.getByText(/Some sources are temporarily unavailable/)).toBeTruthy();
    expect(screen.getByText('Feed refresh delayed')).toBeTruthy();
  });
});

it('filters the library, stops the hidden player and links the selected source to Studio', () => {
  render(<DailyVideoCarousel library />);
  fireEvent.click(screen.getByRole('button', { name: 'Play Latest AI video' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tech' }));
  expect(document.querySelector('iframe')).toBeNull();
  expect(screen.getByRole('link', { name: 'Analyze in Studio' }).getAttribute('href')).toBe(
    '/studio?video=' + encodeURIComponent('https://www.youtube.com/watch?v=auJzb1D-fag'),
  );
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'missing' } });
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getAllByRole('link', { name: 'Analyze in Studio' })).toHaveLength(2);
});
