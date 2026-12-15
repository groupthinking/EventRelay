import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetKaizenTracesForTests } from '../kaizen-trace';

const identity = { accountId: 'google:buyer', email: 'new@example.com' };

const createMock = vi.fn().mockResolvedValue({
  id: 'cs_test_mock',
  url: 'https://checkout.stripe.com/mock',
  payment_status: 'unpaid',
});

vi.mock('stripe', () => {
  class StripeMock {
    checkout = { sessions: { create: createMock, retrieve: vi.fn() } };
    webhooks = { constructEvent: vi.fn() };
  }
  return { default: StripeMock };
});

beforeEach(() => {
  resetKaizenTracesForTests();
  createMock.mockClear();
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_mock');
  vi.stubEnv('STRIPE_PRICE_PRO_MONTHLY', 'price_monthly_env');
  vi.stubEnv('STRIPE_PRICE_PRO_ANNUAL', 'price_annual_env');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', undefined);
  vi.stubEnv('NODE_ENV', 'test');
});

afterEach(() => vi.unstubAllEnvs());

describe('createProCheckoutSession', () => {
  it('creates subscription session with env price id', async () => {
    const { createProCheckoutSession } = await import('../stripe-checkout');
    const result = await createProCheckoutSession({
      annual: false,
      flow: 'acquisition',
      identity,
    });
    expect(result.sessionId).toBe('cs_test_mock');
    expect(createMock).toHaveBeenCalledOnce();
    const args = createMock.mock.calls[0][0];
    expect(args.mode).toBe('subscription');
    expect(args.line_items[0].price).toBe('price_monthly_env');
    expect(args.metadata.flow).toBe('acquisition');
    expect(args.metadata.lead_model).toBeTruthy();
    expect(args.client_reference_id).toBe(identity.accountId);
    expect(args.metadata.billing_account_id).toBe(identity.accountId);
    expect(args.metadata.billing_verified_email).toBe(identity.email);
    expect(args.metadata.billing_identity_version).toBe('2');
    expect(args.subscription_data.metadata.billing_account_id).toBe(identity.accountId);
    expect(args.subscription_data.metadata.billing_verified_email).toBe(identity.email);
    expect(args.subscription_data.metadata.billing_identity_version).toBe('2');
  });

  it('throws in production when monthly price id is missing', async () => {
    delete process.env.STRIPE_PRICE_PRO_MONTHLY;
    vi.stubEnv('NODE_ENV', 'production');
    const { createProCheckoutSession } = await import('../stripe-checkout');
    await expect(
      createProCheckoutSession({ annual: false, flow: 'acquisition', identity }),
    ).rejects.toThrow('STRIPE_PRICE_PRO_MONTHLY missing');
  });

  it('never falls back to dead EventRelay Pro $19/$180 price IDs', async () => {
    delete process.env.STRIPE_PRICE_PRO_MONTHLY;
    delete process.env.STRIPE_PRICE_PRO_ANNUAL;
    vi.stubEnv('NODE_ENV', 'test');
    const { createProCheckoutSession } = await import('../stripe-checkout');
    await createProCheckoutSession({ annual: false, flow: 'acquisition', identity });
    await createProCheckoutSession({ annual: true, flow: 'acquisition', identity });
    const prices = createMock.mock.calls.map((call) => call[0].line_items[0].price);
    expect(prices).toEqual([
      'price_1U9AbLAmTgsI2zgNEZD4Kwed',
      'price_1U9AbLAmTgsI2zgN0SM70JN9',
    ]);
    expect(prices).not.toContain('price_1Tos02AmTgsI2zgNWx7onroJ');
    expect(prices).not.toContain('price_1Tos0AAmTgsI2zgNSu5lwBv6');
  });

  it('sends production success and cancel URLs to https://uvai.io/pricing', async () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    vi.stubEnv('NODE_ENV', 'production');
    const { createProCheckoutSession } = await import('../stripe-checkout');
    await createProCheckoutSession({ annual: false, flow: 'acquisition', identity });
    const args = createMock.mock.calls[createMock.mock.calls.length - 1][0];
    expect(args.success_url).toBe(
      'https://uvai.io/pricing?checkout=success&session_id={CHECKOUT_SESSION_ID}',
    );
    expect(args.cancel_url).toBe('https://uvai.io/pricing?checkout=cancelled');
  });

  it('ignores NEXT_PUBLIC_APP_URL for production checkout URLs (fail-closed)', async () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://preview.example.com/';
    vi.stubEnv('NODE_ENV', 'production');
    const { createProCheckoutSession } = await import('../stripe-checkout');
    await createProCheckoutSession({ annual: true, flow: 'acquisition', identity });
    const args = createMock.mock.calls[createMock.mock.calls.length - 1][0];
    expect(args.success_url).toBe(
      'https://uvai.io/pricing?checkout=success&session_id={CHECKOUT_SESSION_ID}',
    );
    expect(args.cancel_url).toBe('https://uvai.io/pricing?checkout=cancelled');
  });

  it('uses env price id for annual renewal', async () => {
    const { createProCheckoutSession } = await import('../stripe-checkout');
    await createProCheckoutSession({
      annual: true,
      flow: 'renewal',
      customerId: 'cus_existing',
      identity,
    });
    const args = createMock.mock.calls[createMock.mock.calls.length - 1][0];
    expect(args.line_items[0].price).toBe('price_annual_env');
    expect(args.customer).toBe('cus_existing');
    expect(args.metadata.flow).toBe('renewal');
  });
});
