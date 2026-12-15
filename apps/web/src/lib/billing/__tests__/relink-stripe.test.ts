import { beforeEach, describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';
import { stripeRelinkProvider } from '../relink-stripe';

const sub = () => ({ id: 'sub_fixture', customer: 'cus_fixture', livemode: false, currency: 'usd', status: 'active', metadata: { plan: 'pro' }, schedule: null, latest_invoice: 'in_fixture', items: { data: [{ price: { id: 'price_fixture', product: 'prod_fixture', currency: 'usd' }, quantity: 1, current_period_end: 2_000_000_000 }], has_more: false }, trial_end: null });
let subscription: ReturnType<typeof sub>;
let invoice: { customer: string; parent: { subscription_details: { subscription: string } }; currency: string; livemode: boolean; status: string; total: number; amount_paid: number; amount_remaining: number; lines: { has_more: boolean; data: Array<{ quantity: number; pricing: { price_details: { price: string } }; parent: { subscription_item_details: { subscription: string; proration: boolean } }; period: { end: number } }> } };
let charge: { id: string; paid: boolean; captured: boolean; amount_captured: number; amount_refunded: number; refunded: boolean; disputed: boolean; currency: string; livemode: boolean; customer: string };
const update = vi.fn();
const stripe = {
  accounts: { retrieveCurrent: vi.fn(async () => ({ id: 'acct_fixture' })) },
  subscriptions: { retrieve: vi.fn(async () => subscription), list: vi.fn(async () => ({ data: [subscription], has_more: false })), update },
  customers: { retrieve: vi.fn(async () => ({ id: 'cus_fixture', metadata: {} })) },
  invoices: { retrieve: vi.fn(async () => invoice) },
  invoicePayments: { list: vi.fn(async () => ({ data: [{ invoice: 'in_fixture', livemode: false, amount_paid: 3900, currency: 'usd', payment: { type: 'payment_intent', payment_intent: 'pi_fixture' } }], has_more: false })) },
  paymentIntents: { retrieve: vi.fn(async () => ({ status: 'succeeded', amount_received: 3900, currency: 'usd', customer: 'cus_fixture', livemode: false, latest_charge: 'ch_fixture' })) },
  charges: { retrieve: vi.fn(async () => charge) },
};
const provider = stripeRelinkProvider(stripe as unknown as Stripe);
beforeEach(() => {
  vi.clearAllMocks(); subscription = sub();
  invoice = { customer: 'cus_fixture', parent: { subscription_details: { subscription: 'sub_fixture' } }, currency: 'usd', livemode: false, status: 'paid', total: 3900, amount_paid: 3900, amount_remaining: 0, lines: { has_more: false, data: [{ quantity: 1, pricing: { price_details: { price: 'price_fixture' } }, parent: { subscription_item_details: { subscription: 'sub_fixture', proration: false } }, period: { end: 2_000_000_000 } }] } };
  charge = { id: 'ch_fixture', paid: true, captured: true, amount_captured: 3900, amount_refunded: 0, refunded: false, disputed: false, currency: 'usd', livemode: false, customer: 'cus_fixture' };
});
describe('Stripe recovery evidence adapter', () => {
  it('links invoice, payment intent, captured charge, customer, currency, and mode', async () => {
    expect((await provider.snapshot('sub_fixture')).payment).toEqual({ kind: 'paid', invoice: 'in_fixture', charge: 'ch_fixture', amount: 3900, currency: 'usd', refunded: false, disputed: false });
    expect(update).not.toHaveBeenCalled();
  });
  it.each(['unpaid', 'wrong_customer', 'wrong_subscription', 'wrong_mode', 'wrong_currency', 'uncaptured', 'wrong_price', 'old_period'])('does not trust %s payment evidence', async (reason) => {
    if (reason === 'unpaid') invoice.status = 'open';
    if (reason === 'wrong_customer') invoice.customer = 'cus_other';
    if (reason === 'wrong_subscription') invoice.parent.subscription_details.subscription = 'sub_other';
    if (reason === 'wrong_mode') charge.livemode = true;
    if (reason === 'wrong_currency') charge.currency = 'eur';
    if (reason === 'uncaptured') charge.captured = false;
    if (reason === 'wrong_price') invoice.lines.data[0].pricing.price_details.price = 'price_other';
    if (reason === 'old_period') invoice.lines.data[0].period.end = 1;
    expect((await provider.snapshot('sub_fixture')).payment.kind).toBe('unverified');
  });
  it('surfaces refunds and disputes for the eligibility gate', async () => {
    charge.amount_refunded = 1; charge.disputed = true;
    expect((await provider.snapshot('sub_fixture')).payment).toMatchObject({ refunded: true, disputed: true });
  });
  it('does not represent zero-price invoices as a normal paid purchase', async () => {
    invoice.total = 0; invoice.amount_paid = 0;
    expect((await provider.snapshot('sub_fixture')).payment.kind).toBe('zero');
  });
  it('only mutates named subscription metadata with an unchanged idempotency key', async () => {
    await provider.updateMetadata('sub_fixture', { billing_account_id: 'google:buyer' }, 'stable-key');
    expect(update).toHaveBeenCalledExactlyOnceWith('sub_fixture', { metadata: { billing_account_id: 'google:buyer' } }, { idempotencyKey: 'stable-key', maxNetworkRetries: 0, timeout: 20_000 });
    expect(Object.keys(provider).sort()).toEqual(['account', 'snapshot', 'updateMetadata']);
  });
});
