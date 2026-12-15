// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OneLoopStudio from '@/components/OneLoopStudio';
import { useDashboardStore, type Video } from '@/store/dashboard-store';

const route = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(route.query),
}));
vi.mock('@/components/VideoAppShell', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
const seekToMock = vi.fn();
const playerStateMock = vi.fn((_videoId: string | null, _options?: { direct?: boolean }) => ({
  containerRef: (() => undefined) as (node: HTMLDivElement | null) => void,
  currentTime: 0,
  duration: 0,
  isPlaying: false,
  ready: false,
  failed: false,
  seekTo: seekToMock,
  play: vi.fn(),
  pause: vi.fn(),
}));
const playerBridge: {
  useActual: boolean;
  actual: ((videoId: string | null, options?: { direct?: boolean }) => {
    containerRef: (node: HTMLDivElement | null) => void;
    seekTo: (seconds: number) => void;
    direct: boolean;
    failed: boolean;
    ready: boolean;
  }) | null;
} = { useActual: false, actual: null };
vi.mock('@/lib/use-youtube-player', () => ({
  useYouTubePlayer: (videoId: string | null, options?: { direct?: boolean }) => {
    if (playerBridge.useActual && playerBridge.actual) {
      return playerBridge.actual(videoId, options);
    }
    return playerStateMock(videoId, options);
  },
}));

const baseVideo: Video = {
  id: 'row-ide',
  title: 'IDE shell',
  url: 'https://www.youtube.com/watch?v=auJzb1D-fag',
  status: 'complete',
  progress: 100,
  transcript: 'Enough transcript text for analysis ready state in Studio tests.',
};
const originalProcessVideo = useDashboardStore.getState().processVideo;

beforeEach(() => {
  route.query = '';
  vi.stubGlobal('React', React);
  playerBridge.useActual = false;
  playerBridge.actual = null;
  seekToMock.mockReset();
  playerStateMock.mockImplementation(() => ({
    containerRef: (() => undefined) as (node: HTMLDivElement | null) => void,
    currentTime: 0,
    duration: 0,
    isPlaying: false,
    ready: false,
    failed: false,
    seekTo: seekToMock,
    play: vi.fn(),
    pause: vi.fn(),
  }));
  vi.spyOn(useDashboardStore.persist, 'rehydrate').mockImplementation(() => Promise.resolve());
  useDashboardStore.setState({ videos: [baseVideo], selectedVideoId: baseVideo.id });
});

afterEach(() => {
  cleanup();
  useDashboardStore.setState({ processVideo: originalProcessVideo });
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('OneLoopStudio IDE shell', () => {
  it('keeps URL handoff running through Strict Mode and aborts on a real unmount', async () => {
    route.query = `video=${encodeURIComponent(baseVideo.url)}`;
    const processVideo = vi.fn<typeof originalProcessVideo>((_url, options) => new Promise(resolve => {
      options?.signal?.addEventListener('abort', () => resolve(baseVideo.id), { once: true });
    }));
    useDashboardStore.setState({ videos: [], selectedVideoId: null, processVideo });
    const view = render(<React.StrictMode><OneLoopStudio /></React.StrictMode>);
    await act(async () => { await Promise.resolve(); });
    expect(processVideo).toHaveBeenCalledTimes(1);
    const signal = processVideo.mock.calls[0][1]?.signal;
    expect(signal?.aborted).toBe(false);
    view.unmount();
    await act(async () => { await Promise.resolve(); });
    expect(signal?.aborted).toBe(true);
  });

  it('renders hybrid-D IdeShell with Analyze video, Download workspace, and Check always in the toolbar', () => {
    render(<OneLoopStudio />);
    expect(screen.getByTestId('studio-ide-shell')).toBeTruthy();
    expect(screen.getByTestId('studio-ide-shell').dataset.shell).toBe('video-first');
    expect(screen.getByRole('tablist', { name: 'Build workspace views' })).toBeTruthy();
    expect(screen.getByTestId('studio-stage-plane')).toBeTruthy();
    expect(screen.getByTestId('studio-ide-toolbar')).toBeTruthy();
    expect(screen.getByTestId('studio-ide-video-pane')).toBeTruthy();
    expect(screen.getByTestId('studio-ide-chat-pane')).toBeTruthy();
    expect(screen.getByTestId('studio-ide-output-pane')).toBeTruthy();
    expect(screen.queryByTestId('studio-ide-splitter-left')).toBeNull();
    expect(screen.queryByTestId('studio-ide-splitter-right')).toBeNull();
    expect(screen.getByTestId('studio-ide-run').textContent?.trim()).toBe('Analyze video');
    expect(screen.getByRole('button', { name: 'Download workspace' }).getAttribute('data-testid')).toBe('studio-ide-ship');
    expect(screen.queryByRole('button', { name: /add pack/i })).toBeNull();
    expect(screen.getByTestId('studio-deploy-button')).toBeTruthy();
    expect(screen.queryByTestId('studio-act-button')).toBeNull();
    expect(screen.queryByTestId('studio-build-live-button')).toBeNull();
    expect(screen.queryByTestId('studio-ide-delete-pack')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sample' })).toBeNull();
  });

  it('exports a source-specific checklist only after plan selection and resets on source replacement', async () => {
    const { reviewPackFixture } = await import('@/test/grounded-spec-fixture');
    const actionSurface = await import('@/lib/action-surface');
    const exportZip = vi.spyOn(actionSurface, 'downloadScaffoldPackage').mockResolvedValue({ ok: true, status: 200, filename: 'checklist.zip' });
    const pack = reviewPackFixture();
    pack.requirements = [{ id: 'confirm', title: 'Confirm the source step', detail: 'Watch the cited portion.' }];
    const record = {
      packId: pack.id, videoId: pack.video_id, sourceUrl: pack.source_url,
      sourceHash: pack.provenance.source_hash, version: pack.version, pack,
    };
    useDashboardStore.setState({ videos: [{ ...baseVideo, videoPack: record }], selectedVideoId: baseVideo.id });
    render(<OneLoopStudio />);
    expect(screen.queryByRole('button', { name: 'Download build' })).toBeNull();
    expect(exportZip).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Use this checklist plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download build' }));
    await waitFor(() => expect(exportZip).toHaveBeenCalledTimes(1));
    const output = exportZip.mock.calls[0][0];
    expect(output.projectName).toMatch(/checklist/);
    expect(output.files['BUILD_PLAN.md']).toContain(pack.source_url);
    expect(output.files['BUILD_PLAN.md']).toContain('Confirm the source step');
    expect(output.files['index.html']).toContain('Confirm the source step');
    expect(output.files['scripts/browser-smoke.mjs']).toContain(pack.video_id);
    act(() => useDashboardStore.setState({
      videos: [{ ...baseVideo, videoPack: { ...record, pack: { ...pack, requirements: [] } } }],
    }));
    expect(screen.queryByRole('button', { name: 'Download build' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use this checklist plan' })).toBeNull();
  });

  it('runs the chosen checklist without export, persists progress, and seeks its source', async () => {
    const { reviewPackFixture } = await import('@/test/grounded-spec-fixture');
    const pack = reviewPackFixture();
    pack.requirements = [{ id: 'confirm-browser', title: 'Confirm the source step', detail: 'Watch the cited portion.' }];
    pack.chapters = [{ start: 38, end: 54, topic: 'Confirm the source step', key_points: [] }];
    const record = {
      packId: pack.id, videoId: pack.video_id, sourceUrl: pack.source_url,
      sourceHash: pack.provenance.source_hash, version: pack.version, pack,
    };
    const video = { ...baseVideo, url: pack.source_url, videoPack: record };
    useDashboardStore.setState({ videos: [video], selectedVideoId: video.id });
    const view = render(<OneLoopStudio />);
    expect(screen.queryByRole('button', { name: 'Run in browser' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Use this checklist plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run in browser' }));
    const task = screen.getByRole('checkbox', { name: 'Confirm the source step' }) as HTMLInputElement;
    expect(task.checked).toBe(false);
    fireEvent.click(task);
    expect(task.checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Jump to 0:38 in the video' }));
    expect(seekToMock).toHaveBeenCalledWith(38);
    view.unmount();
    render(<OneLoopStudio />);
    fireEvent.click(screen.getByRole('button', { name: 'Use this checklist plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run in browser' }));
    expect((screen.getByRole('checkbox', { name: 'Confirm the source step' }) as HTMLInputElement).checked).toBe(true);

    const revised = { ...pack, requirements: [{ ...pack.requirements![0], detail: 'Watch the cited portion twice.' }] };
    act(() => useDashboardStore.setState({ videos: [{ ...video, videoPack: { ...record, pack: revised } }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Use this checklist plan' }));
    const reopenChecklist = screen.queryByRole('button', { name: 'Run in browser' });
    if (reopenChecklist) fireEvent.click(reopenChecklist);
    expect(screen.getByText('Watch the cited portion twice.')).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'Confirm the source step' }) as HTMLInputElement).checked).toBe(false);
  });

  it('starts a labelled cached sample from the empty state without a live extraction', async () => {
    vi.useFakeTimers();
    const processVideo = vi.fn();
    useDashboardStore.setState({ processVideo });
    useDashboardStore.setState({ videos: [], selectedVideoId: null });
    render(<OneLoopStudio />);
    const sampleBtn = screen.getByTestId('studio-try-sample');
    fireEvent.click(sampleBtn);
    expect((screen.getByLabelText('YouTube URL') as HTMLInputElement).value).toBe(
      'https://www.youtube.com/watch?v=auJzb1D-fag',
    );
    expect(screen.getByTestId('studio-sample-notice').textContent).toContain('not a live extraction');
    expect(screen.getByTestId('studio-ide-status').textContent).toContain('cached sample');
    await act(async () => { await vi.advanceTimersByTimeAsync(12000); });
    expect(screen.getByTestId('studio-ide-status').textContent).toContain('Sample ready');
    expect(processVideo).not.toHaveBeenCalled();
    expect(screen.getByTestId('studio-ide-ship').textContent).toContain('Download workspace');
  });

  it('identifies restored samples above both mobile panels and restores their editable URL', async () => {
    const { loadSamplePack } = await import('@/lib/sample-pack');
    useDashboardStore.setState({
      videos: [{
        ...baseVideo,
        videoPack: loadSamplePack(),
        sample: { label: 'Cached sample', capturedAt: '2026-10-16' },
      }],
      selectedVideoId: baseVideo.id,
    });
    render(<OneLoopStudio />);
    const input = screen.getByLabelText('YouTube URL') as HTMLInputElement;
    expect(input.value).toBe(baseVideo.url);
    const status = screen.getByTestId('studio-ide-status');
    expect(status.textContent).toContain('Cached replay, not live extraction or executed work');
    expect(status.closest('[data-testid="studio-ide-toolbar"]')).toBeTruthy();
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
  });

  it('dismisses the cached cover on seek and drops it when the URL targets another video', async () => {
    const { loadSamplePack } = await import('@/lib/sample-pack');
    const record = loadSamplePack();
    const pack = record.pack;
    pack.chapters = [{ start: 0, end: 10, topic: 'Intro', key_points: [] }];
    useDashboardStore.setState({
      videos: [{
        ...baseVideo,
        url: `https://www.youtube.com/watch?v=${pack.video_id}`,
        videoPack: record,
        sample: { label: 'Cached sample', capturedAt: '2026-10-16' },
      }],
      selectedVideoId: baseVideo.id,
    });
    render(<OneLoopStudio />);
    const cover = () => screen.queryByLabelText('Play the sample source video');
    expect(cover()).not.toBeNull();
    fireEvent.click(screen.getByTestId('studio-quick-jump-0'));
    expect(seekToMock).toHaveBeenCalledWith(0);
    expect(cover()).toBeNull();
  });

  it('does not cover a different video with the sample frame', async () => {
    const { loadSamplePack } = await import('@/lib/sample-pack');
    const record = loadSamplePack();
    const pack = record.pack;
    useDashboardStore.setState({
      videos: [{
        ...baseVideo,
        url: `https://www.youtube.com/watch?v=${pack.video_id}`,
        videoPack: record,
        sample: { label: 'Cached sample', capturedAt: '2026-10-16' },
      }],
      selectedVideoId: baseVideo.id,
    });
    render(<OneLoopStudio />);
    fireEvent.change(screen.getByLabelText('YouTube URL'), {
      target: { value: 'https://www.youtube.com/watch?v=MNNfat_QP0E' },
    });
    expect(screen.queryByLabelText('Play the sample source video')).toBeNull();
    const link = screen.getByTestId('studio-watch-on-youtube') as HTMLAnchorElement;
    expect(link.href).toContain(pack.video_id);
  });

  it('shows immediate poster backdrop while loading and direct nocookie embed on click or failure', () => {
    render(<OneLoopStudio />);
    const poster = screen.getByTestId('studio-player-poster');
    expect(poster.getAttribute('src')).toBe('https://i.ytimg.com/vi/auJzb1D-fag/hqdefault.jpg');
    fireEvent.click(screen.getByTestId('studio-player-overlay'));
    expect(screen.queryByTestId('studio-player-overlay')).toBeNull();
    expect(screen.getByTestId('studio-player')).toBeTruthy();
    expect(playerStateMock).toHaveBeenCalledWith('auJzb1D-fag', { direct: true });

    cleanup();
    playerStateMock.mockImplementation(() => ({
      containerRef: (() => undefined) as (node: HTMLDivElement | null) => void,
      currentTime: 0,
      duration: 0,
      isPlaying: false,
      ready: false,
      failed: true,
      seekTo: seekToMock,
      play: vi.fn(),
      pause: vi.fn(),
    }));
    render(<OneLoopStudio />);
    expect(screen.queryByTestId('studio-player-poster')).toBeNull();
    expect(screen.getByTestId('studio-player-retry')).toBeTruthy();
    const overlay = screen.getByTestId('studio-player-overlay');
    expect(overlay.className).toMatch(/inset-0/);
    expect(overlay.textContent).toMatch(/did not load/i);
    const openYouTube = screen.getByTestId('studio-player-open-youtube') as HTMLAnchorElement;
    expect(openYouTube.href).toContain('https://www.youtube.com/watch?v=auJzb1D-fag');
    expect(openYouTube.textContent).toMatch(/Open on YouTube/i);
  });

  it('shows the nocookie iframe when the IFrame API stalls and does not cover it', () => {
    playerStateMock.mockImplementation(() => ({
      containerRef: (() => undefined) as (node: HTMLDivElement | null) => void,
      currentTime: 0,
      duration: 0,
      isPlaying: false,
      ready: false,
      failed: false,
      direct: true,
      seekTo: seekToMock,
      play: vi.fn(),
      pause: vi.fn(),
    }));
    render(<OneLoopStudio />);
    expect(screen.getByTestId('studio-player')).toBeTruthy();
    expect(screen.queryByTestId('studio-player-overlay')).toBeNull();
    expect(screen.queryByText(/did not load/i)).toBeNull();

    cleanup();
    render(<OneLoopStudio />);
    expect(screen.getByTestId('studio-ide-shell')).toBeTruthy();
    expect(screen.queryByTestId('live-studio')).toBeNull();
    expect(screen.getByTestId('studio-player')).toBeTruthy();
    expect(screen.queryByTestId('studio-player-overlay')).toBeNull();
    expect(screen.queryByText(/did not load/i)).toBeNull();
  });

  it('falls through to the direct embed on Retry and covers only a failed embed', () => {
    playerStateMock.mockImplementation(() => ({
      containerRef: (() => undefined) as (node: HTMLDivElement | null) => void,
      currentTime: 0,
      duration: 0,
      isPlaying: false,
      ready: false,
      failed: true,
      direct: false,
      seekTo: seekToMock,
      play: vi.fn(),
      pause: vi.fn(),
    }));
    render(<OneLoopStudio />);
    const overlay = screen.getByTestId('studio-player-overlay');
    expect(overlay.className).toMatch(/bg-neutral-950/);
    expect(overlay.textContent).toMatch(/did not load/i);

    fireEvent.click(screen.getByTestId('studio-player-retry'));
    expect(screen.queryByTestId('studio-player-overlay')).toBeNull();
    expect(screen.queryByText(/did not load/i)).toBeNull();
    expect(screen.getByTestId('studio-player')).toBeTruthy();
    expect(playerStateMock).toHaveBeenCalledWith('auJzb1D-fag', { direct: true });
  });

  it('keeps chapter and transcript seek on the hook fallback iframe after the API stalls', async () => {
    vi.useFakeTimers();
    const actual = await vi.importActual<typeof import('@/lib/use-youtube-player')>(
      '@/lib/use-youtube-player',
    );
    playerBridge.actual = actual.useYouTubePlayer;
    playerBridge.useActual = true;

    const { reviewPackFixture } = await import('@/test/grounded-spec-fixture');
    const pack = reviewPackFixture();
    pack.chapters = [{ start: 12, end: 40, topic: 'Calibration', key_points: ['Mount camera'] }];
    pack.transcript = {
      language: 'en',
      full_text: 'Select a task to mark it complete.',
      segments: [{ idx: 0, start_s: 4, end_s: 8, text: 'Select a task to mark it complete.' }],
    };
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
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3500);
    });

    const iframe = screen.getByTestId('studio-player-fallback-iframe') as HTMLIFrameElement;
    expect(iframe.closest('[data-testid="studio-player"]')).toBeTruthy();
    expect(screen.queryByTestId('studio-player-overlay')).toBeNull();

    fireEvent.click(screen.getByTestId('studio-quick-jump-0'));
    expect(iframe.isConnected).toBe(true);
    expect(iframe.src).toContain('start=12');

    fireEvent.click(screen.getByTestId('studio-activity-files'));
    fireEvent.click(screen.getByTestId('studio-transcript-seek-0'));
    expect(iframe.isConnected).toBe(true);
    expect(iframe.src).toContain('start=4');

    playerBridge.useActual = false;
    vi.useRealTimers();
  });

  it('never auto-selects failed runs on boot, formats Saved videos cleanly, and clears prior errors on switch or Analyze', async () => {
    const { reviewPackFixture } = await import('@/test/grounded-spec-fixture');
    const pack = reviewPackFixture();
    const failedPackVideo: Video = {
      id: 'failed-pack',
      title: 'Analyzing: https://www.youtube.com/watch?v=6TrjBFW6EKg',
      url: 'https://www.youtube.com/watch?v=6TrjBFW6EKg',
      status: 'failed',
      progress: 5,
      failure: {
        stage: 'analysis',
        message: 'Extraction stopped before finishing.',
        retryable: true,
        failedAt: '2026-10-17T00:00:00.000Z',
      },
      videoPack: {
        packId: 'vp:v0:6TrjBFW6EKg',
        videoId: '6TrjBFW6EKg',
        sourceUrl: 'https://www.youtube.com/watch?v=6TrjBFW6EKg',
        sourceHash: 'abc123456789',
        version: pack.version,
        pack: { ...pack, video_id: '6TrjBFW6EKg', source_url: 'https://www.youtube.com/watch?v=6TrjBFW6EKg' },
      },
    };
    const completePackVideo: Video = {
      ...baseVideo,
      id: 'complete-pack',
      title: 'Clean Complete Video',
      videoPack: {
        packId: pack.id,
        videoId: pack.video_id,
        sourceUrl: pack.source_url,
        sourceHash: pack.provenance.source_hash,
        version: pack.version,
        pack,
      },
    };

    // Only failed pack in store: must NOT auto-select or display error/working banner on boot.
    useDashboardStore.setState({ videos: [failedPackVideo], selectedVideoId: null });
    render(<OneLoopStudio />);
    expect(useDashboardStore.getState().selectedVideoId).toBeNull();
    expect(screen.queryByTestId('studio-transcript-retry')).toBeNull();
    expect(screen.getByTestId('studio-ide-status').textContent).not.toMatch(/^Working/);

    const savedSelect = screen.getByRole('combobox', { name: 'Saved videos' });
    expect(savedSelect.textContent).toContain('YouTube · 6TrjBFW6EKg');
    expect(savedSelect.textContent).not.toContain('Analyzing: https://');

    // Select the failed pack manually -> shows retry banner.
    fireEvent.change(savedSelect, { target: { value: 'failed-pack' } });
    expect(useDashboardStore.getState().selectedVideoId).toBe('failed-pack');
    expect(screen.getByTestId('studio-transcript-retry')).toBeTruthy();

    // Switch to a complete video -> error banner clears immediately.
    act(() => {
      useDashboardStore.setState({ videos: [failedPackVideo, completePackVideo] });
    });
    fireEvent.change(savedSelect, { target: { value: 'complete-pack' } });
    expect(useDashboardStore.getState().selectedVideoId).toBe('complete-pack');
    expect(screen.queryByTestId('studio-transcript-retry')).toBeNull();
    expect((screen.getByLabelText('YouTube URL') as HTMLInputElement).value).toBe(completePackVideo.url);

    // Opening saved analysis keeps the code review available without an SDK picker.
    fireEvent.click(screen.getByTestId('studio-activity-code'));
    expect(screen.getByTestId('studio-ide-output-code')).toBeTruthy();
    expect(screen.queryByText('Capability packs')).toBeNull();
    expect(screen.queryByRole('button', { name: /add pack/i })).toBeNull();


    fireEvent.change(savedSelect, { target: { value: '' } });
    expect(useDashboardStore.getState().selectedVideoId).toBeNull();

    // Select failed pack again, then start a new Analyze run -> error clears immediately.
    fireEvent.change(savedSelect, { target: { value: 'failed-pack' } });
    expect(screen.getByTestId('studio-transcript-retry')).toBeTruthy();
    expect((screen.getByLabelText('YouTube URL') as HTMLInputElement).value).toBe(failedPackVideo.url);
    const pendingProcess = vi.fn(() => new Promise<string>(() => {}));
    useDashboardStore.setState({ processVideo: pendingProcess });
    fireEvent.change(screen.getByLabelText('YouTube URL'), {
      target: { value: 'https://www.youtube.com/watch?v=auJzb1D-fag' },
    });
    fireEvent.click(screen.getByTestId('studio-ide-run'));
    expect(screen.queryByTestId('studio-transcript-retry')).toBeNull();
    expect(await screen.findByTestId('studio-ide-cancel')).toBeTruthy();
  });

  it('keeps source identity inspectable without redundant metrics or a verified badge', async () => {
    const { reviewPackFixture } = await import('@/test/grounded-spec-fixture');
    const pack = reviewPackFixture();
    pack.action_items = [{ id: 'a1', title: 'Action 1', description: 'Do 1', type: 'step' }];
    pack.stack.tools = [{ name: 'Workflow API', kind: 'API', evidence: 'Source mentions workflow calls.' }];
    pack.code_snippets = [{ path_hint: 'app.ts', lang: 'ts', content: 'export const ok = true;' }];
    const words = Array.from({ length: 154 }, (_, i) => `word${i}`).join(' ');
    useDashboardStore.setState({
      videos: [
        {
          ...baseVideo,
          transcript: words,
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
    const videoPane = screen.getByTestId('studio-ide-video-pane');
    expect(videoPane.textContent).toContain(pack.provenance.source_hash);
    expect(videoPane.textContent).toContain('Review the source before acting');
    expect(videoPane.textContent).toContain('not platform history');
    expect(screen.getByTestId('studio-stage-plane').textContent?.trim()).toBe('proposed');
  });

  it('shows the stack in a pack with tools in Tasks & Tools and renders chat + output panes', async () => {
    const { reviewPackFixture } = await import('@/test/grounded-spec-fixture');
    const pack = reviewPackFixture();
    pack.stack.tools = [{ name: 'Workflow API', kind: 'API', evidence: 'Source mentions workflow calls.' }];
    useDashboardStore.setState({
      videos: [{
        ...baseVideo,
        events: [],
        videoPack: {
          packId: pack.id,
          videoId: pack.video_id,
          sourceUrl: pack.source_url,
          sourceHash: pack.provenance.source_hash,
          version: pack.version,
          pack,
        },
      }],
      selectedVideoId: baseVideo.id,
    });

    render(<OneLoopStudio />);
    expect(screen.getByTestId('studio-ide-chat')).toBeTruthy();
    expect(screen.getByTestId('studio-ide-chat-input')).toBeTruthy();
    expect(screen.getByTestId('studio-ide-chat-send')).toBeTruthy();
    expect(screen.getByTestId('studio-ide-output')).toBeTruthy();
    fireEvent.click(screen.getByTestId('studio-activity-tools'));
    // Cut 6: PackWorkbench deleted; proposed tools live on Tasks & Tools IA.
    expect(screen.getByTestId('studio-proposed-tool-card').textContent).toMatch(/Workflow API/);
    const ship = screen.getByTestId('studio-ide-ship') as HTMLButtonElement;
    expect(ship.disabled).toBe(false);
    expect(ship.textContent?.trim()).toBe('Download workspace');
    expect(ship.getAttribute('title')).toMatch(/not a production hold/i);
  });

  it('shows transcript retry when analysis failed and is retryable', () => {
    useDashboardStore.setState({
      videos: [
        {
          ...baseVideo,
          status: 'failed',
          failure: {
            stage: 'analysis',
            message: 'Gemini 3.8 Flash returned no extracted spec content.',
            retryable: true,
            failedAt: '2026-10-17T00:00:00.000Z',
          },
        },
      ],
      selectedVideoId: baseVideo.id,
    });
    render(<OneLoopStudio />);
    expect(screen.getByTestId('studio-transcript-retry')).toBeTruthy();
  });

  it('shows pack action items mid-run without counting the identity placeholder as transcript', async () => {
    const { buildIdentityPack } = await import('@/lib/video-pack');
    const pack = buildIdentityPack('auJzb1D-fag');
    pack.action_items = [{ id: 'a1', title: 'Mount the camera', description: 'From the setup step.' }];
    const running: Video = {
      ...baseVideo,
      id: 'row-running',
      status: 'processing',
      progress: 40,
      transcript: '',
      videoPack: {
        packId: pack.id,
        videoId: pack.video_id,
        sourceUrl: pack.source_url,
        sourceHash: pack.provenance.source_hash,
        version: pack.version,
        pack,
      },
    };
    const processVideo = vi.fn(() => {
      useDashboardStore.setState({ videos: [running], selectedVideoId: running.id });
      return new Promise<string>(() => {});
    });
    useDashboardStore.setState({ videos: [], selectedVideoId: null, processVideo });
    render(<OneLoopStudio />);
    fireEvent.change(screen.getByLabelText('YouTube URL'), { target: { value: running.url } });
    fireEvent.click(screen.getByTestId('studio-ide-run'));
    await screen.findByTestId('studio-ide-cancel');
    expect(screen.getByTestId('studio-ide-shell').dataset.shell).toBe('video-first');
    expect(screen.getByTestId('studio-stage-workspace')).toBeTruthy();
    const steps = screen.getByTestId('studio-extraction-steps');
    expect(steps.querySelector('[data-step="transcript"]')?.getAttribute('data-state')).toBe('idle');
    expect(steps.querySelector('[data-step="events"]')?.getAttribute('data-state')).toBe('done');
  });

  it('shows a Stop button while a run is in flight', async () => {
    useDashboardStore.setState({ processVideo: vi.fn(() => new Promise<string>(() => {})) });
    render(<OneLoopStudio />);
    const input = screen.getByLabelText('YouTube URL');
    fireEvent.change(input, { target: { value: 'https://www.youtube.com/watch?v=auJzb1D-fag' } });
    fireEvent.click(screen.getByTestId('studio-ide-run'));
    const stopBtn = await screen.findByTestId('studio-ide-cancel');
    expect(stopBtn.textContent?.trim()).toBe('Stop');
    fireEvent.click(stopBtn);
  });

  it('disables Quick jump chapters when the URL input changes to another video', async () => {
    const { reviewPackFixture } = await import('@/test/grounded-spec-fixture');
    const pack = reviewPackFixture();
    pack.chapters = [
      { start: 12, end: 40, topic: 'Calibration', key_points: ['Mount camera'] },
    ];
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
    fireEvent.click(screen.getByTestId('studio-activity-tools'));
    expect(screen.getByTestId('studio-ide-shell').dataset.activity).toBe('tools');
    const jumpBtn = screen.getByTestId('studio-quick-jump-0') as HTMLButtonElement;
    expect(jumpBtn.disabled).toBe(false);
    fireEvent.click(jumpBtn);
    expect(seekToMock).toHaveBeenCalledWith(12);
    expect(screen.getByTestId('studio-ide-shell').dataset.activity).toBe('video');

    seekToMock.mockReset();
    fireEvent.change(screen.getByLabelText('YouTube URL'), {
      target: { value: 'https://www.youtube.com/watch?v=9PICEmtfpWU' },
    });
    expect(jumpBtn.disabled).toBe(true);
    fireEvent.click(jumpBtn);
    expect(seekToMock).not.toHaveBeenCalled();
  });

  it('Cut 2: stage timeline seeks from chapter selection and stays selection-scoped', async () => {
    const { loadSamplePack } = await import('@/lib/sample-pack');
    const citation = loadSamplePack();
    playerStateMock.mockImplementation(() => ({
      containerRef: (() => undefined) as (node: HTMLDivElement | null) => void,
      currentTime: 42,
      duration: 600,
      isPlaying: true,
      ready: true,
      failed: false,
      seekTo: seekToMock,
      play: vi.fn(),
      pause: vi.fn(),
    }));
    useDashboardStore.setState({
      videos: [
        {
          ...baseVideo,
          videoPack: citation,
        },
      ],
      selectedVideoId: baseVideo.id,
    });

    render(<OneLoopStudio />);
    expect(screen.getByTestId('studio-pack-timeline')).toBeTruthy();
    expect(screen.getByTestId('studio-timeline-chapter-0')).toBeTruthy();
    expect(screen.getByTestId('studio-pack-timeline-playhead')).toBeTruthy();

    fireEvent.click(screen.getByTestId('studio-timeline-chapter-1'));
    expect(seekToMock).toHaveBeenCalledWith(27);

    seekToMock.mockReset();
    // Mismatched URL player still reports a long duration — must not distort pack timeline.
    playerStateMock.mockImplementation(() => ({
      containerRef: (() => undefined) as (node: HTMLDivElement | null) => void,
      currentTime: 180,
      duration: 9999,
      isPlaying: true,
      ready: true,
      failed: false,
      seekTo: seekToMock,
      play: vi.fn(),
      pause: vi.fn(),
    }));
    fireEvent.change(screen.getByLabelText('YouTube URL'), {
      target: { value: 'https://www.youtube.com/watch?v=9PICEmtfpWU' },
    });
    const chapter = screen.getByTestId('studio-timeline-chapter-1') as HTMLButtonElement;
    expect(chapter.disabled).toBe(true);
    expect(screen.getByTestId('studio-pack-timeline').getAttribute('data-can-seek')).toBe('false');
    expect(screen.queryByTestId('studio-pack-timeline-playhead')).toBeNull();
    const spanText = screen.getByTestId('studio-pack-timeline-span').textContent ?? '';
    expect(spanText).toMatch(/^8:0[01]$/);
    expect(spanText).not.toContain('2:46');
    fireEvent.click(chapter);
    expect(seekToMock).not.toHaveBeenCalled();
  });

  it('useYouTubePlayer keeps a seek requested before the player is ready as the fallback start', async () => {
    vi.useFakeTimers();
    const actual = await vi.importActual<typeof import('@/lib/use-youtube-player')>(
      '@/lib/use-youtube-player',
    );
    const { renderHook } = await import('@testing-library/react');
    const { result } = renderHook(() => actual.useYouTubePlayer('auJzb1D-fag'));
    const host = document.createElement('div');
    act(() => { result.current.containerRef(host); });
    act(() => { result.current.seekTo(7); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
    const iframe = host.querySelector('iframe') as HTMLIFrameElement;
    expect(iframe.src).toContain('start=7');
    vi.useRealTimers();
  });

  it('useYouTubePlayer lowers stall timeout to 3500ms and mounts nocookie fallback iframe', async () => {
    vi.useFakeTimers();
    const actual = await vi.importActual<typeof import('@/lib/use-youtube-player')>(
      '@/lib/use-youtube-player',
    );
    const { renderHook } = await import('@testing-library/react');
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { result, unmount } = renderHook(() => actual.useYouTubePlayer('6TrjBFW6EKg'));
    act(() => {
      result.current.containerRef(host);
    });

    expect(result.current.failed).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3400);
    });
    expect(result.current.failed).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(result.current.failed).toBe(false);
    expect(result.current.direct).toBe(true);
    const iframe = host.querySelector('iframe') as HTMLIFrameElement | null;
    expect(iframe).not.toBeNull();
    expect(iframe?.src).toBe(
      'https://www.youtube-nocookie.com/embed/6TrjBFW6EKg?rel=0&modestbranding=1&autoplay=1',
    );

    unmount();
    host.remove();
    vi.useRealTimers();
  });

  it('useYouTubePlayer stall exposes the direct embed without marking the embed failed', async () => {
    vi.useFakeTimers();
    const actual = await vi.importActual<typeof import('@/lib/use-youtube-player')>(
      '@/lib/use-youtube-player',
    );
    const { renderHook } = await import('@testing-library/react');
    const host = document.createElement('div');
    document.body.appendChild(host);

    const { result, unmount } = renderHook(() => actual.useYouTubePlayer('auJzb1D-fag'));
    act(() => {
      result.current.containerRef(host);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3500);
    });

    expect(result.current.direct).toBe(true);
    expect(result.current.failed).toBe(false);
    const iframe = host.querySelector('iframe') as HTMLIFrameElement | null;
    expect(iframe?.src).toBe(
      'https://www.youtube-nocookie.com/embed/auJzb1D-fag?rel=0&modestbranding=1&autoplay=1',
    );
    act(() => {
      result.current.seekTo(12);
    });
    expect(iframe?.isConnected).toBe(true);
    expect(iframe?.src).toContain('start=12');

    unmount();
    host.remove();
    vi.useRealTimers();
  });

  it('normalizes orphaned processing rows and Analyzing URL titles during rehydrate', async () => {
    vi.restoreAllMocks();
    vi.stubGlobal('React', React);
    useDashboardStore.setState({ videos: [], selectedVideoId: null });
    window.localStorage.setItem(
      'eventrelay-dashboard-v1',
      JSON.stringify({
        state: {
          videos: [
            {
              id: 'orphan-6trj',
              title: 'Analyzing: https://www.youtube.com/watch?v=6TrjBFW6EKg',
              url: 'https://www.youtube.com/watch?v=6TrjBFW6EKg',
              status: 'processing',
              progress: 5,
            },
          ],
        },
        version: 0,
      }),
    );
    await act(async () => {
      await useDashboardStore.persist.rehydrate();
    });

    const [rehydrated] = useDashboardStore.getState().videos;
    expect(rehydrated?.status).toBe('failed');
    expect(rehydrated?.title).toBe('YouTube · 6TrjBFW6EKg');
    expect(useDashboardStore.getState().selectedVideoId).toBeNull();
    window.localStorage.removeItem('eventrelay-dashboard-v1');
  });
});
