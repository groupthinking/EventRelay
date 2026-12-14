import { afterEach, describe, expect, it, vi } from 'vitest';

const cacheSetup = vi.hoisted(() => ({ options: undefined as { revalidate: number } | undefined, keys: [] as string[] }));
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown, keys: string[], options: { revalidate: number }) => {
    cacheSetup.keys = keys;
    cacheSetup.options = options;
    return fn;
  },
}));
import { FEED_REFRESH_SECONDS, getHomeVideoFeed, parseVideoFeed, selectDailyVideos, VIDEO_SOURCES, type HomeVideo } from '../home-video-feed';
import { isPublicApiPath, shouldSkipRateLimit } from '../auth-paths';
import { GET } from '../../app/api/home/videos/route';

const now = new Date('2026-12-04T20:00:00Z');
const source = VIDEO_SOURCES[0];
const entry = (id = 'auJzb1D-fag', published = '2026-12-04T12:00:00+00:00') => `<entry><yt:videoId>${id}</yt:videoId><title>Tech &amp; AI</title><published>${published}</published></entry>`;
const xml = (body = entry(), channel = source.channelId) => `<feed><yt:channelId>${channel}</yt:channelId>${body}</feed>`;
const video = (id: string, topic: HomeVideo['topic'], publishedAt: string): HomeVideo => ({ id, topic, publishedAt, channel: 'Channel', title: id });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Homepage daily video feed', () => {
  it('decodes XML entities and validates video metadata', () => {
    expect(parseVideoFeed(xml(), source)).toEqual([{
      id: 'auJzb1D-fag', title: 'Tech & AI', channel: 'The Verge', topic: 'Tech', publishedAt: '2026-12-04T12:00:00.000Z',
    }]);
    expect(parseVideoFeed(xml().replace(source.channelId, source.channelId.slice(2)), source)).toEqual(parseVideoFeed(xml(), source));
    expect(parseVideoFeed(xml(entry('../bad') + entry('auJzb1D-fag', 'invalid')), source)).toEqual([]);
    expect(() => parseVideoFeed('<html>not a feed</html>', source)).toThrow();
    expect(() => parseVideoFeed(xml().replace(source.channelId, 'unknown'), source)).toThrow();
    expect(() => parseVideoFeed('<!DOCTYPE feed [<!ENTITY x "bad">]>' + xml(), source)).toThrow();
    expect(() => parseVideoFeed('x'.repeat(512_001), source)).toThrow();
  });

  it('keeps only the three newest per topic, deduplicates, and excludes stale or future uploads', () => {
    const videos = [
      ...['Tech', 'Business', 'AI'].flatMap((topic) => [1, 2, 3, 4].map((day) => video(`${topic}-${day}`, topic as HomeVideo['topic'], `2026-12-0${day}T12:00:00Z`))),
      video('old', 'Tech', '2026-11-01T12:00:00Z'),
      video('future', 'Tech', '2026-12-05T12:00:00Z'),
      video('Tech-4', 'Tech', '2026-12-04T12:00:00Z'),
    ];
    const selected = selectDailyVideos(videos, now);
    expect(selected).toHaveLength(9);
    expect(selected.every((item) => ['2', '3', '4'].includes(item.id.split('-')[1]))).toBe(true);
    expect(new Set(selected.map((item) => item.id)).size).toBe(9);
    expect(selectDailyVideos(videos, now)).toEqual(selected);
    expect(selectDailyVideos(videos, new Date('2026-12-05T20:00:00Z'))).not.toEqual(selected);
  });

  it('uses a persistent daily server cache, fixed sources, and bounded requests', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const fetchMock = vi.fn(async (url: string) => {
      const channel = new URL(url).searchParams.get('channel_id')!;
      return new Response(xml(entry(), channel as typeof source.channelId));
    });
    vi.stubGlobal('fetch', fetchMock);
    const feed = await getHomeVideoFeed();
    expect(feed.partial).toBe(false);
    expect(feed.delayed).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.every(([url]) => url.startsWith('https://www.youtube.com/feeds/videos.xml?channel_id=UC'))).toBe(true);
    expect(cacheSetup.keys).toEqual(['homepage-channel-videos-v1']);
    expect(cacheSetup.options).toEqual({ revalidate: FEED_REFRESH_SECONDS });
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ redirect: 'error', signal: expect.any(AbortSignal), cache: 'no-store' }));
  });

  it('keeps available sources when one fails and never returns invented fallback videos', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(xml())).mockRejectedValue(new Error('unavailable')));
    const feed = await getHomeVideoFeed();
    expect(feed.partial).toBe(true);
    expect(feed.videos).toHaveLength(1);
    expect(feed.videos[0].channel).toBe('The Verge');
  });

  it('returns a retryable uncached error when all upstreams fail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('unavailable')));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('retry-after')).toBe('60');
    expect(await response.json()).toEqual({ error: 'The video feed is temporarily unavailable. Please try again.' });
  });

  it('exposes only the exact homepage feed path and keeps rate limiting', () => {
    expect(isPublicApiPath('/api/home/videos')).toBe(true);
    expect(isPublicApiPath('/api/home/videos-admin')).toBe(false);
    expect(isPublicApiPath('/api/home/videos/private')).toBe(false);
    expect(shouldSkipRateLimit('/api/home/videos')).toBe(false);
  });
});
