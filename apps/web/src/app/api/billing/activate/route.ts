import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCheckoutSession } from '@/lib/billing/stripe-checkout';
import { CHECKOUT_ACTIVATION_TTL_SECONDS } from '@/lib/billing/checkout-session-store';
import { activateFromCheckoutSession } from '@/lib/billing/subscription-events';
import { BILLING_EMAIL_COOKIE, resolveTrustedBillingIdentity } from '@/lib/billing/billing-context';
import { checkoutOwner } from '@/lib/billing/account-binding';
import { kaizenObserve } from '@/lib/billing/kaizen-trace';

const activationSchema = z.object({ sessionId: z.string().trim().min(1).max(255).regex(/^cs_[A-Za-z0-9_]+$/) });

export async function POST(req: NextRequest) {
  const identity = await resolveTrustedBillingIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: 'billing_identity_required', code: 'billing_identity_required' }, { status: 401 });
  }
  let sessionId: string;
  try {
    const parsed = activationSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'session_id_required', code: 'session_id_required' }, { status: 400 });
    }
    sessionId = parsed.data.sessionId;
  } catch {
    return NextResponse.json({ error: 'invalid_json', code: 'invalid_json' }, { status: 400 });
  }

  try {
    // Legacy cached activation links are not identity or payment evidence.
    const session = await getCheckoutSession(sessionId);
    const owner = checkoutOwner(session);
    if (!owner || owner.accountId !== identity.accountId || owner.email !== identity.email) {
      return NextResponse.json({ error: 'checkout_owner_mismatch', code: 'checkout_owner_mismatch' }, { status: 403 });
    }
    const age = Date.now() - session.created * 1000;
    const entitlement = Number.isFinite(age) && age >= 0 && age <= CHECKOUT_ACTIVATION_TTL_SECONDS * 1000
      ? await activateFromCheckoutSession(session) : null;
    if (!entitlement || entitlement.accountId !== identity.accountId ||
        entitlement.plan !== 'pro' || !['active', 'trialing'].includes(entitlement.status)) {
      return NextResponse.json({ error: 'not_eligible', code: 'not_eligible', sessionId }, { status: 402 });
    }

    const response = NextResponse.json({
      plan: entitlement.plan,
      status: entitlement.status,
      email: entitlement.email,
      features: { unlimitedChat: true, agentDispatch: true, apiAccess: true, leadModel: entitlement.leadModel },
    });
    response.cookies.delete(BILLING_EMAIL_COOKIE);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'activation_failed';
    console.error('[billing] activation failed:', message);
    kaizenObserve('billing', 'activate_error', message, { fix: 'inspect_stripe_checkout_session' });
    return NextResponse.json({ error: 'activation_failed', code: 'activation_failed' }, { status: 500 });
  }
}
