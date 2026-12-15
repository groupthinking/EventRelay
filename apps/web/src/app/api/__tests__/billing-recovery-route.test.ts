import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encode } from 'next-auth/jwt';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/billing/recovery/route';
import { issueRecoveryReceipt } from '@/lib/billing/recovery-store';

vi.mock('@/lib/billing/recovery-store', async (original) => ({ ...await original<typeof import('@/lib/billing/recovery-store')>(), issueRecoveryReceipt: vi.fn() }));
const secret = 'isolated-recovery-test-secret';
const now = Date.now();
const identity = { accountId: 'google:buyer', email: 'buyer@example.com' };
const claims = { sub: 'buyer', email: identity.email, billingAccountId: identity.accountId, billingEmailVerified: true, billingOAuthVerifiedAt: now };
async function request(token: Record<string, unknown> | null = claims, body: unknown = {}, origin = 'http://localhost') {
  const cookie = token ? `next-auth.session-token=${await encode({ secret, token })}` : '';
  return new NextRequest('http://localhost/api/billing/recovery', { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
}
beforeEach(() => {
  vi.stubEnv('NEXTAUTH_SECRET', secret);
  vi.stubEnv('NEXTAUTH_URL', 'http://localhost');
  vi.stubEnv('NODE_ENV', 'test');
  vi.mocked(issueRecoveryReceipt).mockReset().mockResolvedValue({ receipt: 'opaque-test-receipt', expiresAt: now + 86_400_000 });
});
afterEach(() => vi.unstubAllEnvs());
describe('POST recovery identity boundary', () => {
  it('issues a receipt only from fresh verified server claims, with private responses', async () => {
    const response = await POST(await request());
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ state: 'pending', receipt: 'opaque-test-receipt', expiresAt: now + 86_400_000 });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(issueRecoveryReceipt).toHaveBeenCalledWith(identity, now);
  });
  it.each([null, {}, { email: identity.email }, { ...claims, billingEmailVerified: false }])('rejects missing and forged billing identities %j', async (token) => {
    expect((await POST(await request(token))).status).toBe(401);
    expect(issueRecoveryReceipt).not.toHaveBeenCalled();
  });
  it.each([undefined, now - 600_001, now + 3600_000, 'recent'])('requires reauthentication for invalid freshness %s', async (billingOAuthVerifiedAt) => {
    const response = await POST(await request({ ...claims, billingOAuthVerifiedAt, iat: now / 1000 }));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ code: 'reauthentication_required' });
    expect(issueRecoveryReceipt).not.toHaveBeenCalled();
  });
  it('ignores no ownership fields from request JSON: it rejects them', async () => {
    expect((await POST(await request(claims, { accountId: 'google:victim', email: 'victim@example.com', subscriptionId: 'sub_stolen' }))).status).toBe(400);
    expect(issueRecoveryReceipt).not.toHaveBeenCalled();
  });
  it.each(['https://foreign.example', ''])('rejects CSRF origin %s', async (origin) => {
    expect((await POST(await request(claims, {}, origin))).status).toBe(403);
    expect(issueRecoveryReceipt).not.toHaveBeenCalled();
  });
  it('rejects a forged session even with a fresh-looking timestamp', async () => {
    const original = await request(null);
    const req = new NextRequest(original.url, { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', cookie: 'next-auth.session-token=forged' }, body: '{}' });
    expect((await POST(req)).status).toBe(401);
    expect(issueRecoveryReceipt).not.toHaveBeenCalled();
  });
  it.each([['rate_limited', 429], ['review_pending', 409], ['provider mentions cus_private', 503]] as const)('returns safe code for %s', async (message, status) => {
    vi.mocked(issueRecoveryReceipt).mockRejectedValueOnce(new Error(message));
    const response = await POST(await request());
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain('cus_private');
    expect(response.headers.get('cache-control')).toContain('no-store');
  });
});
