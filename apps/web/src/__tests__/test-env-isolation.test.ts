import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const loadDevelopmentAuthEnv = require('../../scripts/load-development-auth-env.cjs') as (
  webDirectory: string,
  env: Record<string, string | undefined>,
) => void;

const directories: string[] = [];

function developmentFixture(source?: string): string {
  const root = mkdtempSync(join(tmpdir(), 'uvai-auth-env-'));
  directories.push(root);
  const web = join(root, 'apps/web');
  mkdirSync(web, { recursive: true });
  if (source !== undefined) writeFileSync(join(root, '.env.development.local'), source);
  return web;
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('monorepo development auth environment', () => {
  it('loads only authentication settings from the root development file', () => {
    const env: Record<string, string | undefined> = { NODE_ENV: 'development' };
    const web = developmentFixture([
      'NEXTAUTH_SECRET=development-test-secret',
      'NEXTAUTH_URL=https://preview.example.test',
      'GOOGLE_CLIENT_ID=canonical-id',
      'GOOGLE_CLIENT_SECRET=canonical-secret',
      'GOOGLE_OAUTH_CLIENT_ID=legacy-id',
      'GOOGLE_OAUTH_CLIENT_SECRET=legacy-secret',
      'AUTH_ALLOWED_EMAIL_DOMAIN=example.test',
      'AUTH_ALLOW_UNAUTHENTICATED=1',
      'INTERNAL_REQUEST_TOKEN=must-not-load',
      'AI_GATEWAY_API_KEY=must-not-load',
      'NEXT_PUBLIC_AUTH_SECRET=must-not-load',
    ].join('\n'));

    loadDevelopmentAuthEnv(web, env);

    expect(env).toEqual({
      NODE_ENV: 'development',
      NEXTAUTH_SECRET: 'development-test-secret',
      NEXTAUTH_URL: 'https://preview.example.test',
      GOOGLE_CLIENT_ID: 'canonical-id',
      GOOGLE_CLIENT_SECRET: 'canonical-secret',
      GOOGLE_OAUTH_CLIENT_ID: 'legacy-id',
      GOOGLE_OAUTH_CLIENT_SECRET: 'legacy-secret',
      AUTH_ALLOWED_EMAIL_DOMAIN: 'example.test',
    });
  });

  it('preserves app-local and injected settings, including explicit empty values', () => {
    const env = { NODE_ENV: 'development', NEXTAUTH_SECRET: 'app-secret', NEXTAUTH_URL: '' };
    const web = developmentFixture('NEXTAUTH_SECRET=root-secret\nNEXTAUTH_URL=https://root.example.test');
    loadDevelopmentAuthEnv(web, env);
    expect(env).toEqual({ NODE_ENV: 'development', NEXTAUTH_SECRET: 'app-secret', NEXTAUTH_URL: '' });
  });

  it.each([
    {
      existing: { GOOGLE_OAUTH_CLIENT_ID: 'injected-legacy-id' },
      root: 'GOOGLE_CLIENT_ID=root-canonical-id',
    },
    {
      existing: { GOOGLE_CLIENT_ID: 'injected-canonical-id' },
      root: 'GOOGLE_OAUTH_CLIENT_ID=root-legacy-id',
    },
    {
      existing: { GOOGLE_OAUTH_CLIENT_SECRET: 'injected-legacy-secret' },
      root: 'GOOGLE_CLIENT_SECRET=root-canonical-secret',
    },
    {
      existing: { GOOGLE_CLIENT_SECRET: 'injected-canonical-secret' },
      root: 'GOOGLE_OAUTH_CLIENT_SECRET=root-legacy-secret',
    },
  ])('preserves the injected Google credential across equivalent env names', ({ existing, root }) => {
    const env: Record<string, string | undefined> = { NODE_ENV: 'development', ...existing };
    loadDevelopmentAuthEnv(developmentFixture(root), env);
    expect(env).toEqual({ NODE_ENV: 'development', ...existing });
  });

  it.each(['production', 'test', undefined])('does not load root secrets in %s', (nodeEnv) => {
    const env = { NODE_ENV: nodeEnv };
    const web = developmentFixture('NEXTAUTH_SECRET=must-not-load');
    loadDevelopmentAuthEnv(web, env);
    expect(env).toEqual({ NODE_ENV: nodeEnv });
  });

  it('tolerates a missing root environment file without inventing credentials', () => {
    const env = { NODE_ENV: 'development' };
    expect(() => loadDevelopmentAuthEnv(developmentFixture(), env)).not.toThrow();
    expect(env).toEqual({ NODE_ENV: 'development' });
  });

  it('surfaces unreadable files instead of silently weakening authentication', () => {
    const web = developmentFixture();
    mkdirSync(join(web, '../../.env.development.local'));
    expect(() => loadDevelopmentAuthEnv(web, { NODE_ENV: 'development' })).toThrow();
  });

  it('loads auth settings before configuring Next without exposing them through nextConfig.env', () => {
    const config = readFileSync(new URL('../../next.config.js', import.meta.url), 'utf8');
    expect(config.indexOf("require('./scripts/load-development-auth-env.cjs')(__dirname)")).toBeGreaterThan(-1);
    expect(config.indexOf("require('./scripts/load-development-auth-env.cjs')(__dirname)")).toBeLessThan(
      config.indexOf('const nextConfig ='),
    );
    expect(config).not.toMatch(/NEXTAUTH_SECRET|GOOGLE_(?:OAUTH_)?CLIENT_SECRET/);
  });
});

describe('sandbox development environment policy', () => {
  const config = JSON.parse(readFileSync(new URL('../../../../turbo.json', import.meta.url), 'utf8'));
  const requiredNames = [
    'NEXTAUTH_SECRET', 'NEXTAUTH_URL',
    'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET',
    'AUTH_ALLOWED_EMAIL_DOMAIN',
    'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN',
    'V0_SANDBOX_URL', 'V0_RUNTIME_URL', 'V0_BUILD_URL',
  ];

  it('passes only the explicitly required names to the uncached development task', () => {
    expect(config.tasks.dev).toEqual({ cache: false, persistent: true, passThroughEnv: requiredNames });
  });

  it('does not expand global, build, or test environment access', () => {
    expect(config.globalPassThroughEnv ?? []).toEqual([]);
    expect(config.globalEnv ?? []).toEqual([]);
    for (const task of ['build', 'test', 'lint']) {
      expect(config.tasks[task].passThroughEnv ?? []).toEqual([]);
      expect(config.tasks[task].env ?? []).toEqual([]);
    }
    const manifest = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8'));
    expect(manifest.scripts.dev).toBe('turbo run dev');
  });
});

/**
 * Hermeticity guard for the test environment.
 *
 * `vitest.config.ts` promises that route-handler tests are "deterministic
 * regardless of the developer's shell env". That promise was only partially
 * kept: `BACKEND_URL` and `BILLING_COOKIE_SECRET` were neutralised, but the
 * Vercel AI Gateway credentials were not.
 *
 * The consequence was a real, reproducible flake. `app/api/chat/route.ts`
 * branches on mere *presence* of a gateway key and then calls `generateText()`
 * against https://ai-gateway.vercel.sh. On any machine (or CI runner) with
 * `AI_GATEWAY_API_KEY` exported, `billing-chat-gating.test.ts` therefore issued
 * live network calls and intermittently blew its 5s timeout — a failure with no
 * relationship to the code under test.
 *
 * These assertions fail loudly if that neutralisation is ever dropped from
 * `vitest.config.ts`, on exactly the machines where it matters.
 *
 * Note this guards the *ambient default* only. Tests that genuinely exercise
 * the configured-provider path (chat-gateway-fallback, gemini-client,
 * vercel-ai-gateway) set these keys explicitly in their own setup and restore
 * them afterwards; that remains both supported and correct.
 */
describe('test environment isolation', () => {
  // Every variable consulted by resolveAiGatewayKey() in lib/vercel-ai-gateway.ts.
  // Keep in sync with that function — a key missing here is a key that can leak.
  const GATEWAY_KEYS = [
    'AI_GATEWAY_API_KEY',
    'VERCEL_AI_GATEWAY_API_KEY',
    'VERCEL_AI_GATEWAY_API',
    'VERCEL_API_KEY',
  ] as const;

  it.each(GATEWAY_KEYS)('does not leak %s from the ambient shell into tests', (key) => {
    expect(process.env[key] ?? '').toBe('');
  });

  it('does not leak a live BACKEND_URL into tests', () => {
    // Route handlers gate on `startsWith('http')`; anything else keeps them in
    // frontend-only mode, which is what the suite asserts against.
    expect(process.env.BACKEND_URL ?? '').not.toMatch(/^http/);
    expect(process.env.NEXT_PUBLIC_BACKEND_URL ?? '').not.toMatch(/^http/);
    expect(process.env.NEXT_PUBLIC_API_URL ?? '').not.toMatch(/^http/);
  });

  it.each(['NEXT_PUBLIC_BACKEND_URL', 'NEXT_PUBLIC_API_URL'] as const)(
    'pins %s to a blank test default',
    (key) => {
      expect(process.env[key]).toBe('');
    },
  );
});
