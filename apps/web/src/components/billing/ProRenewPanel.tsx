'use client';

import { useState } from 'react';
import { signIn } from 'next-auth/react';
import { useBillingStatus } from './use-billing-status';
import { clsx } from 'clsx';
import { useRouter } from 'next/navigation';

type ProRenewPanelProps = {
  annual: boolean;
  className?: string;
};

export default function ProRenewPanel({ className }: ProRenewPanelProps) {
  const router = useRouter();
  const { data: status, error: statusError, mutate } = useBillingStatus();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ receipt: string; expiresAt: number } | null>(null);

  async function handleRecover() {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/billing/recovery', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
        credentials: 'same-origin', signal: AbortSignal.timeout(15_000),
      });
      const data = await res.json();
      if (data.code === 'reauthentication_required') {
        await signIn('google', { callbackUrl: '/pricing' }, { prompt: 'select_account', max_age: '0' });
        return;
      }
      if (res.status === 401) {
        router.push('/login?callbackUrl=%2Fpricing');
        return;
      }
      if (data.code === 'review_pending') { await mutate(); return; }
      if (!res.ok) throw new Error(res.status === 429 ? 'Too many requests. Try again in an hour.' : 'Recovery is unavailable. Please try again; do not purchase again.');
      setReceipt({ receipt: data.receipt, expiresAt: data.expiresAt });
      await mutate();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Recovery is unavailable. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  const active = status?.recovery === 'already_subscribed';
  const pending = status?.recovery === 'review_pending' || Boolean(receipt);

  return (
    <section
      id="subscription-recovery"
      aria-label="Existing subscription recovery"
      data-testid="pro-renew-panel"
      className={clsx('max-w-xl mx-auto mb-10 rounded-2xl border border-[var(--uvai-border-strong)] bg-[var(--uvai-surface)] p-5 text-center text-[var(--uvai-ink)]', className)}
    >
      <div className="flex flex-col items-center gap-3">
        <h2 className="text-base font-semibold">{active ? 'Your existing subscription is active' : pending ? 'Subscription review pending' : 'Already subscribed?'}</h2>
        <p className="text-sm leading-relaxed text-[var(--uvai-ink-soft)]">
          {active ? 'Your Pro access is linked to this account. No new purchase is needed.' : pending
            ? 'Your request needs an independent purchase-ownership review. Do not purchase again while it is pending.'
            : 'Recover your existing subscription instead of paying again, even if your email has changed. Sign in again if asked to confirm your current identity.'}
        </p>
        {!active && <button type="button" onClick={handleRecover} disabled={loading || Boolean(receipt)} className="uvai-btn uvai-btn-primary px-6 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-60">
          {loading ? 'Confirming your identity…' : receipt ? 'Identity receipt created' : pending ? 'Refresh identity receipt' : 'Recover existing subscription'}
        </button>}
        {receipt && <div role="status" className="flex w-full flex-col gap-2 text-left text-sm leading-relaxed">
          <p>Share this receipt only with the operator handling your recovery. It confirms identity, not purchase ownership.</p>
          <code className="break-all rounded-md bg-[var(--uvai-bg)] p-3 font-mono text-[var(--uvai-ink)]">{receipt.receipt}</code>
          <p>Expires {new Date(receipt.expiresAt).toLocaleString()}. Never share passwords, OAuth tokens, or full card details.</p>
        </div>}
        {(error || statusError) && <p role="alert" className="text-sm text-[var(--uvai-ink)]">{error ?? 'Billing status is unavailable. Please try again before purchasing.'}</p>}
      </div>
    </section>
  );
}
