import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/billing/webhook/route';
import { getKaizenTraces, resetKaizenTracesForTests } from '@/lib/billing/kaizen-trace';

const constructEvent = vi.fn();
const lifecycle = vi.hoisted(() => ({ invoice: vi.fn(), subscription: vi.fn(), subscriptions: vi.fn(), charge: vi.fn() }));

vi.mock('@/lib/billing/stripe-checkout', () => ({
  getStripeClient: () => ({ webhooks: { constructEvent }, invoices: { retrieve: lifecycle.invoice },
    subscriptions: { retrieve: lifecycle.subscription, list: lifecycle.subscriptions }, charges: { retrieve: lifecycle.charge } }),
}));

vi.mock('@/lib/billing/subscription-events', () => ({
  activateFromCheckoutSession: vi.fn(),
  syncFromSubscription: vi.fn(),
}));

import { activateFromCheckoutSession, syncFromSubscription } from '@/lib/billing/subscription-events';

const ORIGINAL_SECRET = process.env.STRIPE_WEBHOOK_SECRET;

beforeEach(() => {
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
});

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
  else process.env.STRIPE_WEBHOOK_SECRET = ORIGINAL_SECRET;
  constructEvent.mockReset();
  vi.restoreAllMocks();
  resetKaizenTracesForTests();
});

function webhookRequest(body: string): NextRequest {
  return new NextRequest('http://localhost/api/billing/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': 't=1,v1=deadbeef' },
    body,
  });
}

describe('recovered purchase lifecycle callbacks', () => {
  it.each(['invoice.paid', 'invoice.payment_failed'])('reconciles current subscription for %s', async (type) => {
    constructEvent.mockReturnValue({ type, data: { object: { id: 'in_current' } } });
    lifecycle.invoice.mockResolvedValue({ parent: { subscription_details: { subscription: 'sub_current' } } });
    lifecycle.subscription.mockResolvedValue({ id: 'sub_current' });
    expect((await POST(webhookRequest('{}'))).status).toBe(200);
    expect(syncFromSubscription).toHaveBeenCalledWith({ id: 'sub_current' });
  });
  it.each(['charge.refunded', 'charge.dispute.created', 'charge.dispute.closed'])('routes %s through current recovered-purchase verification', async (type) => {
    constructEvent.mockReturnValue({ type, data: { object: type === 'charge.refunded' ? { object: 'charge', id: 'ch_fixture' } : { object: 'dispute', charge: 'ch_fixture' } } });
    lifecycle.charge.mockResolvedValue({ customer: 'cus_fixture' });
    lifecycle.subscriptions.mockResolvedValue({ has_more: false, data: [{ id: 'sub_current', metadata: { billing_relink_operation: 'fixture' } }, { id: 'sub_unbound', metadata: {} }] });
    expect((await POST(webhookRequest('{}'))).status).toBe(200);
    expect(syncFromSubscription).toHaveBeenCalledWith({ id: 'sub_current', metadata: { billing_relink_operation: 'fixture' } });
    expect(syncFromSubscription).not.toHaveBeenCalledWith({ id: 'sub_unbound', metadata: {} });
  });
  it('retries webhook delivery when a migration is incomplete', async () => {
    constructEvent.mockReturnValue({ type: 'customer.subscription.updated', data: { object: { id: 'sub_current' } } });
    vi.mocked(syncFromSubscription).mockRejectedValueOnce(new Error('billing_recovery_in_progress'));
    expect((await POST(webhookRequest('{}'))).status).toBe(500);
  });
});

// This route is on PUBLIC_API_EXACT — unauthenticated, so any internet caller
// can trigger both failure branches and read the response.
describe('POST /api/billing/webhook error leakage', () => {
  it('never returns signature-verification internals', async () => {
    const stripeMessage =
      'No signatures found matching the expected signature for payload (tolerance 300s, scheme v1, key sk_live_****ABCD)';
    constructEvent.mockImplementation(() => {
      throw new Error(stripeMessage);
    });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});

    const res = await POST(webhookRequest('{"id":"evt_1"}'));
    const raw = await res.text();

    expect(res.status).toBe(400);
    expect(JSON.parse(raw)).toEqual({ error: 'invalid_payload', code: 'invalid_payload' });
    for (const token of ['sk_live', 'tolerance', 'scheme v1', 'No signatures found']) {
      expect(raw).not.toContain(token);
    }

    // Raw detail is retained for operators only.
    expect(JSON.stringify(consoleError.mock.calls)).toContain('sk_live_****ABCD');
    expect(getKaizenTraces('billing').some((t) => t.observation === stripeMessage)).toBe(true);
  });

  it('never returns handler internals', async () => {
    const handlerMessage = 'Redis connection refused at 10.0.3.14:6379 for customer cus_live_secret';
    constructEvent.mockReturnValue({
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_test_1' } },
    });
    vi.mocked(activateFromCheckoutSession).mockRejectedValue(new Error(handlerMessage));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});

    const res = await POST(webhookRequest('{"id":"evt_2"}'));
    const raw = await res.text();

    expect(res.status).toBe(500);
    expect(JSON.parse(raw)).toEqual({
      error: 'webhook_handler_failed',
      code: 'webhook_handler_failed',
    });
    for (const token of ['10.0.3.14', 'cus_live_secret', 'Redis connection refused']) {
      expect(raw).not.toContain(token);
    }

    expect(JSON.stringify(consoleError.mock.calls)).toContain('10.0.3.14:6379');
    expect(getKaizenTraces('billing').some((t) => t.observation === handlerMessage)).toBe(true);
  });
});

// The two pre-flight rejections short-circuit before Stripe is ever called, so
// they never carried leaked text — but they are part of the same error contract
// and must return a stable `code` like every other branch.
describe('POST /api/billing/webhook error-code contract', () => {
  it('returns webhook_not_configured with a matching code', async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;

    const res = await POST(webhookRequest('{"id":"evt_3"}'));

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: 'webhook_not_configured',
      code: 'webhook_not_configured',
    });
    expect(constructEvent).not.toHaveBeenCalled();
  });

  it('returns missing_signature with a matching code', async () => {
    const req = new NextRequest('http://localhost/api/billing/webhook', {
      method: 'POST',
      body: '{"id":"evt_4"}',
    });

    const res = await POST(req);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'missing_signature',
      code: 'missing_signature',
    });
    expect(constructEvent).not.toHaveBeenCalled();
  });
});
