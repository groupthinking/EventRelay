import { afterEach, describe, expect, it, vi } from 'vitest';
import { encode } from 'next-auth/jwt';
import { NextRequest } from 'next/server';
import { getNextAuthJwtFromRequest, nextAuthUseSecureCookies } from '@/lib/auth-jwt';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('nextAuthUseSecureCookies', () => {
  it('forces secure cookies in production even without NEXTAUTH_URL', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXTAUTH_URL', '');
    expect(nextAuthUseSecureCookies()).toBe(true);
  });

  it('uses secure cookies when NEXTAUTH_URL is https', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXTAUTH_URL', 'https://uvai.io');
    expect(nextAuthUseSecureCookies()).toBe(true);
  });
});

describe('getNextAuthJwtFromRequest', () => {
  it('verifies secure session cookies in an HTTPS development preview', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXTAUTH_URL', 'https://preview.example.test');
    const secret = 'isolated-preview-test-secret-at-least-32-chars';
    const token = await encode({
      token: { sub: 'preview-user', email: 'preview@example.test' },
      secret,
    });
    const req = new NextRequest('https://preview.example.test/api/jobs', {
      headers: { cookie: `__Secure-next-auth.session-token=${token}` },
    });

    const decoded = await getNextAuthJwtFromRequest(req, secret);
    expect(decoded?.sub).toBe('preview-user');
    expect(decoded?.email).toBe('preview@example.test');
  });

  it('rejects secure preview cookies signed with a different environment secret', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXTAUTH_URL', 'https://preview.example.test');
    const token = await encode({
      token: { sub: 'untrusted-user', email: 'untrusted@example.test' },
      secret: 'isolated-wrong-environment-test-secret',
    });
    const req = new NextRequest('https://preview.example.test/api/jobs', {
      headers: { cookie: `__Secure-next-auth.session-token=${token}` },
    });

    expect(await getNextAuthJwtFromRequest(req, 'isolated-preview-test-secret')).toBeNull();
  });

  it('reads __Secure- session cookies in production without NEXTAUTH_URL', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXTAUTH_URL', '');
    vi.stubEnv('NEXTAUTH_SECRET', 'test-secret-at-least-32-chars-long');

    const token = await encode({
      token: { sub: 'user-1', email: 'garveyht@gmail.com' },
      secret: process.env.NEXTAUTH_SECRET!,
    });

    const req = new NextRequest('https://uvai.io/studio', {
      headers: { cookie: `__Secure-next-auth.session-token=${token}` },
    });

    const decoded = await getNextAuthJwtFromRequest(req, process.env.NEXTAUTH_SECRET!);
    expect(decoded?.sub).toBe('user-1');
    expect(decoded?.email).toBe('garveyht@gmail.com');
  });

  it('reads __Secure- session cookies from plain Request objects in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXTAUTH_URL', '');
    vi.stubEnv('NEXTAUTH_SECRET', 'test-secret-at-least-32-chars-long');

    const token = await encode({
      token: { sub: 'user-2', email: 'builder@example.com' },
      secret: process.env.NEXTAUTH_SECRET!,
    });

    const req = new Request('https://uvai.io/api/chat', {
      headers: { cookie: `__Secure-next-auth.session-token=${token}` },
    });

    const decoded = await getNextAuthJwtFromRequest(req as any, process.env.NEXTAUTH_SECRET!);
    expect(decoded?.sub).toBe('user-2');
    expect(decoded?.email).toBe('builder@example.com');
  });
});
