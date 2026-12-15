import type { Redis } from '@upstash/redis';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { EntitlementRecord } from './entitlement-store';
import { recoveryKey, type RecoveryReceipt } from './recovery-store';
import { classifyPurchase, evidenceSchema, hashObject, intendedPatch, legacyRecordSchema, validateManifest, type RelinkManifest, type RelinkPolicy, type Verdict } from './relink-manifest';
import type { RelinkProvider } from './relink-stripe';

export async function readEntitlementInventory(redis: Redis, maxPages = 50) {
  const rows: Array<{ key: string; record: EntitlementRecord }> = [];
  const invalidKeys: string[] = [];
  const seen = new Set<string>();
  let cursor = '0';
  for (let page = 0; page < maxPages; page++) {
    const result = await redis.scan(cursor, { match: 'er:entitlement:*', count: 100 });
    cursor = String(result[0]);
    for (const key of result[1]) {
      if (seen.has(key)) continue;
      seen.add(key);
      const parsed = legacyRecordSchema.safeParse(await redis.get(key));
      if (!parsed.success || key !== `er:entitlement:${parsed.data.email.trim().toLowerCase()}`) invalidKeys.push(key);
      else rows.push({ key, record: parsed.data });
    }
    if (cursor === '0') return { rows, invalidKeys, complete: true, cursor };
  }
  return { rows, invalidKeys, complete: false, cursor };
}

export async function readRecoveryInventory(redis: Redis) {
  const records: Array<{ key: string; value: unknown }> = [];
  let complete = true;
  const seen = new Set<string>();
  for (const kind of ['pending', 'operation']) {
    let cursor = '0';
    for (let page = 0; page < 50; page++) {
      const result = await redis.scan(cursor, { match: recoveryKey(kind, '*'), count: 100 });
      cursor = String(result[0]);
      for (const key of result[1]) {
        if (!seen.has(key)) { records.push({ key, value: await redis.get(key) }); seen.add(key); }
      }
      if (cursor === '0') break;
    }
    if (cursor !== '0') complete = false;
  }
  return { records, complete };
}

export async function verifyUniquePurchase(redis: Redis, m: RelinkManifest) {
  const inventory = await readEntitlementInventory(redis);
  if (!inventory.complete || inventory.invalidKeys.length) throw new Error('inventory_incomplete');
  const related = inventory.rows.filter(({ record }) => record.accountId === m.identity.accountId || record.stripeCustomerId === m.purchase.customerId || record.stripeSubscriptionId === m.purchase.subscriptionId);
  if (related.length !== 1 || related[0].key !== `er:entitlement:${m.identity.email}`) throw new Error('duplicate_purchase_mapping');
}

export async function classifyLegacy(record: EntitlementRecord, provider: RelinkProvider, policy: RelinkPolicy): Promise<Verdict> {
  if (record.accountId) return { classification: 'REJECT', reasons: ['already_bound'] };
  if (!record.stripeSubscriptionId || !record.stripeCustomerId) return { classification: 'HOLD', reasons: ['missing_purchase_ids'] };
  let purchase;
  try {
    purchase = await provider.snapshot(record.stripeSubscriptionId);
  } catch (error) {
    console.warn('[billing] inventory lookup held', error instanceof Error ? error.name : 'unknown');
    return { classification: 'HOLD', reasons: ['provider_lookup_unavailable'] };
  }
  if (purchase.customerId !== record.stripeCustomerId) return { classification: 'REJECT', reasons: ['purchase_mismatch'] };
  if (purchase.metadata.billing_account_id || purchase.customerMetadata.billing_account_id) return { classification: 'ESCALATE', reasons: ['existing_binding'] };
  const result = classifyPurchase(purchase, policy);
  return { classification: result.classification === 'REJECT' ? 'REJECT' : 'HOLD', reasons: [...result.reasons, 'independent_ownership_evidence_required'] };
}

export const recoveryCaseSchema = z.object({
  legacyEmail: z.email(), receiptHash: z.string().regex(/^[a-f0-9]{64}$/), evidence: evidenceSchema,
}).strict();

export async function createRelinkManifest(input: unknown, redis: Redis, provider: RelinkProvider, policy: RelinkPolicy): Promise<RelinkManifest> {
  const request = recoveryCaseSchema.parse(input);
  const receipt = await redis.get<RecoveryReceipt>(recoveryKey('receipt', request.receiptHash));
  if (!receipt || receipt.expiresAt <= Date.now() || receipt.consumedBy || receipt.hash !== request.receiptHash) throw new Error('receipt_invalid');
  if (request.legacyEmail.trim().toLowerCase() !== receipt.email) throw new Error('changed_email_hold');
  const legacy = legacyRecordSchema.parse(await redis.get(`er:entitlement:${receipt.email}`));
  if (!legacy.stripeSubscriptionId) throw new Error('missing_purchase_ids');
  const purchase = await provider.snapshot(legacy.stripeSubscriptionId);
  const createdAt = Date.now();
  const identity = { accountId: receipt.accountId, email: receipt.email };
  const operationId = randomUUID();
  const manifest = validateManifest({
    version: 1, operationId, createdAt, expiresAt: Math.min(receipt.expiresAt, createdAt + 24 * 60 * 60 * 1000),
    target: policy.target, targetVerificationRef: policy.targetVerificationRef,
    identity, receiptHash: request.receiptHash, evidence: request.evidence, legacy, legacyHash: hashObject(legacy), purchase,
    metadataPatch: intendedPatch({ identity, operationId }),
    expectedEntitlement: { ...legacy, ...identity, plan: 'pro', status: purchase.status, updatedAt: new Date(createdAt).toISOString() },
  }, policy);
  await verifyUniquePurchase(redis, manifest);
  return manifest;
}
