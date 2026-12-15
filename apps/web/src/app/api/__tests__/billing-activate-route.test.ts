import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/billing/activate/route';
import { resolveTrustedBillingIdentity } from '@/lib/billing/billing-context';
import { getCheckoutSession } from '@/lib/billing/stripe-checkout';
import { activateFromCheckoutSession } from '@/lib/billing/subscription-events';
import { getCheckoutActivation } from '@/lib/billing/checkout-session-store';
import { billingIdentity, boundSession } from '@/test/billing-fixtures';

vi.mock('@/lib/billing/billing-context', () => ({ BILLING_EMAIL_COOKIE: 'er_billing_email', resolveTrustedBillingIdentity: vi.fn() }));
vi.mock('@/lib/billing/stripe-checkout', () => ({ getCheckoutSession: vi.fn() }));
vi.mock('@/lib/billing/subscription-events', () => ({ activateFromCheckoutSession: vi.fn() }));
vi.mock('@/lib/billing/checkout-session-store', () => ({ CHECKOUT_ACTIVATION_TTL_SECONDS: 86400, getCheckoutActivation: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveTrustedBillingIdentity).mockResolvedValue(billingIdentity);
  vi.mocked(getCheckoutSession).mockResolvedValue(boundSession());
  vi.mocked(activateFromCheckoutSession).mockResolvedValue({ ...billingIdentity, plan: 'pro', status: 'active', leadModel: 'test', updatedAt: new Date().toISOString() });
});
const request = (body: unknown = { sessionId: 'cs_bound' }) => new NextRequest('http://localhost/api/billing/activate', { method: 'POST', body: JSON.stringify(body) });

describe('checkout activation identity', () => {
  it('rejects anonymous activation before accessing Stripe or cached links', async () => {
    vi.mocked(resolveTrustedBillingIdentity).mockResolvedValue(null);
    expect((await POST(request())).status).toBe(401);
    expect(getCheckoutSession).not.toHaveBeenCalled();
    expect(getCheckoutActivation).not.toHaveBeenCalled();
    expect(activateFromCheckoutSession).not.toHaveBeenCalled();
  });
  it('rejects a different account even with the same verified email', async () => {
    vi.mocked(getCheckoutSession).mockResolvedValue(boundSession(billingIdentity.email, 'google:victim'));
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'checkout_owner_mismatch', code: 'checkout_owner_mismatch' });
    expect(activateFromCheckoutSession).not.toHaveBeenCalled();
  });
  it('rejects old unbound sessions and ignores cached links', async () => {
    const session = boundSession();
    session.metadata = { plan: 'pro', email: billingIdentity.email };
    vi.mocked(getCheckoutSession).mockResolvedValue(session);
    expect((await POST(request())).status).toBe(403);
    expect(activateFromCheckoutSession).not.toHaveBeenCalled();
    expect(getCheckoutActivation).not.toHaveBeenCalled();
  });
  it('allows the verified owner and deletes rather than mints guest cookies', async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ plan: 'pro', email: billingIdentity.email });
    expect(response.cookies.get('er_billing_email')?.value).toBe('');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
  it.each([undefined, Date.now() / 1000 - 90000, Date.now() / 1000 + 1000])('rejects stale or invalid creation time %s', async (created) => {
    vi.mocked(getCheckoutSession).mockResolvedValue({ ...boundSession(), created } as never);
    expect((await POST(request())).status).toBe(402);
    expect(activateFromCheckoutSession).not.toHaveBeenCalled();
  });
  it('preserves the not-eligible contract', async () => {
    vi.mocked(activateFromCheckoutSession).mockResolvedValue(null);
    const response = await POST(request());
    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({ error: 'not_eligible', code: 'not_eligible', sessionId: 'cs_bound' });
  });
  it('does not expose provider error details', async () => {
    vi.mocked(getCheckoutSession).mockRejectedValueOnce(new Error('Invalid API Key sk_live_private'));
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'activation_failed', code: 'activation_failed' });
  });
  it.each([null, [], {}, { sessionId: 42 }, { sessionId: ' ' }, { sessionId: 'cs_' + 'a'.repeat(256) }])('rejects malformed input %j', async (body) => {
    expect((await POST(request(body))).status).toBe(400);
    expect(getCheckoutSession).not.toHaveBeenCalled();
  });
  it('rejects invalid JSON', async () => {
    const response = await POST(new NextRequest('http://localhost/api/billing/activate', { method: 'POST', body: '{' }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid_json', code: 'invalid_json' });
  });
});
