'use client';

import { VercelToolbar } from '@vercel/toolbar/next';
import { useSearchParams } from 'next/navigation';

/** Explicit per-page opt-in; Vercel still authenticates toolbar access. */
export function DeploymentToolbar() {
  const searchParams = useSearchParams();
  return searchParams?.get('vercel-toolbar') === '1' ? <VercelToolbar /> : null;
}
