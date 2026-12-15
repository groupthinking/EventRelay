import type { BillingIdentity } from './billing-context';
import { getEntitlement } from './entitlement-store';
import { getPendingRecovery, hasRecoveryReservation } from './recovery-store';

export type PurchaseState = 'available' | 'already_subscribed' | 'recovery_required' | 'review_pending';

export async function purchaseState(identity: BillingIdentity): Promise<PurchaseState> {
  // Pending requests survive receipt expiry. Expiry is not permission to charge again.
  if (await getPendingRecovery(identity.accountId)) return 'review_pending';
  const record = await getEntitlement(identity.email);
  if (await hasRecoveryReservation(identity)) return 'review_pending';
  if (!record) return 'available';
  if (record.accountId !== identity.accountId) return 'recovery_required';
  if (record.plan === 'pro' && ['active', 'trialing'].includes(record.status)) return 'already_subscribed';
  // Existing purchases require review rather than another subscription, including past-due ones.
  if (record.stripeSubscriptionId || record.stripeCustomerId) return 'recovery_required';
  return 'available';
}
