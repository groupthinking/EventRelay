// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import CheckoutSuccessActivator from './CheckoutSuccessActivator';
import ProCheckoutButton from './ProCheckoutButton';
import ProRenewPanel from './ProRenewPanel';

const navigation = vi.hoisted(() => ({ query: '', replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(navigation.query), useRouter: () => navigation }));
const fetchMock = vi.fn();
const response = (status: number, body: unknown) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const activation = () => render(<SWRConfig value={{ provider: () => new Map() }}><CheckoutSuccessActivator /></SWRConfig>);

beforeEach(() => {
  navigation.query = 'checkout=success&session_id=cs_owner';
  navigation.replace.mockReset();
  navigation.push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  document.head.querySelectorAll('script').forEach((script) => script.remove());
  delete window.turnstile;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('billing account sign-in handoffs', () => {
  it('does not activate without a checkout success return', () => {
    navigation.query = '';
    activation();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('preserves the checkout ID across required reauthentication', async () => {
    fetchMock.mockResolvedValue(response(401, { code: 'billing_identity_required' }));
    activation();
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Fpricing%3Fcheckout%3Dsuccess%26session_id%3Dcs_owner'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Pro active/)).toBeNull();
  });
  it('reports owner mismatch rather than suggesting payment is processing', async () => {
    fetchMock.mockResolvedValue(response(403, { code: 'checkout_owner_mismatch' }));
    activation();
    expect((await screen.findByRole('alert')).textContent).toContain('not linked to your signed-in account');
    expect(navigation.replace).not.toHaveBeenCalled();
  });
  it('shows activation only after authorized server success', async () => {
    fetchMock.mockResolvedValue(response(200, { plan: 'pro', email: 'owner@example.com' }));
    activation();
    expect(await screen.findByText(/Pro active for owner@example.com/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/billing/activate', expect.objectContaining({ method: 'POST', body: JSON.stringify({ sessionId: 'cs_owner' }) }));
  });
  it('takes a verified checkout visitor to sign-in when their session is absent', async () => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key');
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    document.head.appendChild(script);
    window.turnstile = { render: vi.fn((_element, options) => { options.callback('test-token'); return 'widget'; }), reset: vi.fn(), remove: vi.fn() };
    fetchMock.mockResolvedValue(response(401, { code: 'billing_identity_required' }));
    render(<ProCheckoutButton annual={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue to secure checkout' }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/login?callbackUrl=%2Fpricing'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('reauthenticates an expired renewal session instead of continuing checkout', async () => {
    fetchMock.mockImplementation(async (url: string) => url.endsWith('/status')
      ? response(200, { plan: 'pro', email: 'owner@example.com', renewalEligible: true, status: 'active' })
      : response(401, { code: 'billing_identity_required' }));
    render(<ProRenewPanel annual={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Renew Pro subscription' }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/login?callbackUrl=%2Fpricing'));
  });
});
