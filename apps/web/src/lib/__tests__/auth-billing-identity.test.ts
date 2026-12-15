import { describe, it, expect } from 'vitest';
import { authOptions } from '../auth';

describe('OAuth billing identity claims', () => {
  const jwt = authOptions.callbacks!.jwt!;
  const signIn = authOptions.callbacks!.signIn!;
  const callback = {
    token: { sub: 'buyer', email: 'buyer@example.com' },
    user: { id: 'buyer', email: 'buyer@example.com' },
    account: { provider: 'google', type: 'oauth' as const, providerAccountId: 'buyer' },
    profile: { sub: 'buyer', email: 'buyer@example.com', email_verified: true },
  };
  it('mints the immutable account claim only from verified provider data', async () => {
    expect(await jwt(structuredClone(callback))).toMatchObject({ billingAccountId: 'google:buyer', billingEmailVerified: true });
  });
  it.each([false, undefined])('rejects unverified Google mailbox (%s)', async (email_verified) => {
    const args = { ...structuredClone(callback), profile: { ...callback.profile, email_verified } };
    expect(await signIn(args)).toBe(false);
    expect(await jwt(args)).not.toHaveProperty('billingAccountId');
  });
  it('does not accept identity data supplied via session.update', async () => {
    const token = await jwt({ token: { sub: 'buyer' }, trigger: 'update', session: { billingAccountId: 'google:victim', billingEmailVerified: true, email: 'victim@example.com' } } as Parameters<typeof jwt>[0]);
    expect(token).not.toHaveProperty('billingAccountId');
    expect(token).not.toHaveProperty('billingEmailVerified');
  });
  it('does not mark mismatched provider subject as verified', async () => {
    const token = await jwt({ ...structuredClone(callback), profile: { ...callback.profile, sub: 'someone-else' } });
    expect(token).not.toHaveProperty('billingAccountId');
  });
  it('stamps only OAuth callbacks, not rolling JWT refreshes or client updates', async () => {
    const fresh = await jwt(structuredClone(callback));
    expect(fresh.billingOAuthVerifiedAt).toEqual(expect.any(Number));
    const refreshed = await jwt({ token: fresh, trigger: 'update', session: { billingOAuthVerifiedAt: Date.now() + 60_000 } } as Parameters<typeof jwt>[0]);
    expect(refreshed.billingOAuthVerifiedAt).toBe(fresh.billingOAuthVerifiedAt);
    const forged = await jwt({ token: {}, trigger: 'update', session: { billingOAuthVerifiedAt: Date.now() } } as Parameters<typeof jwt>[0]);
    expect(forged).not.toHaveProperty('billingOAuthVerifiedAt');
  });
  it('does not upgrade legacy sessions during refresh', async () => {
    const token = await jwt({ token: { sub: 'buyer', email: 'buyer@example.com' } } as Parameters<typeof jwt>[0]);
    expect(token).not.toHaveProperty('billingAccountId');
  });
});
