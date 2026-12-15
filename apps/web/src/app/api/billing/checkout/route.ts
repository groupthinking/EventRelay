import { NextRequest, NextResponse } from 'next/server';
import { createProCheckoutSession } from '@/lib/billing/stripe-checkout';
import { verifyTurnstileToken } from '@/lib/billing/turnstile';
import { kaizenObserve } from '@/lib/billing/kaizen-trace';
import { resolveTrustedBillingIdentity } from '@/lib/billing/billing-context';
import { z } from 'zod';
import { purchaseState } from '@/lib/billing/purchase-guard';

const checkoutSchema = z.object({
  annual: z.boolean().optional(),
  turnstileToken: z.string().max(2048).optional(),
});

export async function POST(req: NextRequest) {
  const identity = await resolveTrustedBillingIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: 'billing_identity_required', code: 'billing_identity_required' }, { status: 401 });
  }
  let body: z.infer<typeof checkoutSchema>;
  try {
    const parsed = checkoutSchema.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ error: 'invalid_input', code: 'invalid_input' }, { status: 400 });
    body = parsed.data;
  } catch {
    return NextResponse.json({ error: 'invalid_json', code: 'invalid_json' }, { status: 400 });
  }

  try {
    const state = await purchaseState(identity);
    if (state !== 'available') return NextResponse.json({ code: state, error: state }, { status: 409 });
  } catch (error) {
    console.error('[billing] purchase guard unavailable', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ code: 'billing_unavailable' }, { status: 503 });
  }

  const turnstile = await verifyTurnstileToken(
    body.turnstileToken ?? '',
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim(),
  );

  if (!turnstile.ok) {
    kaizenObserve('billing', 'acquisition_blocked', 'Turnstile rejected acquisition checkout', {
      decision: turnstile.error ?? 'unknown',
    });
    // `turnstile.error` is always one of our own literals (`turnstile_not_configured`,
    // `turnstile_token_missing`, `siteverify_http_<status>`, `turnstile_verification_failed`,
    // `turnstile_verification_unavailable`)
    // — never Cloudflare response text — so it is safe to return. It is kept verbatim
    // for client compatibility; `code` is the stable machine-readable key, and the
    // fallback covers the `ok: false` shape that carries no `error`.
    return NextResponse.json(
      { error: turnstile.error ?? 'turnstile_rejected', code: 'turnstile_rejected' },
      { status: 403 },
    );
  }

  kaizenObserve('billing', 'acquisition_allowed', 'Turnstile passed for new Pro checkout');

  try {
    const result = await createProCheckoutSession({
      annual: Boolean(body.annual),
      identity,
      flow: 'acquisition',
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'checkout_failed';
    // Keep provider internals server-side even for authenticated callers.
    console.error('[billing] checkout failed:', message);
    kaizenObserve('billing', 'checkout_error', message, { fix: 'verify_stripe_env' });
    return NextResponse.json(
      { error: 'checkout_failed', code: 'checkout_failed' },
      { status: 500 },
    );
  }
}
