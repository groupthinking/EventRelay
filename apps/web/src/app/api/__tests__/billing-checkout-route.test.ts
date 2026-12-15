import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resolveTrustedBillingIdentity } from '@/lib/billing/billing-context';
import { billingIdentity } from '@/test/billing-fixtures';
import { purchaseState } from '@/lib/billing/purchase-guard';
vi.mock('@/lib/billing/purchase-guard', () => ({ purchaseState: vi.fn().mockResolvedValue('available') }));

vi.mock('@/lib/billing/billing-context', () => ({ resolveTrustedBillingIdentity: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveTrustedBillingIdentity).mockResolvedValue(billingIdentity);
});
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/billing/checkout/route';
import { getKaizenTraces, resetKaizenTracesForTests } from '@/lib/billing/kaizen-trace';

vi.mock('@/lib/billing/stripe-checkout', () => ({
  createProCheckoutSession: vi.fn().mockResolvedValue({
    sessionId: 'cs_test_123',
    url: 'https://checkout.stripe.com/c/pay/cs_test_123',
  }),
}));

vi.mock('@/lib/billing/turnstile', () => ({
  verifyTurnstileToken: vi.fn(),
}));

import { createProCheckoutSession } from '@/lib/billing/stripe-checkout';
import { verifyTurnstileToken } from '@/lib/billing/turnstile';

afterEach(() => {
  vi.restoreAllMocks();
  resetKaizenTracesForTests();
});

describe('POST /api/billing/checkout', () => {
  it.each(['already_subscribed', 'review_pending', 'recovery_required'] as const)('refuses duplicate purchase state %s before Turnstile and Stripe', async (state) => {
    vi.mocked(purchaseState).mockResolvedValueOnce(state);
    const res = await POST(new NextRequest('http://localhost/api/billing/checkout', { method: 'POST', body: '{}' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: state, error: state });
    expect(createProCheckoutSession).not.toHaveBeenCalled();
    expect(verifyTurnstileToken).not.toHaveBeenCalled();
  });
  it('fails closed when duplicate checks are unavailable', async () => {
    vi.mocked(purchaseState).mockRejectedValueOnce(new Error('storage unavailable'));
    const res = await POST(new NextRequest('http://localhost/api/billing/checkout', { method: 'POST', body: '{}' }));
    expect(res.status).toBe(503);
    expect(createProCheckoutSession).not.toHaveBeenCalled();
  });
  it('rejects unauthenticated identity before Turnstile or Stripe', async () => {
    vi.mocked(resolveTrustedBillingIdentity).mockResolvedValue(null);
    const res = await POST(new NextRequest('http://localhost/api/billing/checkout', {
      method: 'POST', body: JSON.stringify({ email: 'victim@example.com', accountId: 'google:victim', turnstileToken: 'valid' }),
    }));
    expect(res.status).toBe(401);
    expect(createProCheckoutSession).not.toHaveBeenCalled();
    expect(verifyTurnstileToken).not.toHaveBeenCalled();
  });
  it.each([null, [], { annual: 'false' }, { turnstileToken: 42 }])('rejects malformed input %j', async (body) => {
    const res = await POST(new NextRequest('http://localhost/api/billing/checkout', { method: 'POST', body: JSON.stringify(body) }));
    expect(res.status).toBe(400);
    expect(createProCheckoutSession).not.toHaveBeenCalled();
  });
  it('returns 403 when Turnstile verification fails', async () => {
    vi.mocked(verifyTurnstileToken).mockResolvedValue({ ok: false, error: 'turnstile_verification_failed' });
    const req = new NextRequest('http://localhost/api/billing/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ annual: false, turnstileToken: 'bad' }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    // `error` stays verbatim for client compatibility; `code` is the stable key.
    expect(body).toEqual({
      error: 'turnstile_verification_failed',
      code: 'turnstile_rejected',
    });
    expect(createProCheckoutSession).not.toHaveBeenCalled();
  });

  // `TurnstileVerifyResult.error` is optional, so an `ok: false` result carrying
  // no reason must still produce a usable pair rather than `{ error: undefined }`.
  it('falls back to a stable error and code when Turnstile reports no reason', async () => {
    vi.mocked(verifyTurnstileToken).mockResolvedValue({ ok: false });
    const req = new NextRequest('http://localhost/api/billing/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ annual: false, turnstileToken: 'bad' }),
    });
    const res = await POST(req);

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: 'turnstile_rejected',
      code: 'turnstile_rejected',
    });
  });

  it('rejects a malformed body with a matching code', async () => {
    const req = new NextRequest('http://localhost/api/billing/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not json',
    });
    const res = await POST(req);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_json', code: 'invalid_json' });
  });

  it('creates Stripe session on valid Turnstile token', async () => {
    vi.mocked(verifyTurnstileToken).mockResolvedValue({ ok: true });
    const req = new NextRequest('http://localhost/api/billing/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ annual: true, turnstileToken: 'valid', email: 'pro@example.com' }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sessionId).toBe('cs_test_123');
    expect(createProCheckoutSession).toHaveBeenCalledWith({
      annual: true,
      identity: billingIdentity,
      flow: 'acquisition',
    });
  });

  // This route is on PUBLIC_API_EXACT — unauthenticated, so any internet caller
  // can trigger this branch and read the response.
  it('never returns raw Stripe SDK error text', async () => {
    const stripeMessage =
      "No such price: 'price_1QLiveSecret'; Invalid API Key provided: sk_live_****ABCD";
    vi.mocked(verifyTurnstileToken).mockResolvedValue({ ok: true });
    vi.mocked(createProCheckoutSession).mockRejectedValue(new Error(stripeMessage));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});

    const req = new NextRequest('http://localhost/api/billing/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ annual: false, turnstileToken: 'valid' }),
    });
    const res = await POST(req);
    const raw = await res.text();

    expect(res.status).toBe(500);
    expect(JSON.parse(raw)).toEqual({ error: 'checkout_failed', code: 'checkout_failed' });
    for (const secret of ['price_1QLiveSecret', 'sk_live', 'No such price']) {
      expect(raw).not.toContain(secret);
    }

    // Raw detail is retained for operators only.
    expect(JSON.stringify(consoleError.mock.calls)).toContain('sk_live_****ABCD');
    expect(getKaizenTraces('billing').some((t) => t.observation === stripeMessage)).toBe(true);
  });
});
