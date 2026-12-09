import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveUpstashRedisCredentials } from '../billing/redis-credentials';
import { assertDurableVideoPackStorageConfigured } from '../video-pack-store';

const common = { url: 'https://shared.example.test', token: 'offline-shared-token' };
const alternate = { url: 'https://shared-kv.example.test', token: 'offline-shared-kv-token' };
const isolated = { url: 'https://preview.example.test', token: 'offline-preview-token' };

beforeEach(() => {
  for (const [key, value] of Object.entries({
    VERCEL_ENV: 'preview',
    VERCEL_GIT_COMMIT_REF: 'ordinary-preview',
    UVAI_PREVIEW_SINGLE_VIDEO_ID: 'auJzb1D-fag',
    UPSTASH_REDIS_REST_URL: common.url,
    UPSTASH_REDIS_REST_TOKEN: common.token,
    KV_REST_API_URL: alternate.url,
    KV_REST_API_TOKEN: alternate.token,
    UVAI_PREVIEW_KV_REST_API_URL: isolated.url,
    UVAI_PREVIEW_KV_REST_API_TOKEN: isolated.token,
  })) vi.stubEnv(key, value);
});
afterEach(() => vi.unstubAllEnvs());

describe('dedicated one-video preview Redis selection', () => {
  it('uses the preview-only pair for an opted-in preview, never the shared default', () => {
    expect(resolveUpstashRedisCredentials()).toEqual(isolated);
    expect(() => assertDurableVideoPackStorageConfigured()).not.toThrow();
  });

  it('refuses either incomplete pair without falling back to any shared store', () => {
    vi.stubEnv('UVAI_PREVIEW_KV_REST_API_TOKEN', '');
    expect(resolveUpstashRedisCredentials()).toBeNull();
    expect(() => assertDurableVideoPackStorageConfigured()).toThrow(/isolated preview/i);
    vi.stubEnv('UVAI_PREVIEW_KV_REST_API_URL', '');
    vi.stubEnv('UVAI_PREVIEW_KV_REST_API_TOKEN', isolated.token);
    expect(resolveUpstashRedisCredentials()).toBeNull();
  });

  it.each([
    'https://shared.example.test/',
    'https://shared-kv.example.test:443/',
    'http://preview.example.test',
    'https://preview.example.test/path',
    'https://preview.example.test/?unexpected=true',
  ])('refuses shared or invalid preview endpoints: %s', (url) => {
    vi.stubEnv('UVAI_PREVIEW_KV_REST_API_URL', url);
    expect(resolveUpstashRedisCredentials()).toBeNull();
  });

  it('does not use a shared secret with the separate endpoint', () => {
    vi.stubEnv('UVAI_PREVIEW_KV_REST_API_TOKEN', common.token);
    expect(resolveUpstashRedisCredentials()).toBeNull();
  });

  it('keeps the dedicated preview branch isolated before the video flag is configured', () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'chirp/uvai-preview-one-video');
    vi.stubEnv('UVAI_PREVIEW_SINGLE_VIDEO_ID', undefined);
    expect(resolveUpstashRedisCredentials()).toEqual(isolated);
  });

  it('leaves production and other previews on the current credential selection', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(resolveUpstashRedisCredentials()).toEqual(common);
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('UVAI_PREVIEW_SINGLE_VIDEO_ID', undefined);
    expect(resolveUpstashRedisCredentials()).toEqual(common);
  });
});
