import { NextResponse } from 'next/server';
import { BILLING_EMAIL_COOKIE, resolveTrustedBillingIdentity } from './billing-context';
import { getEntitlement } from './entitlement-store';
import { getCheckoutSession } from './stripe-checkout';
import { activateFromCheckoutSession } from './subscription-events';
import { checkoutOwner } from './account-binding';
import { CHECKOUT_ACTIVATION_TTL_SECONDS } from './checkout-session-store';

type ProFeatureLabel = 'Workspace ZIP exports' | 'Refinery dataset access';
type ProAccessGranted = { ok: true; signedBillingEmail?: never };
type ProAccessBlocked = { ok: false; response: NextResponse };

export function applyVerifiedBillingCookie(response: NextResponse, _signedBillingEmail?: string): void {
  response.cookies.delete(BILLING_EMAIL_COOKIE);
}

export async function requireProFeatureAccess(
  request: Request,
  input: {
    featureKey: 'workspace_export' | 'refinery_dataset';
    featureLabel: ProFeatureLabel;
    sessionId?: string | null;
  },
): Promise<ProAccessGranted | ProAccessBlocked> {
  const identity = await resolveTrustedBillingIdentity(request);
  if (!identity) {
    return { ok: false, response: NextResponse.json({
      error: 'Sign in to verify your billing account.', code: 'billing_identity_required',
      checkoutUrl: '/login?callbackUrl=%2Fpricing',
    }, { status: 401 }) };
  }
  const entitlement = await getEntitlement(identity.email);
  if (entitlement?.accountId === identity.accountId && entitlement.plan === 'pro' &&
      ['active', 'trialing'].includes(entitlement.status)) return { ok: true };

  try {
    if (input.sessionId && /^cs_[A-Za-z0-9_]{1,252}$/.test(input.sessionId)) {
      const session = await getCheckoutSession(input.sessionId);
      const owner = checkoutOwner(session);
      const age = Date.now() - session.created * 1000;
      if (owner?.accountId === identity.accountId && owner.email === identity.email &&
          Number.isFinite(age) && age >= 0 && age <= CHECKOUT_ACTIVATION_TTL_SECONDS * 1000) {
        const verified = await activateFromCheckoutSession(session);
        if (verified?.accountId === identity.accountId && verified.plan === 'pro' &&
            ['active', 'trialing'].includes(verified.status)) return { ok: true };
      }
    }
  } catch (error) {
    console.error(`[billing] ${input.featureKey} verification failed:`, error instanceof Error ? error.message : 'unknown');
  }
  // Acquisition stays on the canonical route so every checkout has identity + Turnstile checks.
  return { ok: false, response: NextResponse.json({
    error: `${input.featureLabel} requires Pro. Upgrade to continue.`,
    code: 'payment_required', upgradeRequired: true, plan: 'free',
    checkoutUrl: '/pricing', retryable: true, verificationUrl: '/api/billing/activate',
  }, { status: 402 }) };
}
