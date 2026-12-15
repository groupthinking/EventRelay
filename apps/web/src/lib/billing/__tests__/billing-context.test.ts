import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { encode } from 'next-auth/jwt';
import { resolveTrustedBillingEmail, resolveTrustedBillingIdentity, BILLING_EMAIL_COOKIE } from '../billing-context';
import { signBillingEmail } from '../billing-cookie';
import { getEntitlement, saveEntitlement } from '../entitlement-store';
import { billingSessionCookie, billingIdentity } from '@/test/billing-fixtures';

vi.mock('../entitlement-store', async (original) => ({
  ...await original<typeof import('../entitlement-store')>(),
  getEntitlement: vi.fn().mockResolvedValue(null), saveEntitlement: vi.fn(),
}));
beforeEach(() => {
  vi.stubEnv('NEXTAUTH_SECRET', 'billing-identity-unit-test-secret');
  vi.stubEnv('NEXTAUTH_URL', 'http://localhost:3000');
  vi.mocked(getEntitlement).mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());
const request = (cookie = '') => new Request('http://localhost/api/chat', { headers: { cookie } });

describe('verified billing identity', () => {
  it('accepts a verified OAuth account, not a checkout contact email', async () => {
    const req = request(await billingSessionCookie());
    expect(await resolveTrustedBillingIdentity(req)).toEqual(billingIdentity);
    expect(await resolveTrustedBillingEmail(req)).toBe(billingIdentity.email);
  });
  it.each([signBillingEmail('victim@example.com'), 'victim%40example.com', 'broken.AAA'])('rejects legacy guest cookie %s', async (value) => {
    expect(await resolveTrustedBillingIdentity(request(`${BILLING_EMAIL_COOKIE}=${value}`))).toBeNull();
    expect(await resolveTrustedBillingEmail(request(`${BILLING_EMAIL_COOKIE}=${value}`))).toBeNull();
  });
  it('rejects old authenticated sessions without verified account claims', async () => {
    const token = await encode({ secret: process.env.NEXTAUTH_SECRET!, token: { sub: 'buyer', email: billingIdentity.email } });
    expect(await resolveTrustedBillingIdentity(request(`next-auth.session-token=${token}`))).toBeNull();
  });
  it('fails closed without session verification configuration', async () => {
    const req = request(await billingSessionCookie());
    vi.stubEnv('NEXTAUTH_SECRET', '');
    expect(await resolveTrustedBillingIdentity(req)).toBeNull();
  });
  it.each([undefined, 'google:other'])('rejects stored entitlements owned by %s', async (accountId) => {
    vi.mocked(getEntitlement).mockResolvedValue({ email: billingIdentity.email, accountId, plan: 'pro', status: 'active', leadModel: 'test', updatedAt: new Date().toISOString() });
    expect(await resolveTrustedBillingEmail(request(await billingSessionCookie()))).toBeNull();
    expect(saveEntitlement).not.toHaveBeenCalled();
  });
  it('allows matching bound entitlements', async () => {
    vi.mocked(getEntitlement).mockResolvedValue({ ...billingIdentity, plan: 'pro', status: 'active', leadModel: 'test', updatedAt: new Date().toISOString() });
    expect(await resolveTrustedBillingEmail(request(await billingSessionCookie()))).toBe(billingIdentity.email);
  });
  it('ignores request identity headers and body', async () => {
    const req = new Request('http://localhost/api/chat', { method: 'POST', headers: { 'x-user-email': billingIdentity.email }, body: JSON.stringify(billingIdentity) });
    expect(await resolveTrustedBillingIdentity(req)).toBeNull();
  });
});
