import { getNextAuthJwtFromRequest } from '@/lib/auth-jwt';
import { getEntitlement, normalizeBillingEmail } from './entitlement-store';

export const BILLING_EMAIL_COOKIE = 'er_billing_email';

export type BillingIdentity = { accountId: string; email: string };

export async function resolveTrustedBillingIdentity(request: Request): Promise<BillingIdentity | null> {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret?.trim()) return null;
  try {
    const token = await getNextAuthJwtFromRequest(request, secret);
    if (token?.billingEmailVerified !== true ||
        typeof token.billingAccountId !== 'string' ||
        !/^google:[A-Za-z0-9_-]{1,200}$/.test(token.billingAccountId) ||
        typeof token.email !== 'string' || !token.email.trim()) return null;
    return { accountId: token.billingAccountId, email: normalizeBillingEmail(token.email) };
  } catch (error) {
    console.warn('[billing] session verification failed', error instanceof Error ? error.name : 'unknown');
    return null;
  }
}

export async function resolveFreshBillingIdentity(request: Request): Promise<(BillingIdentity & { oauthVerifiedAt: number }) | null> {
  const identity = await resolveTrustedBillingIdentity(request);
  if (!identity) return null;
  const token = await getNextAuthJwtFromRequest(request, process.env.NEXTAUTH_SECRET!);
  const verifiedAt = token?.billingOAuthVerifiedAt;
  if (typeof verifiedAt !== 'number' || !Number.isSafeInteger(verifiedAt) ||
      verifiedAt > Date.now() || Date.now() - verifiedAt > 10 * 60 * 1000) return null;
  return { ...identity, oauthVerifiedAt: verifiedAt };
}

/** Email is a lookup key, never ownership proof. Legacy guest cookies are ignored. */
export async function resolveTrustedBillingEmail(request: Request): Promise<string | null> {
  const identity = await resolveTrustedBillingIdentity(request);
  if (!identity) return null;
  const entitlement = await getEntitlement(identity.email);
  if (entitlement && entitlement.accountId !== identity.accountId) return null;
  return identity.email;
}
