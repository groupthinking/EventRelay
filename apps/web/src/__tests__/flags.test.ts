import { vercelAdapter } from '@flags-sdk/vercel';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customBadge, liveStudio, projectWorkspace } from '@/flags';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each([
  { key: customBadge.key, featureFlag: customBadge },
])('$key', ({ featureFlag }) => {
  function evaluateFlag() {
    return featureFlag.run({
      identify: undefined,
      request: new Request('https://uvai.example/'),
    });
  }

  it.each([
    '@vercel/flags-core: No flag definitions available. Provide a datafile or bundled definitions.',
    'Flag provider unavailable',
  ])('defaults to disabled when evaluation fails: %s', async (message) => {
    vi.spyOn(vercelAdapter(), 'decide').mockRejectedValue(new Error(message));

    await expect(evaluateFlag()).resolves.toBe(false);
  });

  it('defaults to disabled when the provider returns no value', async () => {
    vi.spyOn(vercelAdapter(), 'decide').mockResolvedValue(undefined);

    await expect(evaluateFlag()).resolves.toBe(false);
  });

  it.each([true, false])('preserves the provider value %s', async (value) => {
    vi.spyOn(vercelAdapter(), 'decide').mockResolvedValue(value);

    await expect(evaluateFlag()).resolves.toBe(value);
  });

  it('does not swallow Next.js control-flow errors', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), {
      digest: 'NEXT_REDIRECT;replace;/login;307;',
    });
    vi.spyOn(vercelAdapter(), 'decide').mockRejectedValue(redirect);

    await expect(evaluateFlag()).rejects.toBe(redirect);
  });
});

describe.each([
  { key: liveStudio.key, featureFlag: liveStudio },
  { key: projectWorkspace.key, featureFlag: projectWorkspace },
])('$key (retired / hard-gated off)', ({ featureFlag }) => {
  function evaluateFlag(flag = featureFlag) {
    return flag.run({
      identify: undefined,
      request: new Request('https://uvai.example/'),
    });
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('defaults to disabled outside production after Site shell collapse', async () => {
    vi.spyOn(vercelAdapter(), 'decide').mockResolvedValue(undefined);

    await expect(evaluateFlag()).resolves.toBe(false);
  });

  it('defaults to disabled in production', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.resetModules();
    const flags = await import('@/flags');
    const adapter = (await import('@flags-sdk/vercel')).vercelAdapter();
    vi.spyOn(adapter, 'decide').mockRejectedValue(new Error('Flag provider unavailable'));
    const retired =
      featureFlag.key === liveStudio.key ? flags.liveStudio : flags.projectWorkspace;

    await expect(evaluateFlag(retired)).resolves.toBe(false);
  });

  it.each([true, false])('preserves the provider value %s', async (value) => {
    vi.spyOn(vercelAdapter(), 'decide').mockResolvedValue(value);

    await expect(evaluateFlag()).resolves.toBe(value);
  });
});
