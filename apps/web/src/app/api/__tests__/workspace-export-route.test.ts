import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/workspace/export/route';
import { requireProFeatureAccess } from '@/lib/billing/pro-feature-gate';
import { resolveTrustedBillingIdentity } from '@/lib/billing/billing-context';
import { getEntitlement } from '@/lib/billing/entitlement-store';
import { activateFromCheckoutSession } from '@/lib/billing/subscription-events';
import { getCheckoutSession } from '@/lib/billing/stripe-checkout';
import { getCheckoutActivation } from '@/lib/billing/checkout-session-store';
import { billingIdentity, boundSession } from '@/test/billing-fixtures';

vi.mock('@/lib/billing/billing-context', () => ({ BILLING_EMAIL_COOKIE: 'er_billing_email', resolveTrustedBillingIdentity: vi.fn() }));
vi.mock('@/lib/billing/entitlement-store', async (original) => ({ ...await original<typeof import('@/lib/billing/entitlement-store')>(), getEntitlement: vi.fn() }));
vi.mock('@/lib/billing/stripe-checkout', () => ({ getCheckoutSession: vi.fn() }));
vi.mock('@/lib/billing/checkout-session-store', () => ({ CHECKOUT_ACTIVATION_TTL_SECONDS: 86400, getCheckoutActivation: vi.fn() }));
vi.mock('@/lib/billing/subscription-events', () => ({ activateFromCheckoutSession: vi.fn() }));
const entitlement = { ...billingIdentity, plan: 'pro' as const, status: 'active' as const, leadModel: 'test', updatedAt: new Date().toISOString() };
const request = (sessionId?: string) => new Request('http://localhost/api/workspace/export', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectName: 'workspace-pack', files: { 'README.md': '# workspace-pack\n' }, sessionId }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveTrustedBillingIdentity).mockResolvedValue(billingIdentity);
  vi.mocked(getEntitlement).mockResolvedValue(null);
  vi.mocked(getCheckoutSession).mockResolvedValue(boundSession());
  vi.mocked(activateFromCheckoutSession).mockResolvedValue(entitlement);
});
describe('Pro feature account ownership', () => {
  it('denies anonymous ZIP export despite a known checkout ID', async () => {
    vi.mocked(resolveTrustedBillingIdentity).mockResolvedValue(null);
    expect((await POST(request('cs_bound'))).status).toBe(401);
    expect(getCheckoutSession).not.toHaveBeenCalled();
    expect(activateFromCheckoutSession).not.toHaveBeenCalled();
  });
  it('directs authenticated non-Pro users to the canonical verified checkout', async () => {
    const response = await POST(request());
    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ code: 'payment_required', checkoutUrl: '/pricing' });
  });
  it('returns a real ZIP for a matching account entitlement', async () => {
    vi.mocked(getEntitlement).mockResolvedValue(entitlement);
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(new Uint8Array(await response.arrayBuffer()).slice(0, 4)).toEqual(new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
  });
  it.each([undefined, 'google:other'])('rejects a legacy or foreign stored entitlement (%s)', async (accountId) => {
    vi.mocked(getEntitlement).mockResolvedValue({ ...entitlement, accountId });
    expect((await POST(request())).status).toBe(402);
  });
  it('activates only an owner-bound checkout and clears legacy cookies', async () => {
    const response = await POST(request('cs_bound'));
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toMatch(/er_billing_email=;/);
    expect(activateFromCheckoutSession).toHaveBeenCalledOnce();
  });
  it('rejects another account checkout and never trusts cached activation links', async () => {
    vi.mocked(getCheckoutSession).mockResolvedValue(boundSession(billingIdentity.email, 'google:other'));
    expect((await POST(request('cs_bound'))).status).toBe(402);
    expect(activateFromCheckoutSession).not.toHaveBeenCalled();
    expect(getCheckoutActivation).not.toHaveBeenCalled();
  });
  it('does not revive canceled access via an old cached link', async () => {
    vi.mocked(getEntitlement).mockResolvedValue({ ...entitlement, plan: 'free', status: 'canceled' });
    vi.mocked(activateFromCheckoutSession).mockResolvedValue(null);
    expect((await POST(request('cs_bound'))).status).toBe(402);
    expect(getCheckoutActivation).not.toHaveBeenCalled();
  });
  it('enforces the same identity policy for dataset access', async () => {
    vi.mocked(resolveTrustedBillingIdentity).mockResolvedValue(null);
    const result = await requireProFeatureAccess(request('cs_bound'), { featureKey: 'refinery_dataset', featureLabel: 'Refinery dataset access', sessionId: 'cs_bound' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });
});
