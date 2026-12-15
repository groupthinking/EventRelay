import { beforeEach, describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';
import { recoveredSubscriptionPaid } from '../recovered-subscription';
import { boundSubscription, billingIdentity } from '@/test/billing-fixtures';
const fixtures = vi.hoisted(() => ({ get: vi.fn(), snapshot: vi.fn(), account: vi.fn() }));
vi.mock('../recovery-store', async (original) => ({ ...await original<typeof import('../recovery-store')>(), recoveryRedis: async () => ({ get: fixtures.get }) }));
vi.mock('../relink-stripe', () => ({ stripeRelinkProvider: () => ({ snapshot: fixtures.snapshot, account: fixtures.account }) }));
const operationId = '11111111-1111-4111-8111-111111111111';
const sub = (): Stripe.Subscription => ({ ...boundSubscription(), metadata: { ...boundSubscription().metadata, billing_relink_operation: operationId } });
const snapshot = () => ({
  subscriptionId: 'sub_bound', customerId: 'cus_bound', livemode: false, customerDeleted: false,
  status: 'active', metadata: sub().metadata, schedule: null, itemCount: 1, quantity: 1,
  price: 'price_fixture', product: 'prod_fixture', currency: 'usd', periodEnd: 2_000_000_000,
  otherSubscriptions: [], payment: { kind: 'paid', invoice: 'in_fixture', charge: 'ch_fixture', amount: 3900, currency: 'usd', refunded: false, disputed: false },
});
const stripe = {} as Stripe;
beforeEach(() => {
  vi.clearAllMocks();
  fixtures.get.mockResolvedValue({ stage: 'reconciled', manifest: {
    operationId, identity: billingIdentity, target: { stripeAccount: 'acct_fixture', livemode: false },
    purchase: { subscriptionId: 'sub_bound', customerId: 'cus_bound', price: 'price_fixture', product: 'prod_fixture', currency: 'usd' }, evidence: {},
  } });
  fixtures.snapshot.mockResolvedValue(snapshot());
  fixtures.account.mockResolvedValue('acct_fixture');
});
describe('recovered subscription payment re-verification', () => {
  it('accepts current paid renewals for the exact recovered owner and purchase', async () => {
    expect(await recoveredSubscriptionPaid(stripe, sub())).toBe(true);
  });
  it.each(['refund', 'dispute', 'unpaid', 'account', 'owner', 'subscription', 'mode', 'product'])('denies changed %s evidence', async (change) => {
    const current = snapshot();
    if (change === 'refund') current.payment.refunded = true;
    if (change === 'dispute') current.payment.disputed = true;
    if (change === 'unpaid') current.payment.kind = 'unverified';
    if (change === 'account') fixtures.account.mockResolvedValue('acct_foreign');
    if (change === 'owner') current.metadata.billing_account_id = 'google:foreign';
    if (change === 'subscription') current.subscriptionId = 'sub_foreign';
    if (change === 'mode') current.livemode = true;
    if (change === 'product') current.product = 'prod_foreign';
    fixtures.snapshot.mockResolvedValue(current);
    expect(await recoveredSubscriptionPaid(stripe, sub())).toBe(false);
  });
  it('does not honor a dangling or unfinished operation reference', async () => {
    fixtures.get.mockResolvedValue(null);
    expect(await recoveredSubscriptionPaid(stripe, sub())).toBe(false);
    fixtures.get.mockResolvedValue({ stage: 'reserved' });
    expect(await recoveredSubscriptionPaid(stripe, sub())).toBe(false);
  });
  it('preserves existing non-recovery billing behavior without extra provider calls', async () => {
    expect(await recoveredSubscriptionPaid(stripe, boundSubscription())).toBe(true);
    expect(fixtures.account).not.toHaveBeenCalled();
  });
});
