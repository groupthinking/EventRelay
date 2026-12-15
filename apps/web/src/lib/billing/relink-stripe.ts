import type Stripe from 'stripe';
import { hashObject, type PurchaseSnapshot } from './relink-manifest';

const objectId = (value: string | { id: string } | null | undefined) => typeof value === 'string' ? value : value?.id ?? null;

export interface RelinkProvider {
  account(): Promise<string>;
  snapshot(subscriptionId: string): Promise<PurchaseSnapshot>;
  updateMetadata(subscriptionId: string, metadata: Record<string, string>, idempotencyKey: string): Promise<void>;
}

export function stripeRelinkProvider(stripe: Stripe): RelinkProvider {
  return {
    async account() { return (await stripe.accounts.retrieveCurrent()).id; },
    async snapshot(subscriptionId) {
      const sub = await stripe.subscriptions.retrieve(subscriptionId);
      const customerId = objectId(sub.customer)!;
      const customer = await stripe.customers.retrieve(customerId);
      // More than one subscription, even a canceled historical one, needs separate review.
      const siblings = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 2 });
      const item = sub.items.data[0];
      const invoiceId = objectId(sub.latest_invoice);
      const payment: PurchaseSnapshot['payment'] = {
        kind: 'unverified', invoice: invoiceId, charge: null, amount: 0,
        currency: sub.currency, refunded: false, disputed: false,
      };
      if (invoiceId) {
        const invoice = await stripe.invoices.retrieve(invoiceId);
        const line = invoice.lines.data[0];
        const samePurchase = objectId(invoice.customer) === customerId &&
          objectId(invoice.parent?.subscription_details?.subscription) === sub.id &&
          invoice.currency === sub.currency && invoice.livemode === sub.livemode &&
          !invoice.lines.has_more && invoice.lines.data.length === 1 && line?.quantity === 1 &&
          objectId(line.pricing?.price_details?.price) === item?.price.id &&
          line.parent?.subscription_item_details?.subscription === sub.id &&
          line.parent.subscription_item_details.proration === false && line.period.end === item?.current_period_end;
        if (samePurchase && invoice.status === 'paid' && invoice.amount_remaining === 0) {
          payment.amount = invoice.total;
          if (invoice.total === 0 && invoice.amount_paid === 0) payment.kind = sub.status === 'trialing' ? 'trial' : 'zero';
          if (invoice.total > 0 && invoice.amount_paid === invoice.total) {
            const payments = await stripe.invoicePayments.list({ invoice: invoiceId, status: 'paid', limit: 2 });
            const paid = payments.data[0];
            if (!payments.has_more && payments.data.length === 1 && paid && paid.livemode === sub.livemode &&
                paid.amount_paid === invoice.total && paid.currency === invoice.currency && objectId(paid.invoice) === invoiceId) {
              let chargeId = objectId(paid.payment.charge);
              if (paid.payment.type === 'payment_intent' && paid.payment.payment_intent) {
                const intent = await stripe.paymentIntents.retrieve(objectId(paid.payment.payment_intent)!);
                if (intent.status === 'succeeded' && intent.amount_received >= invoice.total &&
                    intent.currency === invoice.currency && objectId(intent.customer) === customerId && intent.livemode === sub.livemode) {
                  chargeId = objectId(intent.latest_charge);
                }
              }
              if (chargeId) {
                const charge = await stripe.charges.retrieve(chargeId);
                payment.charge = charge.id;
                payment.refunded = charge.refunded || charge.amount_refunded > 0;
                payment.disputed = charge.disputed;
                if (charge.paid && charge.captured && charge.amount_captured >= invoice.total &&
                    charge.currency === invoice.currency && charge.livemode === sub.livemode && objectId(charge.customer) === customerId) payment.kind = 'paid';
              }
            }
          }
        }
      } else if (sub.status === 'trialing' && sub.trial_end && sub.trial_end > Date.now() / 1000) {
        payment.kind = 'trial';
      }
      return {
        subscriptionId: sub.id, customerId, livemode: sub.livemode,
        customerDeleted: Boolean(customer.deleted), customerMetadata: customer.deleted ? {} : customer.metadata,
        status: sub.status, metadata: { ...sub.metadata }, schedule: objectId(sub.schedule),
        price: item?.price.id ?? 'missing', product: objectId(item?.price.product) ?? 'missing',
        currency: item?.price.currency ?? sub.currency, quantity: item?.quantity ?? 0,
        periodEnd: item?.current_period_end ?? 0, itemCount: sub.items.has_more ? 2 : sub.items.data.length,
        otherSubscriptions: siblings.data.filter((sibling) => sibling.id !== sub.id).map((sibling) => sibling.id),
        termsHash: hashObject({
          items: sub.items.data, currency: sub.currency, status: sub.status,
          cancelAtPeriodEnd: sub.cancel_at_period_end, cancelAt: sub.cancel_at,
          anchor: sub.billing_cycle_anchor, paymentMethod: sub.default_payment_method,
          discounts: sub.discounts, collection: sub.collection_method, pause: sub.pause_collection,
          trialEnd: sub.trial_end, trialStart: sub.trial_start, schedule: sub.schedule,
        }),
        payment,
      };
    },
    async updateMetadata(subscriptionId, metadata, idempotencyKey) {
      // Intentionally the only mutation this adapter exposes; it cannot create billing objects.
      await stripe.subscriptions.update(subscriptionId, { metadata }, { idempotencyKey, maxNetworkRetries: 0, timeout: 20_000 });
    },
  };
}
