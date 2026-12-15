import { describe, it, expect, beforeEach, vi } from 'vitest';
import { entitlementFromCheckoutSession, entitlementFromSubscription, activateFromCheckoutSession, syncFromSubscription } from '../subscription-events';
import { getEntitlement, saveEntitlement } from '../entitlement-store';
import { linkCheckoutActivation } from '../checkout-session-store';
import { boundSession, boundSubscription, billingIdentity } from '@/test/billing-fixtures';

const stripe = vi.hoisted(() => ({ retrieve: vi.fn(), customersList: vi.fn() }));
vi.mock('../stripe-checkout', () => ({ getStripeClient: () => ({ subscriptions: { retrieve: stripe.retrieve }, customers: { list: stripe.customersList } }) }));
vi.mock('../entitlement-store', async (original) => ({ ...await original<typeof import('../entitlement-store')>(), getEntitlement: vi.fn(), saveEntitlement: vi.fn(async (record) => record) }));
vi.mock('../checkout-session-store', () => ({ linkCheckoutActivation: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getEntitlement).mockResolvedValue(null);
  stripe.retrieve.mockResolvedValue(boundSubscription());
});

describe('account-bound subscription fulfillment', () => {
  it('uses only server-bound ownership, not checkout contact email', async () => {
    const session = boundSession();
    expect(entitlementFromCheckoutSession(session)).toMatchObject(billingIdentity);
    expect(await activateFromCheckoutSession(session)).toMatchObject({ ...billingIdentity, plan: 'pro' });
    expect(saveEntitlement).toHaveBeenCalledWith(expect.objectContaining(billingIdentity), null);
    expect(linkCheckoutActivation).toHaveBeenCalledWith(session.id, expect.objectContaining(billingIdentity));
    expect(stripe.customersList).not.toHaveBeenCalled();
  });
  it.each(['paid', 'unpaid'] as const)('rejects legacy contact-owned checkout with payment %s', async (payment_status) => {
    const session = boundSession();
    session.metadata = { plan: 'pro', email: 'victim@example.com' };
    session.payment_status = payment_status;
    expect(await activateFromCheckoutSession(session)).toBeNull();
    expect(saveEntitlement).not.toHaveBeenCalled();
    expect(stripe.retrieve).not.toHaveBeenCalled();
  });
  it('does not treat complete-but-unpaid as payment', async () => {
    const session = { ...boundSession(), payment_status: 'unpaid' as const };
    expect(await activateFromCheckoutSession(session)).toBeNull();
    expect(saveEntitlement).not.toHaveBeenCalled();
  });
  it.each(['owner', 'customer', 'email', 'canceled'])('rejects current subscription mismatch: %s', async (mismatch) => {
    const sub = boundSubscription();
    if (mismatch === 'owner') sub.metadata.billing_account_id = 'google:other';
    if (mismatch === 'email') sub.metadata.billing_verified_email = 'other@example.com';
    if (mismatch === 'customer') sub.customer = 'cus_other';
    if (mismatch === 'canceled') sub.status = 'canceled';
    stripe.retrieve.mockResolvedValue(sub);
    expect(await activateFromCheckoutSession(boundSession())).toBeNull();
    expect(saveEntitlement).not.toHaveBeenCalled();
  });
  it('does not replace another account entitlement', async () => {
    vi.mocked(getEntitlement).mockResolvedValue({ ...entitlementFromSubscription(boundSubscription())!, accountId: 'google:other' });
    expect(await activateFromCheckoutSession(boundSession())).toBeNull();
    expect(saveEntitlement).not.toHaveBeenCalled();
  });
  it('does not reactivate a downgraded subscription by replay', async () => {
    vi.mocked(getEntitlement).mockResolvedValue({ ...entitlementFromSubscription(boundSubscription())!, plan: 'free', status: 'canceled' });
    expect(await activateFromCheckoutSession(boundSession())).toMatchObject({ plan: 'free' });
    expect(saveEntitlement).not.toHaveBeenCalled();
  });
  it('holds replacement subscriptions rather than overwriting purchase ownership', async () => {
    vi.mocked(getEntitlement).mockResolvedValue({ ...entitlementFromSubscription(boundSubscription())!, stripeSubscriptionId: 'sub_old', plan: 'free', status: 'canceled' });
    expect(await activateFromCheckoutSession(boundSession())).toBeNull();
    expect(saveEntitlement).not.toHaveBeenCalled();
  });
  it('ignores unbound subscription events even if their email matches', async () => {
    const sub = boundSubscription();
    sub.metadata = { email: billingIdentity.email, plan: 'pro' };
    expect(entitlementFromSubscription(sub)).toBeNull();
    expect(await syncFromSubscription(sub)).toBeNull();
    expect(stripe.retrieve).not.toHaveBeenCalled();
    expect(saveEntitlement).not.toHaveBeenCalled();
  });
  it('updates matching account/subscription from current Stripe state', async () => {
    const existing = entitlementFromSubscription(boundSubscription())!;
    vi.mocked(getEntitlement).mockResolvedValue(existing);
    stripe.retrieve.mockResolvedValue({ ...boundSubscription(), status: 'canceled' });
    expect(await syncFromSubscription(boundSubscription())).toMatchObject({ plan: 'free', status: 'canceled', accountId: billingIdentity.accountId });
  });
  it('does not let an old subscription event overwrite a replacement', async () => {
    vi.mocked(getEntitlement).mockResolvedValue({ ...entitlementFromSubscription(boundSubscription())!, stripeSubscriptionId: 'sub_replacement' });
    expect(await syncFromSubscription(boundSubscription())).toBeNull();
    expect(saveEntitlement).not.toHaveBeenCalled();
  });
  it('does not bootstrap paid access from subscription events alone', async () => {
    expect(await syncFromSubscription(boundSubscription())).toBeNull();
    expect(saveEntitlement).not.toHaveBeenCalled();
  });
});
