import { NextRequest, NextResponse } from 'next/server';
import { resolveFreshBillingIdentity, resolveTrustedBillingIdentity } from '@/lib/billing/billing-context';
import { issueRecoveryReceipt } from '@/lib/billing/recovery-store';
import { privateResponse, readStudioJson, requireStudioMutationOrigin } from '@/lib/studio/security';
import { StudioError } from '@/lib/studio/errors';
import { z } from 'zod';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const reply = (code: string, status: number) => privateResponse(NextResponse.json({ code }, { status }));
  try {
    requireStudioMutationOrigin(req);
    if (!z.object({}).strict().safeParse(await readStudioJson(req)).success) return reply('invalid_input', 400);
    const identity = await resolveTrustedBillingIdentity(req);
    if (!identity) return reply('billing_identity_required', 401);
    const fresh = await resolveFreshBillingIdentity(req);
    if (!fresh) return reply('reauthentication_required', 401);
    const receipt = await issueRecoveryReceipt(identity, fresh.oauthVerifiedAt);
    return privateResponse(NextResponse.json({ ...receipt, state: 'pending' }, { status: 202 }));
  } catch (error) {
    if (error instanceof StudioError) return reply(error.code, error.status);
    const code = error instanceof Error ? error.message : '';
    if (code === 'rate_limited') return reply(code, 429);
    if (code === 'review_pending') return reply(code, 409);
    console.error('[billing] recovery request unavailable', error instanceof Error ? error.name : 'unknown');
    return reply('recovery_unavailable', 503);
  }
}
