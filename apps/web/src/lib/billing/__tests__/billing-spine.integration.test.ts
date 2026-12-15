import { describe, it, expect, beforeEach, vi } from 'vitest';
import { activateFromCheckoutSession } from '../subscription-events';
import { getEntitlement, resetEntitlementStoreForTests } from '../entitlement-store';
import { getCheckoutActivation, resetCheckoutSessionStoreForTests } from '../checkout-session-store';
import { boundSession, boundSubscription, billingIdentity } from '@/test/billing-fixtures';

vi.mock('../upstash-client', () => ({ createUpstashRedisClient: vi.fn().mockResolvedValue(null) }));
vi.mock('../entitlement-file-store', () => ({ readEntitlementFromFile: vi.fn().mockResolvedValue(null), writeEntitlementToFile: vi.fn(), resetEntitlementFileStoreForTests: vi.fn() }));
vi.mock('../stripe-checkout', () => ({ getStripeClient: () => ({ subscriptions: { retrieve: async () => boundSubscription() } }) }));

beforeEach(() => { resetEntitlementStoreForTests(); resetCheckoutSessionStoreForTests(); });
describe('bound billing spine', () => {
  it('persists account ownership through paid checkout and activation link', async () => {
    expect(await activateFromCheckoutSession(boundSession())).toMatchObject({ ...billingIdentity, plan: 'pro' });
    expect(await getEntitlement(billingIdentity.email)).toMatchObject({ ...billingIdentity, plan: 'pro' });
    expect(await getCheckoutActivation('cs_bound')).toMatchObject({ ...billingIdentity, plan: 'pro' });
  });
  it('does not write entitlements or links for unpaid checkout', async () => {
    expect(await activateFromCheckoutSession({ ...boundSession(), payment_status: 'unpaid' })).toBeNull();
    expect(await getEntitlement(billingIdentity.email)).toBeNull();
    expect(await getCheckoutActivation('cs_bound')).toBeNull();
  });
});
