import { encode } from 'next-auth/jwt';
import type Stripe from 'stripe';
import { billingOwnerMetadata } from '@/lib/billing/account-binding';

export const billingIdentity = { accountId: 'google:buyer', email: 'buyer@example.com' };

export async function billingSessionCookie(email = billingIdentity.email, accountId = billingIdentity.accountId): Promise<string> {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('Set an isolated test NEXTAUTH_SECRET');
  const token = await encode({ secret, token: { sub: accountId.slice(7), email,
    provider: 'google', billingAccountId: accountId, billingEmailVerified: true } });
  const secure = process.env.NODE_ENV === 'production' || process.env.NEXTAUTH_URL?.startsWith('https://');
  return `${secure ? '__Secure-' : ''}next-auth.session-token=${token}`;
}

export function boundSession(email = billingIdentity.email, accountId = billingIdentity.accountId): Stripe.Checkout.Session {
  return {
    id: 'cs_bound', created: Math.floor(Date.now() / 1000), mode: 'subscription', livemode: false,
    payment_status: 'paid', status: 'complete', customer: 'cus_bound', subscription: 'sub_bound',
    client_reference_id: accountId,
    customer_details: { email: 'untrusted-contact@example.com' },
    metadata: { plan: 'pro', ...billingOwnerMetadata({ accountId, email }) },
  } as unknown as Stripe.Checkout.Session;
}

export function boundSubscription(email = billingIdentity.email, accountId = billingIdentity.accountId): Stripe.Subscription {
  return {
    id: 'sub_bound', customer: 'cus_bound', status: 'active', livemode: false,
    metadata: { plan: 'pro', ...billingOwnerMetadata({ accountId, email }) },
  } as unknown as Stripe.Subscription;
}
