import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Legacy cookie codec, retained only for compatibility/security test fixtures.
 * A valid signature proves issuance, NOT mailbox ownership: checkout contact
 * emails were unverified. No production authorization path may trust or mint
 * these cookies; billing-context requires verified OAuth account claims.
 */

/**
 * Resolve the signing secret. We reuse existing server secrets so no new env var
 * is strictly required in production (Stripe billing already needs a webhook
 * secret). A dedicated `BILLING_COOKIE_SECRET` can be set to rotate independently.
 */
function getSigningSecret(): string | null {
  return (
    process.env.BILLING_COOKIE_SECRET?.trim() ||
    process.env.NEXTAUTH_SECRET?.trim() ||
    process.env.STRIPE_WEBHOOK_SECRET?.trim() ||
    null
  );
}

function b64url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function computeSignature(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

/**
 * Produce a signed cookie value for the given email. Returns `null` when no
 * signing secret is configured — callers must then decline to set the cookie
 * rather than fall back to an unsigned (forgeable) value.
 */
export function signBillingEmail(email: string): string | null {
  const secret = getSigningSecret();
  if (!secret) return null;
  const payload = b64url(email);
  const signature = computeSignature(payload, secret);
  return `${payload}.${signature}`;
}

/**
 * Verify a signed cookie value and return the embedded email, or `null` if the
 * value is missing, malformed, unsigned (legacy), or has an invalid signature.
 */
export function verifyBillingEmailCookie(value: string | undefined | null): string | null {
  if (!value) return null;
  const secret = getSigningSecret();
  if (!secret) return null;

  const separator = value.lastIndexOf('.');
  if (separator <= 0 || separator >= value.length - 1) return null;

  const payload = value.slice(0, separator);
  const providedSig = value.slice(separator + 1);
  const expectedSig = computeSignature(payload, secret);

  // Both signatures are base64url-encoded HMAC digests produced by
  // computeSignature, so a constant-time comparison of their ASCII bytes is
  // equivalent to comparing the decoded digest bytes (same charset, same length).
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const email = Buffer.from(payload, 'base64url').toString('utf8');
    return email.trim() ? email : null;
  } catch {
    return null;
  }
}
