import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getStripeClient } from '@/lib/billing/stripe-checkout';
import { activateFromCheckoutSession, syncFromSubscription } from '@/lib/billing/subscription-events';
import { kaizenObserve } from '@/lib/billing/kaizen-trace';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: 'webhook_not_configured', code: 'webhook_not_configured' },
      { status: 503 },
    );
  }

  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    return NextResponse.json(
      { error: 'missing_signature', code: 'missing_signature' },
      { status: 400 },
    );
  }

  let event: Stripe.Event;
  try {
    const stripe = getStripeClient();
    const raw = await req.text();
    event = stripe.webhooks.constructEvent(raw, signature, secret);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'invalid_payload';
    // Unauthenticated public route (PUBLIC_API_EXACT). Stripe signature errors
    // disclose verification internals — the tolerance window, the expected
    // signature scheme, and which check failed — which an unauthenticated
    // caller could use as an oracle to tune replay/timestamp attacks. The
    // signing secret is never echoed, so this is disclosure, not forgery
    // assistance; log server-side only.
    console.error('[billing] webhook signature verification failed:', message);
    kaizenObserve('billing', 'webhook_rejected', message, { fix: 'verify_stripe_signature' });
    return NextResponse.json(
      { error: 'invalid_payload', code: 'invalid_payload' },
      { status: 400 },
    );
  }

  kaizenObserve('billing', 'webhook_received', `Stripe event ${event.type}`);

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object as Stripe.Checkout.Session;
        await activateFromCheckoutSession(session);
        break;
      }
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription;
        await syncFromSubscription(sub);
        break;
      }
      case 'invoice.paid':
      case 'invoice.payment_failed': {
        const stripe = getStripeClient();
        const invoice = await stripe.invoices.retrieve((event.data.object as Stripe.Invoice).id);
        const subscription = invoice.parent?.subscription_details?.subscription;
        const subscriptionId = typeof subscription === 'string' ? subscription : subscription?.id;
        if (subscriptionId) await syncFromSubscription(await stripe.subscriptions.retrieve(subscriptionId));
        break;
      }
      case 'charge.refunded':
      case 'charge.dispute.created':
      case 'charge.dispute.closed': {
        const stripe = getStripeClient();
        const source = event.data.object as Stripe.Charge | Stripe.Dispute;
        const chargeId = source.object === 'charge' ? source.id : typeof source.charge === 'string' ? source.charge : source.charge.id;
        const charge = await stripe.charges.retrieve(chargeId);
        const customerId = typeof charge.customer === 'string' ? charge.customer : charge.customer?.id;
        if (customerId) {
          const subscriptions = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 });
          if (subscriptions.has_more) throw new Error('recovery_customer_inventory_incomplete');
          for (const subscription of subscriptions.data) {
            if (subscription.metadata.billing_relink_operation) await syncFromSubscription(subscription);
          }
        }
        break;
      }
      default:
        kaizenObserve('billing', 'webhook_ignored', `Unhandled type ${event.type}`);
    }
    return NextResponse.json({ received: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'webhook_handler_failed';
    // Unauthenticated public route (PUBLIC_API_EXACT) — handler failures can
    // surface Stripe SDK and datastore internals, so keep them server-side.
    console.error('[billing] webhook handler failed:', message);
    kaizenObserve('billing', 'webhook_error', message, { fix: 'inspect_handler' });
    return NextResponse.json(
      { error: 'webhook_handler_failed', code: 'webhook_handler_failed' },
      { status: 500 },
    );
  }
}
