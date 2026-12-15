import { RelinkStore, type RelinkJournal } from './relink-journal';
import { canonical, classifyPurchase, hashObject, validateManifest, verifyApproval, type PurchaseSnapshot, type RelinkApproval, type RelinkManifest, type RelinkPolicy } from './relink-manifest';
import type { RelinkProvider } from './relink-stripe';

export type RelinkDependencies = {
  store: RelinkStore; provider: RelinkProvider; policy: RelinkPolicy;
  verifyTarget(): Promise<void>;
  verifyUniquePurchase(manifest: RelinkManifest): Promise<void>;
};
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const patchedPurchase = (m: RelinkManifest): PurchaseSnapshot => ({ ...m.purchase, metadata: { ...m.purchase.metadata, ...m.metadataPatch } });
const restoredMetadata = (m: RelinkManifest, current: Record<string, string>) => {
  const restored = { ...current };
  for (const key of Object.keys(m.metadataPatch)) {
    if (key in m.purchase.metadata) restored[key] = m.purchase.metadata[key];
    else delete restored[key];
  }
  return restored;
};

export function rollbackDigest(m: RelinkManifest, purchase: PurchaseSnapshot, row: unknown): string {
  // Normalize only this operation's fields so an uncertain successful rollback can resume.
  return hashObject({ manifest: hashObject(m), row, purchase: { ...purchase, metadata: restoredMetadata(m, purchase.metadata) } });
}

export async function executeRelink(input: unknown, approval: unknown, scope: RelinkApproval['scope'], deps: RelinkDependencies): Promise<RelinkJournal> {
  const { store, provider, policy } = deps;
  // A newly signed reconcile/rollback approval can recover an old durable operation.
  const parsed = scope === 'apply' ? validateManifest(input, policy) :
    validateManifest(input, policy, (input as RelinkManifest).createdAt);
  const authorization = verifyApproval(parsed, approval, policy, scope);
  await deps.verifyTarget();
  if (await provider.account() !== policy.target.stripeAccount) throw new Error('stripe_account_mismatch');
  const existing = await store.get(parsed.operationId);
  if (scope !== 'apply' && (!existing || existing.digest !== hashObject(parsed))) throw new Error('operation_missing');
  if (scope === 'apply' && await store.halted()) throw new Error('applies_halted');
  const started = existing ?? await store.start(parsed);
  if (started.digest !== hashObject(parsed)) throw new Error('operation_conflict');

  return store.withLease(parsed, async (lease) => {
    let journal = await store.get(parsed.operationId);
    if (!journal || journal.digest !== hashObject(parsed)) throw new Error('operation_conflict');
    const m = journal.manifest;
    try {
      if (scope === 'rollback') {
        if (journal.stage === 'rolled_back') return journal;
        const row = await store.row(m);
        if (!same(row, m.legacy) && !same(row, m.expectedEntitlement)) throw new Error('rollback_entitlement_changed');
        let purchase = await provider.snapshot(m.purchase.subscriptionId);
        if (!authorization.rollbackHash || rollbackDigest(m, purchase, row) !== authorization.rollbackHash) throw new Error('rollback_approval_mismatch');
        const owned = Object.entries(m.metadataPatch).every(([key, value]) => purchase.metadata[key] === value);
        const restored = same(purchase.metadata, restoredMetadata(m, purchase.metadata));
        if (!owned && !restored) throw new Error('rollback_metadata_changed');
        if (journal.stage !== 'rollback_pending') journal = await store.beginRollback(journal, lease);
        journal = await store.refreshEpoch(journal, lease);
        if (!restored) {
          const patch = Object.fromEntries(Object.keys(m.metadataPatch).map((key) => [key, m.purchase.metadata[key] ?? '']));
          await store.assertLease(m, lease);
          await provider.updateMetadata(m.purchase.subscriptionId, patch, `relink:${m.operationId}:rollback:${authorization.rollbackHash}`);
        }
        purchase = await provider.snapshot(m.purchase.subscriptionId);
        if (!same(purchase.metadata, restoredMetadata(m, purchase.metadata)) || rollbackDigest(m, purchase, row) !== authorization.rollbackHash) throw new Error('rollback_verification_failed');
        // Never restore the old Pro flag. Ownership evidence and journal remain available.
        const safeRow = { ...m.legacy, plan: 'free' as const, status: 'inactive' as const, updatedAt: new Date().toISOString() };
        return await store.advance(journal, 'rolled_back', lease, row!, safeRow);
      }
      if (journal.stage === 'rollback_pending' || journal.stage === 'rolled_back') throw new Error('operation_rolled_back');
      if (journal.stage === 'reconciled') {
        const current = await provider.snapshot(m.purchase.subscriptionId);
        const row = await store.row(m);
        if (!same(current, patchedPurchase(m)) || !same(row, m.expectedEntitlement)) throw new Error('completed_state_changed');
        return journal;
      }
      if (journal.stage === 'approved') {
        if (scope !== 'apply') throw new Error('reservation_required');
        await deps.verifyUniquePurchase(m);
        if (!same(await provider.snapshot(m.purchase.subscriptionId), m.purchase)) throw new Error('provider_precondition_changed');
        journal = await store.reserve(journal, lease);
      }
      journal = await store.refreshEpoch(journal, lease);
      await deps.verifyUniquePurchase(m);
      let purchase = await provider.snapshot(m.purchase.subscriptionId);
      if (classifyPurchase(purchase, policy, m.evidence.exceptionRef).classification !== 'PASS') throw new Error('current_eligibility_hold');
      const wanted = patchedPurchase(m);
      if (journal.stage === 'reserved') {
        if (!same(purchase, wanted)) {
          if (scope !== 'apply') throw new Error('metadata_not_applied');
          if (await store.halted()) throw new Error('applies_halted');
          if (!same(purchase, m.purchase)) throw new Error('provider_precondition_changed');
          if (!same(await store.row(m), m.legacy)) throw new Error('entitlement_changed');
          await store.assertLease(m, lease);
          // Re-read before EVERY retry, including after provider idempotency retention expires.
          await provider.updateMetadata(m.purchase.subscriptionId, m.metadataPatch, `relink:${m.operationId}:${journal.digest}`);
          purchase = await provider.snapshot(m.purchase.subscriptionId);
        }
        if (!same(purchase, wanted)) throw new Error('metadata_verification_failed');
        journal = await store.advance(journal, 'stripe_verified', lease, m.legacy);
      }
      if (!same(purchase, wanted)) throw new Error('provider_precondition_changed');
      if (journal.stage === 'stripe_verified') {
        journal = await store.advance(journal, 'entitlement_committed', lease, m.legacy, m.expectedEntitlement);
      }
      // Access remains denied while reservations exist. Only a second fresh provider read releases them.
      const finalPurchase = await provider.snapshot(m.purchase.subscriptionId);
      if (!same(finalPurchase, wanted) || classifyPurchase(finalPurchase, policy, m.evidence.exceptionRef).classification !== 'PASS') throw new Error('reconciliation_changed');
      return await store.advance(journal, 'reconciled', lease, m.expectedEntitlement);
    } catch (error) {
      // Reasons are controlled codes only; provider errors can contain customer data.
      await store.hold(journal, 'operator_review_required');
      throw error;
    }
  });
}
