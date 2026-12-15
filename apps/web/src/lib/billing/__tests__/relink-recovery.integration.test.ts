import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from '@upstash/redis';
import { isolatedBillingRedis } from '@/test/isolated-billing-redis';
import { issueRecoveryReceipt, digest, identityKey, recoveryKey, deferRelinkingSubscription, type RecoveryReceipt } from '../recovery-store';
import { createRelinkManifest, verifyUniquePurchase } from '../relink-inventory';
import { canonical, hashObject, classifyPurchase, validateManifest, type RelinkManifest, type RelinkApproval, type RelinkPolicy, type PurchaseSnapshot } from '../relink-manifest';
import { RelinkStore } from '../relink-journal';
import { executeRelink, rollbackDigest, type RelinkDependencies } from '../relink-executor';
import { getEntitlement, resetEntitlementStoreForTests, saveEntitlement } from '../entitlement-store';
import { purchaseState } from '../purchase-guard';

const connection = vi.hoisted(() => ({ redis: null as Redis | null }));
vi.mock('../upstash-client', () => ({ createUpstashRedisClient: async () => connection.redis }));
const enabled = process.env.BILLING_RELINK_REDIS_TESTS === '1';

describe.skipIf(!enabled)('legacy recovery on disposable Redis (no live credentials)', () => {
  let isolated: Awaited<ReturnType<typeof isolatedBillingRedis>>;
  let deps: RelinkDependencies;
  let manifest: RelinkManifest;
  let purchase: PurchaseSnapshot;
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const policy: RelinkPolicy = {
    target: { projectId: 'fixture-project', environment: 'development', stripeAccount: 'acct_fixture', livemode: false, redisOrigin: 'https://fixture.invalid' },
    targetVerificationRef: 'fixture:target-review',
    authority: { keyId: 'hayden', publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(), enrollmentRef: 'fixture:offline-key-enrollment' },
    products: [{ price: 'price_fixture', product: 'prod_fixture', currency: 'usd' }],
  };
  const identity = { accountId: 'google:buyer', email: 'buyer@example.com' };
  const approved = (m = manifest, scope: RelinkApproval['scope'] = 'apply', extra = {}): RelinkApproval => {
    const payload = { authority: 'hayden' as const, digest: hashObject(m), scope, expiresAt: Date.now() + 3600_000, ...extra };
    return { ...payload, signature: sign(null, Buffer.from(canonical(payload)), privateKey).toString('base64') };
  };
  const run = (scope: RelinkApproval['scope'] = 'apply', approval = approved(manifest, scope)) => executeRelink(manifest, approval, scope, deps);
  beforeAll(async () => { isolated = await isolatedBillingRedis(); connection.redis = isolated.redis; });
  afterAll(async () => { connection.redis = null; if (isolated) await isolated.close(); });
  beforeEach(async () => {
    await isolated.raw.flushDb();
    resetEntitlementStoreForTests();
    purchase = {
      subscriptionId: 'sub_fixture', customerId: 'cus_fixture', livemode: false, customerDeleted: false,
      metadata: { plan: 'pro', unrelated: 'preserve' }, customerMetadata: {}, schedule: null,
      status: 'active', price: 'price_fixture', product: 'prod_fixture', currency: 'usd', quantity: 1,
      periodEnd: Math.floor(Date.now() / 1000) + 86400, itemCount: 1, otherSubscriptions: [], termsHash: 'fixed-commercial-terms',
      payment: { kind: 'paid', invoice: 'in_fixture', charge: 'ch_fixture', amount: 3900, currency: 'usd', refunded: false, disputed: false },
    };
    const legacy = { email: identity.email, plan: 'pro', status: 'active', stripeCustomerId: purchase.customerId, stripeSubscriptionId: purchase.subscriptionId, leadModel: 'fixture', updatedAt: '2026-01-01T00:00:00.000Z' };
    await isolated.redis.set(`er:entitlement:${identity.email}`, legacy);
    deps = {
      store: new RelinkStore(isolated.redis), policy, verifyTarget: vi.fn(async () => undefined),
      verifyUniquePurchase: (m) => verifyUniquePurchase(isolated.redis, m),
      provider: {
        account: vi.fn(async () => 'acct_fixture'), snapshot: vi.fn(async () => structuredClone(purchase)),
        updateMetadata: vi.fn(async (_id: string, patch: Record<string, string>) => {
          for (const [key, value] of Object.entries(patch)) { if (value === '') delete purchase.metadata[key]; else purchase.metadata[key] = value; }
        }),
      },
    };
    const receipt = await issueRecoveryReceipt(identity, Date.now());
    manifest = await createRelinkManifest({ legacyEmail: identity.email, receiptHash: digest(receipt.receipt), evidence: {
      kind: 'historical-account-purchase-record', recordRef: 'fixture:independent-purchase-ledger', verifierRef: 'fixture:verified-operator',
      accountId: identity.accountId, customerId: purchase.customerId, subscriptionId: purchase.subscriptionId,
    } }, isolated.redis, deps.provider, policy);
  });

  it('grants only after full reconciliation and preserves metadata and commercial terms', async () => {
    const terms = purchase.termsHash;
    expect((await run()).stage).toBe('reconciled');
    expect(await getEntitlement(identity.email)).toMatchObject({ ...identity, plan: 'pro' });
    expect(purchase.metadata.unrelated).toBe('preserve');
    expect(purchase.termsHash).toBe(terms);
    expect(deps.provider.updateMetadata).toHaveBeenCalledWith('sub_fixture', manifest.metadataPatch, `relink:${manifest.operationId}:${hashObject(manifest)}`);
    expect(await purchaseState(identity)).toBe('already_subscribed');
    expect(await purchaseState({ ...identity, accountId: 'google:foreign' })).toBe('recovery_required');
    await run();
    expect(deps.provider.updateMetadata).toHaveBeenCalledTimes(1);
  });
  it('rejects expired manifests and expired signed approvals before any mutation', async () => {
    const expired = { ...manifest, expiresAt: Date.now() - 1 };
    await expect(executeRelink(expired, approved(expired), 'apply', deps)).rejects.toThrow('manifest_expired');
    await expect(run('apply', approved(manifest, 'apply', { expiresAt: 1 }))).rejects.toThrow('approval_invalid');
    expect(deps.provider.updateMetadata).not.toHaveBeenCalled();
  });
  it('never falls back to a local entitlement when production Redis cannot initialize', async () => {
    connection.redis = null;
    resetEntitlementStoreForTests();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://fixture.invalid');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'fixture-token');
    try {
      await expect(getEntitlement(identity.email)).rejects.toThrow('billing_storage_unavailable');
      await expect(saveEntitlement(manifest.expectedEntitlement)).rejects.toThrow('billing_storage_unavailable');
    } finally { vi.unstubAllEnvs(); connection.redis = isolated.redis; resetEntitlementStoreForTests(); }
  });
  it('requires a signature from the enrolled authority, not an approver string or boolean', async () => {
    await expect(run('apply', { ...approved(), signature: Buffer.alloc(64).toString('base64') })).rejects.toThrow('approval_invalid');
    await expect(executeRelink(manifest, { approved: true, approver: 'Hayden' }, 'apply', deps)).rejects.toThrow();
    expect(deps.provider.updateMetadata).not.toHaveBeenCalled();
  });
  it('rejects changed manifests and cross-scope approvals', async () => {
    const approval = approved();
    manifest.metadataPatch.price = 'price_attacker';
    await expect(run('apply', approval)).rejects.toThrow('metadata_scope_violation');
    delete manifest.metadataPatch.price;
    await expect(run('rollback', approval)).rejects.toThrow('approval_invalid');
  });
  it.each(['email-only', 'checkout-link', 'invoice-screenshot', 'receipt-possession'])('rejects %s ownership evidence', async (kind) => {
    await expect(createRelinkManifest({ legacyEmail: identity.email, receiptHash: manifest.receiptHash, evidence: { ...manifest.evidence, kind } }, isolated.redis, deps.provider, policy)).rejects.toThrow();
    expect(deps.provider.updateMetadata).not.toHaveBeenCalled();
  });
  it.each(['past_due', 'canceled', 'unpaid', 'incomplete'])('holds current %s subscriptions', (status) => {
    expect(classifyPurchase({ ...purchase, status }, policy).classification).toBe('HOLD');
  });
  it.each(['unknown_product', 'refund', 'dispute', 'unverified', 'schedule', 'multiple', 'trial', 'zero', 'deleted', 'expired_period'])('holds ambiguous eligibility: %s', (reason) => {
    if (reason === 'unknown_product') purchase.price = 'price_unknown';
    if (reason === 'refund') purchase.payment.refunded = true;
    if (reason === 'dispute') purchase.payment.disputed = true;
    if (reason === 'unverified') purchase.payment.kind = 'unverified';
    if (reason === 'schedule') purchase.schedule = 'sub_sched';
    if (reason === 'multiple') purchase.otherSubscriptions = ['sub_other'];
    if (reason === 'trial') { purchase.status = 'trialing'; purchase.payment.kind = 'trial'; }
    if (reason === 'zero') purchase.payment.kind = 'zero';
    if (reason === 'deleted') purchase.customerDeleted = true;
    if (reason === 'expired_period') purchase.periodEnd = 1;
    expect(classifyPurchase(purchase, policy).classification).toBe('HOLD');
  });
  it('allows an explicit signed trial exception but not email matching', () => {
    const trial = { ...purchase, status: 'trialing', payment: { ...purchase.payment, kind: 'trial' as const, amount: 0 } };
    expect(classifyPurchase(trial, policy, 'case:approved-trial-exception').classification).toBe('PASS');
    expect(() => validateManifest({ ...manifest, identity: { ...identity, email: 'changed@example.com' } }, policy)).toThrow('changed_email_hold');
  });
  it('rejects mode and account mismatches before mutation', async () => {
    expect(classifyPurchase({ ...purchase, livemode: true }, policy).classification).toBe('REJECT');
    deps.provider.account = vi.fn(async () => 'acct_other');
    await expect(run()).rejects.toThrow('stripe_account_mismatch');
    expect(deps.provider.updateMetadata).not.toHaveBeenCalled();
  });
  it('rejects conflicting customer and subscription bindings', () => {
    for (const field of ['metadata', 'customerMetadata'] as const) {
      const m = structuredClone(manifest);
      m.purchase[field].billing_account_id = 'google:foreign';
      expect(() => validateManifest(m, policy)).toThrow('conflicting_binding');
    }
  });
  it('does not reserve an expired or replaced receipt', async () => {
    const receipt = await isolated.redis.get<RecoveryReceipt>(recoveryKey('receipt', manifest.receiptHash));
    await isolated.redis.set(recoveryKey('receipt', manifest.receiptHash), { ...receipt, expiresAt: 1 });
    await expect(run()).rejects.toThrow('receipt_invalid');
    expect(deps.provider.updateMetadata).not.toHaveBeenCalled();
  });
  it('does not consume the same identity receipt in a second operation', async () => {
    const first = await run();
    const receipt = await isolated.redis.get<RecoveryReceipt>(recoveryKey('receipt', manifest.receiptHash));
    expect(receipt?.consumedBy).toBe(first.manifest.operationId);
    const replay = { ...manifest, operationId: randomUUID() };
    replay.metadataPatch = { ...manifest.metadataPatch, billing_relink_operation: replay.operationId };
    await expect(executeRelink(replay, approved(replay), 'apply', deps)).rejects.toThrow();
    expect(deps.provider.updateMetadata).toHaveBeenCalledTimes(1);
  });
  it('holds duplicate local subscription mappings', async () => {
    await isolated.redis.set('er:entitlement:other@example.com', { ...manifest.legacy, email: 'other@example.com' });
    await expect(run()).rejects.toThrow('duplicate_purchase_mapping');
    expect(deps.provider.updateMetadata).not.toHaveBeenCalled();
  });
  it('serializes concurrent executions of the same manifest', async () => {
    const results = await Promise.allSettled([run(), run()]);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    expect(deps.provider.updateMetadata).toHaveBeenCalledTimes(1);
  });
  it('atomically rejects another account claiming the same purchase', async () => {
    const other = { ...manifest, operationId: randomUUID(), identity: { ...identity, accountId: 'google:other' } };
    const journal = await deps.store.start(manifest);
    await deps.store.withLease(manifest, (lease) => deps.store.reserve(journal, lease));
    const otherJournal = await deps.store.start(other);
    await expect(deps.store.withLease(other, (lease) => deps.store.reserve(otherJournal, lease))).rejects.toThrow('reservation_conflict');
  });
  it.each(['approved', 'reserved', 'stripe_verified', 'entitlement_committed', 'reconciled'])('recovers a crash after durable stage %s', async (stage) => {
    if (stage === 'approved' || stage === 'reserved') {
      const method = stage === 'approved' ? 'start' : 'reserve';
      const original = deps.store[method].bind(deps.store);
      const spy = vi.spyOn(deps.store, method).mockImplementationOnce(async (...args: unknown[]) => {
        await (original as (...input: unknown[]) => Promise<unknown>)(...args);
        spy.mockRestore();
        throw new Error('crash_after_durable_stage');
      });
    } else {
      const original = deps.store.advance.bind(deps.store);
      const spy = vi.spyOn(deps.store, 'advance').mockImplementation(async (...args) => {
        const result = await original(...args);
        if (args[1] === stage) { spy.mockRestore(); throw new Error('crash_after_durable_stage'); }
        return result;
      });
    }
    await expect(run()).rejects.toThrow('crash_after_durable_stage');
    expect((await run()).stage).toBe('reconciled');
    expect(deps.provider.updateMetadata).toHaveBeenCalledTimes(1);
  });
  it('reconciles an uncertain Stripe response without repeating the external mutation', async () => {
    const update = deps.provider.updateMetadata;
    deps.provider.updateMetadata = vi.fn(async (...args: Parameters<typeof update>) => { await update(...args); throw new Error('provider_timeout'); });
    await expect(run()).rejects.toThrow('provider_timeout');
    expect(await getEntitlement(identity.email)).toBeNull();
    expect((await run('reconcile')).stage).toBe('reconciled');
    expect(deps.provider.updateMetadata).toHaveBeenCalledTimes(1);
  });
  it('defers unbound webhook races and prevents ordinary writers bypassing reservations', async () => {
    const journal = await deps.store.start(manifest);
    await deps.store.withLease(manifest, (lease) => deps.store.reserve(journal, lease));
    await expect(deferRelinkingSubscription(purchase.subscriptionId)).rejects.toThrow('billing_recovery_in_progress');
    await expect(saveEntitlement(manifest.expectedEntitlement, manifest.legacy)).rejects.toThrow('entitlement_reserved');
    expect(await getEntitlement(identity.email)).toBeNull();
  });
  it('does not release stale Pro access after a concurrent cancellation', async () => {
    const advance = deps.store.advance.bind(deps.store);
    vi.spyOn(deps.store, 'advance').mockImplementation(async (...args) => {
      const result = await advance(...args);
      if (args[1] === 'entitlement_committed') purchase.status = 'canceled';
      return result;
    });
    await expect(run()).rejects.toThrow('reconciliation_changed');
    expect(await getEntitlement(identity.email)).toBeNull();
    expect(await purchaseState(identity)).toBe('review_pending');
  });
  it('fails closed during durable storage outage without provider writes', async () => {
    const spy = vi.spyOn(isolated.redis, 'eval').mockRejectedValue(new Error('storage_down'));
    await expect(run()).rejects.toThrow('storage_down');
    spy.mockRestore();
    expect(deps.provider.updateMetadata).not.toHaveBeenCalled();
  });
  it('requires exact rollback approval, preserves unrelated metadata, and never restores old Pro access', async () => {
    await run();
    purchase.metadata.added_after_migration = 'preserve-too';
    const rollbackHash = rollbackDigest(manifest, purchase, await deps.store.row(manifest));
    await expect(run('rollback')).rejects.toThrow('rollback_approval_mismatch');
    expect((await run('rollback', approved(manifest, 'rollback', { rollbackHash }))).stage).toBe('rolled_back');
    expect(purchase.metadata).toEqual({ ...manifest.purchase.metadata, added_after_migration: 'preserve-too' });
    expect(await getEntitlement(identity.email)).toMatchObject({ plan: 'free', status: 'inactive' });
    expect(await deps.store.halted()).toBe(true);
    await expect(run()).rejects.toThrow('applies_halted');
  });
  it('refuses rollback over a subsequent legitimate entitlement write', async () => {
    await run();
    const rollbackHash = rollbackDigest(manifest, purchase, await deps.store.row(manifest));
    await isolated.redis.set(`er:entitlement:${identity.email}`, { ...manifest.expectedEntitlement, status: 'canceled', updatedAt: 'later' });
    await expect(run('rollback', approved(manifest, 'rollback', { rollbackHash }))).rejects.toThrow('rollback_entitlement_changed');
  });
  it('enforces receipt freshness and rate limits without expiring the no-repurchase hold', async () => {
    await expect(issueRecoveryReceipt(identity, Date.now() - 600_001)).rejects.toThrow('reauthentication_required');
    await issueRecoveryReceipt(identity, Date.now());
    await issueRecoveryReceipt(identity, Date.now());
    await expect(issueRecoveryReceipt(identity, Date.now())).rejects.toThrow('rate_limited');
    const pending = await isolated.redis.get(identityKey('pending', identity.accountId));
    expect(pending).toBeTruthy();
    expect(await isolated.raw.ttl(identityKey('pending', identity.accountId))).toBe(-1);
  });
});
