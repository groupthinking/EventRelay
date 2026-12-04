import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fetchSupadataNativeTranscript,
  segmentsFromSupadataPayload,
} from '@/lib/supadata-transcript';

const WATCH = 'https://www.youtube.com/watch?v=auJzb1D-fag';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('segmentsFromSupadataPayload', () => {
  it('converts millisecond offsets into caption segments', () => {
    const segments = segmentsFromSupadataPayload({
      content: [
        { text: 'First spoken line of the video.', offset: 1500, duration: 2000 },
        { text: 'Second spoken line continues the caption.', offset: 3500, duration: 2500 },
      ],
      lang: 'en',
    });
    expect(segments).toEqual([
      { start: 1.5, duration: 2, text: 'First spoken line of the video.' },
      { start: 3.5, duration: 2.5, text: 'Second spoken line continues the caption.' },
    ]);
  });

  it('rejects a job id so callers do not poll generated transcripts', () => {
    expect(segmentsFromSupadataPayload({ jobId: 'job-1', content: [] })).toBeNull();
  });

  it('rejects text that is too short to be evidence', () => {
    expect(segmentsFromSupadataPayload({ content: [{ text: 'hi', offset: 0, duration: 1 }] })).toBeNull();
  });
});

describe('fetchSupadataNativeTranscript', () => {
  it('does not call the network when SUPADATA_API_KEY is unset', async () => {
    vi.stubEnv('SUPADATA_API_KEY', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchSupadataNativeTranscript(WATCH, 'en')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requests mode=native and maps a 200 body', async () => {
    vi.stubEnv('SUPADATA_API_KEY', 'test-supadata-key');
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url).toContain('mode=native');
      expect(url).toContain('auJzb1D-fag');
      expect(url).not.toContain('mode=generate');
      expect(init?.method).toBe('GET');
      const headers = new Headers(init?.headers);
      expect(headers.get('x-api-key')).toBe('test-supadata-key');
      return new Response(
        JSON.stringify({
          content: [
            { text: 'A verified native caption line with enough words.', offset: 0, duration: 4000 },
          ],
          lang: 'en',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await fetchSupadataNativeTranscript(WATCH, 'en');
    expect(result?.source).toBe('supadata-native');
    expect(result?.billableRequests).toBe(1);
    expect(result?.segments[0]).toMatchObject({ start: 0, duration: 4 });
  });

  it('returns null on HTTP 206 and 202 without polling', async () => {
    vi.stubEnv('SUPADATA_API_KEY', 'test-supadata-key');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ content: [] }), { status: 206 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobId: 'job-1' }), { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchSupadataNativeTranscript(WATCH)).resolves.toBeNull();
    await expect(fetchSupadataNativeTranscript(WATCH)).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('ignores a non-YouTube URL', async () => {
    vi.stubEnv('SUPADATA_API_KEY', 'test-supadata-key');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchSupadataNativeTranscript('https://example.com/video')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a host-confused YouTube-looking URL before spending a credit', async () => {
    vi.stubEnv('SUPADATA_API_KEY', 'test-supadata-key');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      fetchSupadataNativeTranscript('https://evil.example/youtube.com/watch?v=auJzb1D-fag'),
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
