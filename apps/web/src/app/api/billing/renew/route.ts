import { NextRequest, NextResponse } from 'next/server';
import { createProCheckoutSession } from '@/lib/billing/stripe-checkout';
import { resolveTrustedBillingIdentity } from '@/lib/billing/billing-context';
import { z } from 'zod';
import { purchaseState } from '@/lib/billing/purchase-guard';

const renewalSchema = z.object({ annual: z.boolean().optional() });
import { getEntitlement } from '@/lib/billing/entitlement-store';
import { kaizenObserve } from '@/lib/billing/kaizen-trace';

export async function POST(req: NextRequest) {
  let body: z.infer<typeof renewalSchema>;
  try {
    const parsed = renewalSchema.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ error: 'invalid_input', code: 'invalid_input' }, { status: 400 });
    body = parsed.data;
  } catch {
    return NextResponse.json({ error: 'invalid_json', code: 'invalid_json' }, { status: 400 });
  }

  const identity = await resolveTrustedBillingIdentity(req);
  if (!identity) {
    kaizenObserve('billing', 'renewal_rejected', 'Anonymous renewal attempt blocked', {
      decision: 'unauthenticated_renewal',
    });
    return NextResponse.json(
      { error: 'billing_identity_required', code: 'billing_identity_required' },
      { status: 401 },
    );
  }

  try {
    const state = await purchaseState(identity);
    if (state !== 'available') return NextResponse.json({ code: state, error: state }, { status: 409 });
  } catch (error) {
    console.error('[billing] renewal guard unavailable', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ code: 'billing_unavailable' }, { status: 503 });
  }

  const { email } = identity;
  const entitlement = await getEntitlement(email);
  const customerId = entitlement?.accountId === identity.accountId
    ? entitlement.stripeCustomerId : undefined;

  kaizenObserve('billing', 'renewal_start', 'Returning user renewal checkout requested', {
    decision: `annual=${Boolean(body.annual)} email=${email} customerId=${customerId ? 'stored' : 'none'}`,
  });

  try {
    const result = await createProCheckoutSession({
      annual: Boolean(body.annual),
      identity,
      customerId,
      flow: 'renewal',
    });

    kaizenObserve('billing', 'renewal_session', `Renewal session ${result.sessionId} ready`, {
      decision: 'redirect_to_stripe',
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'renewal_failed';
    // Keep Stripe account identifiers and partial API keys server-side.
    console.error('[billing] renewal failed:', message);
    kaizenObserve('billing', 'renewal_error', message, { fix: 'verify_stripe_env' });
    return NextResponse.json(
      { error: 'renewal_failed', code: 'renewal_failed' },
      { status: 500 },
    );
  }
}
