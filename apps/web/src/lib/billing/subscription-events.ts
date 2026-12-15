import type Stripe from 'stripe';
import { GROK_BILLING_LEAD_MODEL } from './grok-lead';
import type { EntitlementRecord } from './entitlement-store';
import { getEntitlement, saveEntitlement } from './entitlement-store';
import { linkCheckoutActivation } from './checkout-session-store';
import { kaizenObserve } from './kaizen-trace';
import { getStripeClient } from './stripe-checkout';
import { billingOwner, checkoutOwner } from './account-binding';
import { deferRelinkingSubscription } from './recovery-store';
import { recoveredSubscriptionPaid } from './recovered-subscription';

export function entitlementFromCheckoutSession(session: Stripe.Checkout.Session): EntitlementRecord | null {
  const owner = checkoutOwner(session);
  if (!owner || session.metadata?.plan !== 'pro' || session.mode !== 'subscription' ||
      session.payment_status !== 'paid' || session.status !== 'complete') return null;
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
  const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
  if (!customerId || !subscriptionId) return null;
  return {
    ...owner,
    plan: 'pro',
    status: 'active',
    stripeCustomerId: customerId,
    stripeSubscriptionId: subscriptionId,
    leadModel: session.metadata?.lead_model ?? GROK_BILLING_LEAD_MODEL,
    updatedAt: new Date().toISOString(),
  };
}

export function entitlementFromSubscription(sub: Stripe.Subscription): EntitlementRecord | null {
  const owner = billingOwner(sub.metadata);
  if (!owner || sub.metadata?.plan !== 'pro') return null;
  const active = sub.status === 'active' || sub.status === 'trialing';
  return {
    ...owner,
    plan: active ? 'pro' : 'free',
    status: active ? sub.status as 'active' | 'trialing' : sub.status === 'canceled' ? 'canceled' : 'inactive',
    stripeCustomerId: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    stripeSubscriptionId: sub.id,
    leadModel: sub.metadata?.lead_model ?? GROK_BILLING_LEAD_MODEL,
    updatedAt: new Date().toISOString(),
  };
}

export async function activateFromCheckoutSession(session: Stripe.Checkout.Session): Promise<EntitlementRecord | null> {
  const record = entitlementFromCheckoutSession(session);
  if (!record?.stripeSubscriptionId) return null;
  await deferRelinkingSubscription(record.stripeSubscriptionId);
  const existing = await getEntitlement(record.email);
  // Fetch current state after the CAS snapshot so a racing cancellation invalidates this write.
  const sub = await getStripeClient().subscriptions.retrieve(record.stripeSubscriptionId);
  const current = entitlementFromSubscription(sub);
  if (!current || current.accountId !== record.accountId || current.email !== record.email ||
      current.stripeCustomerId !== record.stripeCustomerId || current.plan !== 'pro') return null;

  if (existing && (existing.accountId !== record.accountId ||
      existing.stripeSubscriptionId && existing.stripeSubscriptionId !== record.stripeSubscriptionId)) return null;
  if (existing?.stripeSubscriptionId === record.stripeSubscriptionId && existing.plan !== 'pro') return existing;
  const saved = await saveEntitlement(current, existing);
  if (session.id) await linkCheckoutActivation(session.id, saved);
  kaizenObserve('billing', 'pro_activated', `Pro activated for account ${saved.accountId}`);
  return saved;
}

export async function syncFromSubscription(sub: Stripe.Subscription): Promise<EntitlementRecord | null> {
  await deferRelinkingSubscription(sub.id);
  // Never recover ownership from contact email, including customer expansion/search.
  const owner = billingOwner(sub.metadata);
  if (!owner) return null;
  const existing = await getEntitlement(owner.email);
  const latest = await getStripeClient().subscriptions.retrieve(sub.id);
  const record = entitlementFromSubscription(latest);
  if (!record || record.email !== owner.email || record.accountId !== owner.accountId) return null;
  // Subscription events update only a previously fulfilled, account-bound purchase.
  if (!existing || existing.accountId !== record.accountId || existing.stripeSubscriptionId !== record.stripeSubscriptionId ||
      existing.stripeCustomerId !== record.stripeCustomerId) return null;
  if (record.plan === 'pro' && !await recoveredSubscriptionPaid(getStripeClient(), latest)) {
    record.plan = 'free';
    record.status = 'inactive';
  }
  const saved = await saveEntitlement(record, existing);
  kaizenObserve('billing', 'subscription_synced', `Synced account ${saved.accountId} plan=${saved.plan}`);
  return saved;
}
