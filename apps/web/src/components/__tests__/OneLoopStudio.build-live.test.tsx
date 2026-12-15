// @vitest-environment jsdom
/**
 * Site shell collapse: Build-live claim path retired.
 * Preview may deep-link /d/{videoId} read-only; deploy story is G.A.T.E. only.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OneLoopStudio from '@/components/OneLoopStudio';
import { useDashboardStore, type Video } from '@/store/dashboard-store';

const navigation = { push: vi.fn() };

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: navigation.push }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/VideoAppShell', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/lib/use-youtube-player', () => ({
  useYouTubePlayer: () => ({
    containerRef: { current: null },
    ready: false,
    failed: false,
    seekTo: vi.fn(),
  }),
}));

const baseVideo: Video = {
  id: 'row-1',
  title: 'Hosted pack preview',
  url: 'https://www.youtube.com/watch?v=auJzb1D-fag',
  status: 'complete',
  progress: 100,
  transcript: 'Enough transcript text for analysis ready state in Studio tests.',
};

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.spyOn(useDashboardStore.persist, 'rehydrate').mockImplementation(() => Promise.resolve());
  useDashboardStore.setState({ videos: [baseVideo], selectedVideoId: baseVideo.id });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('OneLoopStudio Build-live retirement (shell collapse)', () => {
  it('renders StudioIdeShell without Build-live claim UI', () => {
    render(<OneLoopStudio />);
    expect(screen.getByTestId('studio-ide-shell')).toBeTruthy();
    expect(screen.getByRole('tablist', { name: 'Build workspace views' })).toBeTruthy();
    expect(screen.getByTestId('studio-stage-plane')).toBeTruthy();
    expect(screen.queryByTestId('studio-ide-output-tablist')).toBeNull();
    expect(screen.queryByTestId('studio-ide-preview-verify')).toBeNull();
    expect(screen.queryByTestId('studio-ide-preview-build-cta')).toBeNull();
    expect(screen.queryByTestId('studio-pack-build-live-result')).toBeNull();
    expect(screen.queryByTestId('live-studio')).toBeNull();
  });

  it('shows hosted /d/ preview when a pack exists without Verify/Generate live CTAs', async () => {
    const { reviewPackFixture } = await import('@/test/grounded-spec-fixture');
    const pack = reviewPackFixture();
    useDashboardStore.setState({
      videos: [
        {
          ...baseVideo,
          videoPack: {
            packId: pack.id,
            videoId: pack.video_id,
            sourceUrl: pack.source_url,
            sourceHash: pack.provenance.source_hash,
            version: pack.version,
            pack,
          },
        },
      ],
      selectedVideoId: baseVideo.id,
    });

    render(<OneLoopStudio />);
    fireEvent.click(screen.getByTestId('studio-activity-canvas'));
    expect(screen.getByTestId('studio-ide-output-preview')).toBeTruthy();
    expect(screen.getByTestId('studio-ide-preview-iframe')).toBeTruthy();
    expect(screen.getByTestId('studio-ide-preview-open-tab').getAttribute('href')).toContain('/d/');
    expect(screen.queryByRole('button', { name: /verify live/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /generate preview/i })).toBeNull();
    expect(screen.queryByText(/Build live/i)).toBeNull();
  });

  it('keeps Check preflight in the toolbar without Build-live for a transcript without a pack', () => {
    render(<OneLoopStudio />);
    expect(screen.getByTestId('studio-deploy-button')).toBeTruthy();
    expect(screen.queryByTestId('studio-build-live-button')).toBeNull();
  });
});
