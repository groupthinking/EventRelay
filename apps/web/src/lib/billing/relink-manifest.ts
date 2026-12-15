import { createPublicKey, verify } from 'node:crypto';
import { z } from 'zod';
import { digest } from './recovery-store';
import { billingOwnerMetadata } from './account-binding';

const id = z.string().min(1).max(255);
const reference = z.string().min(8).max(500);
const metadata = z.record(z.string(), z.string());
export const targetSchema = z.object({
  projectId: id, environment: z.enum(['production', 'preview', 'development']),
  stripeAccount: z.string().startsWith('acct_'), livemode: z.boolean(), redisOrigin: z.url(),
}).strict();
export const policySchema = z.object({
  target: targetSchema,
  targetVerificationRef: reference,
  authority: z.object({ keyId: z.literal('hayden'), publicKey: z.string().min(32), enrollmentRef: reference }).strict(),
  products: z.array(z.object({ price: id, product: id, currency: z.string().regex(/^[a-z]{3}$/) }).strict()).min(1),
}).strict();
export type RelinkPolicy = z.infer<typeof policySchema>;

export const purchaseSnapshotSchema = z.object({
  subscriptionId: id, customerId: id, livemode: z.boolean(), customerDeleted: z.boolean(),
  status: z.string(), metadata, customerMetadata: metadata, schedule: z.string().nullable(),
  price: id, product: id, currency: z.string(), quantity: z.number(), periodEnd: z.number(),
  itemCount: z.number(), otherSubscriptions: z.array(z.string()),
  termsHash: z.string(),
  payment: z.object({
    kind: z.enum(['paid', 'trial', 'zero', 'unverified']), invoice: z.string().nullable(),
    charge: z.string().nullable(), amount: z.number(), currency: z.string(),
    refunded: z.boolean(), disputed: z.boolean(),
  }).strict(),
}).strict();
export type PurchaseSnapshot = z.infer<typeof purchaseSnapshotSchema>;

export const legacyRecordSchema = z.object({
  accountId: z.string().optional(), email: z.email(), plan: z.enum(['free', 'pro']),
  status: z.enum(['active', 'trialing', 'canceled', 'past_due', 'inactive']),
  stripeCustomerId: z.string().optional(), stripeSubscriptionId: z.string().optional(),
  leadModel: z.string(), updatedAt: z.string(),
}).strict();
export const evidenceSchema = z.object({
  kind: z.enum(['historical-account-purchase-record', 'independent-recovery-investigation']),
  recordRef: reference, verifierRef: reference,
  accountId: z.string().regex(/^google:[A-Za-z0-9_-]{1,200}$/),
  customerId: id, subscriptionId: id,
  exceptionRef: reference.optional(),
}).strict();
export const relinkManifestSchema = z.object({
  version: z.literal(1), operationId: z.string().uuid(), createdAt: z.number().int(), expiresAt: z.number().int(),
  target: targetSchema, targetVerificationRef: reference,
  identity: z.object({ accountId: z.string().regex(/^google:[A-Za-z0-9_-]{1,200}$/), email: z.email() }).strict(),
  receiptHash: z.string().regex(/^[a-f0-9]{64}$/), evidence: evidenceSchema,
  legacy: legacyRecordSchema, legacyHash: z.string(), purchase: purchaseSnapshotSchema,
  metadataPatch: metadata, expectedEntitlement: legacyRecordSchema,
}).strict();
export type RelinkManifest = z.infer<typeof relinkManifestSchema>;
export const approvalSchema = z.object({
  authority: z.literal('hayden'), digest: z.string().regex(/^[a-f0-9]{64}$/),
  scope: z.enum(['apply', 'reconcile', 'rollback']), expiresAt: z.number().int(),
  rollbackHash: z.string().regex(/^[a-f0-9]{64}$/).optional(), signature: z.string().min(64).max(256),
}).strict();
export type RelinkApproval = z.infer<typeof approvalSchema>;

export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}
export const hashObject = (value: unknown) => digest(canonical(value));
export type Verdict = { classification: 'PASS' | 'HOLD' | 'REJECT' | 'ESCALATE'; reasons: string[] };

export function classifyPurchase(purchase: PurchaseSnapshot, policy: Pick<RelinkPolicy, 'target' | 'products'>, exceptionRef?: string, now = Date.now()): Verdict {
  if (purchase.livemode !== policy.target.livemode) return { classification: 'REJECT', reasons: ['environment_mismatch'] };
  const reasons: string[] = [];
  if (purchase.customerDeleted) reasons.push('deleted_customer');
  if (purchase.schedule) reasons.push('subscription_schedule');
  if (purchase.otherSubscriptions.length) reasons.push('multiple_subscriptions');
  if (purchase.itemCount !== 1 || purchase.quantity !== 1) reasons.push('ambiguous_items');
  if (!policy.products.some((entry) => entry.price === purchase.price && entry.product === purchase.product && entry.currency === purchase.currency)) reasons.push('unknown_product');
  if (!['active', 'trialing'].includes(purchase.status) || purchase.periodEnd * 1000 <= now) reasons.push('ineligible_subscription');
  const payment = purchase.payment;
  if (payment.currency !== purchase.currency || payment.refunded || payment.disputed) reasons.push('payment_conflict');
  if (payment.kind === 'unverified' || (payment.kind === 'paid' && (purchase.status !== 'active' || payment.amount <= 0 || !payment.charge || !payment.invoice))) reasons.push('payment_unverified');
  if (payment.kind === 'trial' && purchase.status !== 'trialing') reasons.push('trial_state_mismatch');
  if (['zero', 'trial'].includes(payment.kind) && !exceptionRef) reasons.push('exception_approval_required');
  return { classification: reasons.length ? 'HOLD' : 'PASS', reasons };
}

export function intendedPatch(manifest: Pick<RelinkManifest, 'identity' | 'operationId'>): Record<string, string> {
  return { ...billingOwnerMetadata(manifest.identity), billing_relink_operation: manifest.operationId, plan: 'pro' };
}

export function validateManifest(input: unknown, policy: RelinkPolicy, now = Date.now()): RelinkManifest {
  const manifest = relinkManifestSchema.parse(input);
  if (manifest.expiresAt <= now || manifest.createdAt > now || manifest.expiresAt - manifest.createdAt > 24 * 60 * 60 * 1000) throw new Error('manifest_expired');
  if (canonical(manifest.target) !== canonical(policy.target) || manifest.targetVerificationRef !== policy.targetVerificationRef) throw new Error('environment_mismatch');
  if (manifest.legacyHash !== hashObject(manifest.legacy)) throw new Error('snapshot_hash_mismatch');
  const { identity, purchase, evidence, legacy } = manifest;
  if (identity.email !== identity.email.trim().toLowerCase() || identity.email !== legacy.email.trim().toLowerCase()) throw new Error('changed_email_hold');
  if (legacy.accountId) throw new Error('already_bound');
  if (legacy.stripeCustomerId !== purchase.customerId || legacy.stripeSubscriptionId !== purchase.subscriptionId) throw new Error('purchase_mismatch');
  if (evidence.accountId !== identity.accountId || evidence.customerId !== purchase.customerId || evidence.subscriptionId !== purchase.subscriptionId) throw new Error('independent_evidence_mismatch');
  for (const meta of [purchase.metadata, purchase.customerMetadata]) {
    if (meta.billing_account_id && meta.billing_account_id !== identity.accountId) throw new Error('conflicting_binding');
  }
  if (purchase.metadata.billing_identity_version || purchase.metadata.billing_account_id || purchase.metadata.billing_relink_operation) throw new Error('already_bound');
  if (classifyPurchase(purchase, policy, evidence.exceptionRef, now).classification !== 'PASS') throw new Error('eligibility_hold');
  if (canonical(manifest.metadataPatch) !== canonical(intendedPatch(manifest))) throw new Error('metadata_scope_violation');
  const expected = { ...legacy, ...identity, plan: 'pro', status: purchase.status, updatedAt: new Date(manifest.createdAt).toISOString() };
  if (canonical(expected) !== canonical(manifest.expectedEntitlement)) throw new Error('entitlement_scope_violation');
  return manifest;
}

export function verifyApproval(manifest: RelinkManifest, input: unknown, policy: RelinkPolicy, scope: RelinkApproval['scope'], now = Date.now()): RelinkApproval {
  const approval = approvalSchema.parse(input);
  const { signature, ...payload } = approval;
  const key = createPublicKey(policy.authority.publicKey);
  if (key.asymmetricKeyType !== 'ed25519' || approval.authority !== policy.authority.keyId || approval.scope !== scope ||
      approval.digest !== hashObject(manifest) || approval.expiresAt <= now ||
      !verify(null, Buffer.from(canonical(payload)), key, Buffer.from(signature, 'base64'))) throw new Error('approval_invalid');
  return approval;
}
