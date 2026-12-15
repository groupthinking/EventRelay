import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/billing/renew/route';
import { resolveTrustedBillingIdentity } from '@/lib/billing/billing-context';
import { getEntitlement } from '@/lib/billing/entitlement-store';
import { createProCheckoutSession } from '@/lib/billing/stripe-checkout';
import { billingIdentity } from '@/test/billing-fixtures';

vi.mock('@/lib/billing/billing-context', () => ({ resolveTrustedBillingIdentity: vi.fn() }));
vi.mock('@/lib/billing/entitlement-store', async (original) => ({ ...await original<typeof import('@/lib/billing/entitlement-store')>(), getEntitlement: vi.fn() }));
vi.mock('@/lib/billing/stripe-checkout', () => ({ createProCheckoutSession: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveTrustedBillingIdentity).mockResolvedValue(billingIdentity);
  vi.mocked(getEntitlement).mockResolvedValue(null);
  vi.mocked(createProCheckoutSession).mockResolvedValue({ sessionId: 'cs_renew', url: 'https://checkout.stripe.com/test' });
});
const request = (body: unknown = {}) => new NextRequest('http://localhost/api/billing/renew', { method: 'POST', body: JSON.stringify(body) });

describe('account-bound renewals', () => {
  it('rejects anonymous callers without creating checkout', async () => {
    vi.mocked(resolveTrustedBillingIdentity).mockResolvedValue(null);
    const response = await POST(request());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'billing_identity_required', code: 'billing_identity_required' });
    expect(createProCheckoutSession).not.toHaveBeenCalled();
  });
  it.each([undefined, 'google:other', billingIdentity.accountId])('only reuses a customer bound to the authenticated owner (%s)', async (accountId) => {
    vi.mocked(getEntitlement).mockResolvedValue({ email: billingIdentity.email, accountId, plan: 'pro', status: 'active', stripeCustomerId: 'cus_stored', leadModel: 'test', updatedAt: new Date().toISOString() });
    expect((await POST(request({ annual: true, email: 'victim@example.com', customerId: 'cus_victim' }))).status).toBe(200);
    expect(createProCheckoutSession).toHaveBeenCalledWith({ annual: true, identity: billingIdentity, customerId: accountId === billingIdentity.accountId ? 'cus_stored' : undefined, flow: 'renewal' });
  });
  it('keeps provider errors server-side', async () => {
    vi.mocked(createProCheckoutSession).mockRejectedValueOnce(new Error('Invalid API Key sk_live_private'));
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'renewal_failed', code: 'renewal_failed' });
  });
  it.each([null, [], { annual: 'true' }])('rejects invalid renewal input %j', async (body) => {
    expect((await POST(request(body))).status).toBe(400);
    expect(createProCheckoutSession).not.toHaveBeenCalled();
  });
  it('rejects invalid JSON', async () => {
    const response = await POST(new NextRequest('http://localhost/api/billing/renew', { method: 'POST', body: '{' }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid_json', code: 'invalid_json' });
  });
});
