import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildIdentityPack, handleIdentityPackPost, persistVideoPackExtraction } from '../video-pack';

const mocks = vi.hoisted(() => ({
  extract: vi.fn(),
  redis: vi.fn(),
  put: vi.fn(),
  lookup: vi.fn(),
}));

vi.mock('@/lib/video-pack-extractor', async (original) => ({
  ...await original<typeof import('../video-pack-extractor')>(),
  extractVideoPackSpec: mocks.extract,
}));
vi.mock('@/lib/video-pack-store', async (original) => ({
  ...await original<typeof import('../video-pack-store')>(),
  getVideoPackRedisForServer: mocks.redis,
  putPackRecord: mocks.put,
  getPackRecordWithMeta: mocks.lookup,
}));

const videoId = 'auJzb1D-fag';
const url = `https://www.youtube.com/watch?v=${videoId}`;
const identity = buildIdentityPack(videoId, url, '2026-12-09T00:00:00.000Z');

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'ordinary-preview');
  vi.stubEnv('VERCEL_URL', 'preview-example.vercel.app');
  vi.stubEnv('UVAI_PREVIEW_SINGLE_VIDEO_ID', videoId);
  const keys = new Set<string>();
  mocks.redis.mockResolvedValue({
    get: async (key: string) => keys.has(key) ? 'spent' : null,
    set: async (key: string, _value: string, options?: { nx?: boolean }) => {
      if (options?.nx && keys.has(key)) return null;
      keys.add(key);
      return 'OK';
    },
  });
  mocks.extract.mockRejectedValue(new Error('Offline provider fixture'));
  mocks.put.mockResolvedValue(undefined);
  mocks.lookup.mockResolvedValue({ outcome: 'miss' });
});
afterEach(() => vi.unstubAllEnvs());

describe('preview-only one-video attempt budget', () => {
  it('caps the real workflow boundary and spends no second request on replay', async () => {
    await Promise.all([persistVideoPackExtraction(identity), persistVideoPackExtraction(identity)]);
    expect(mocks.extract).toHaveBeenCalledTimes(1);
    expect(mocks.extract).toHaveBeenCalledWith(
      { sourceUrl: url, videoId }, { maxModelDispatches: 1 },
    );
    expect(mocks.put).toHaveBeenCalledTimes(1);
  });

  it('refuses a second Studio POST before starting or overwriting anything', async () => {
    await persistVideoPackExtraction(identity);
    mocks.put.mockClear();
    const response = await handleIdentityPackPost(new Request('https://preview-example.vercel.app/api/video/pack', {
      method: 'POST', body: JSON.stringify({ video_id: videoId }),
    }));
    expect(response.status).toBe(409);
    expect(await response.text()).toContain('already used');
    expect(mocks.extract).toHaveBeenCalledTimes(1);
    expect(mocks.put).not.toHaveBeenCalled();
  });

  it('blocks the dedicated preview branch until its selected-video setting is present', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'chirp/uvai-preview-one-video');
    vi.stubEnv('UVAI_PREVIEW_SINGLE_VIDEO_ID', undefined);
    await persistVideoPackExtraction(identity);
    expect(mocks.extract).not.toHaveBeenCalled();
  });

  it('does not affect production, even if the preview setting leaks into its environment', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    await persistVideoPackExtraction(identity);
    expect(mocks.extract).toHaveBeenCalledWith({ sourceUrl: url, videoId });
    expect(mocks.redis).not.toHaveBeenCalled();
  });

  it('refuses an unselected video or missing durable storage without calling the provider', async () => {
    const other = buildIdentityPack('jNQXAC9IVRw', 'https://www.youtube.com/watch?v=jNQXAC9IVRw', '2026-12-09T00:00:00.000Z');
    await persistVideoPackExtraction(other);
    mocks.redis.mockResolvedValue(null);
    await persistVideoPackExtraction(identity);
    expect(mocks.extract).not.toHaveBeenCalled();
  });

  it('fails closed when the preview has no deployment identity or an ambiguous budget receipt', async () => {
    vi.stubEnv('VERCEL_URL', '');
    await persistVideoPackExtraction(identity);
    vi.stubEnv('VERCEL_URL', 'preview-example.vercel.app');
    mocks.redis.mockResolvedValue({ set: async () => undefined });
    await persistVideoPackExtraction(identity);
    expect(mocks.extract).not.toHaveBeenCalled();
  });
});
