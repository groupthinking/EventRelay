import type Stripe from 'stripe';
import { recoveryKey, recoveryRedis } from './recovery-store';
import type { RelinkJournal } from './relink-journal';
import { classifyPurchase } from './relink-manifest';
import { stripeRelinkProvider } from './relink-stripe';
import { billingOwner } from './account-binding';

export async function recoveredSubscriptionPaid(stripe: Stripe, sub: Stripe.Subscription): Promise<boolean> {
  const operationId = sub.metadata.billing_relink_operation;
  if (!operationId) return true;
  if (!/^[a-f0-9-]{36}$/.test(operationId)) return false;
  const redis = await recoveryRedis();
  const journal = await redis.get<RelinkJournal>(recoveryKey('operation', operationId));
  if (!journal || journal.stage !== 'reconciled') return false;
  const m = journal.manifest;
  const provider = stripeRelinkProvider(stripe);
  if (await provider.account() !== m.target.stripeAccount) return false;
  const current = await provider.snapshot(sub.id);
  const owner = billingOwner(current.metadata);
  if (current.subscriptionId !== m.purchase.subscriptionId || current.customerId !== m.purchase.customerId ||
      current.metadata.billing_relink_operation !== m.operationId || owner?.accountId !== m.identity.accountId || owner.email !== m.identity.email) return false;
  return classifyPurchase(current, {
    target: m.target,
    products: [{ price: m.purchase.price, product: m.purchase.product, currency: m.purchase.currency }],
  }, m.evidence.exceptionRef).classification === 'PASS';
}
