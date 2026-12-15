'use client';

import useSWR from 'swr';
import { useRouter, useSearchParams } from 'next/navigation';

type ActivationResult = { plan: string; email: string };

class ActivationError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function activateCheckout([, sessionId]: readonly [string, string]): Promise<ActivationResult> {
  const response = await fetch('/api/billing/activate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId }),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 401) {
    throw new ActivationError('Sign in again with the account used for checkout.', 401);
  }
  if (response.status === 403) throw new Error('This checkout is not linked to your signed-in account.');
  if (!response.ok) throw new Error('Unable to verify this subscription. Contact support if payment has completed.');
  return response.json();
}

export default function CheckoutSuccessActivator() {
  const router = useRouter();
  const params = useSearchParams();
  const sessionId = params.get('session_id');
  const key = params.get('checkout') === 'success' && sessionId ? ['/api/billing/activate', sessionId] as const : null;
  const { data, error, isLoading } = useSWR<ActivationResult, Error>(key, activateCheckout, {
    shouldRetryOnError: false,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    onError: (error) => {
      if (error instanceof ActivationError && error.status === 401 && sessionId) {
        const callback = `/pricing?checkout=success&session_id=${encodeURIComponent(sessionId)}`;
        router.replace(`/login?callbackUrl=${encodeURIComponent(callback)}`);
      }
    },
  });

  if (!key) return null;
  if (isLoading) return <p className="text-sm text-primary-300 text-center mb-6">Activating your Pro subscription…</p>;
  if (error) return <p role="alert" className="text-sm text-amber-400 text-center mb-6">{error.message}</p>;
  if (!data) return null;
  return <p className="text-sm text-green-400 text-center mb-6">Pro active for {data.email}. Unlimited chat and agent dispatch are unlocked.</p>;
}
