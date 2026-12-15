'use client';

import useSWR from 'swr';

export type BillingStatus = {
  plan: string; email: string | null; renewalEligible: boolean; status: string;
  recovery?: 'available' | 'already_subscribed' | 'recovery_required' | 'review_pending';
};
export function useBillingStatus() {
  return useSWR<BillingStatus>('/api/billing/status', async (url: string) => {
    const response = await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error('Billing status is unavailable. Please try again.');
    return response.json();
  }, { shouldRetryOnError: false });
}
