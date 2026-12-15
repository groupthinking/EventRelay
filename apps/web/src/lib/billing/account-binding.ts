import type Stripe from 'stripe';
import type { BillingIdentity } from './billing-context';
import { normalizeBillingEmail } from './entitlement-store';

export function billingOwnerMetadata(identity: BillingIdentity): Record<string, string> {
  if (!/^google:[A-Za-z0-9_-]{1,200}$/.test(identity.accountId) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email) || identity.email.length > 254) {
    throw new Error('Invalid verified billing identity');
  }
  return {
    billing_identity_version: '2',
    billing_account_id: identity.accountId,
    billing_verified_email: normalizeBillingEmail(identity.email),
  };
}

export function billingOwner(metadata: Stripe.Metadata | null | undefined): BillingIdentity | null {
  if (metadata?.billing_identity_version !== '2') return null;
  const accountId = metadata.billing_account_id;
  const email = metadata.billing_verified_email;
  if (typeof accountId !== 'string' || !/^google:[A-Za-z0-9_-]{1,200}$/.test(accountId) ||
      typeof email !== 'string' || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { accountId, email: normalizeBillingEmail(email) };
}

export function checkoutOwner(session: Stripe.Checkout.Session): BillingIdentity | null {
  const owner = billingOwner(session.metadata);
  return owner && session.client_reference_id === owner.accountId ? owner : null;
}
