import { randomUUID } from 'node:crypto';
import type { Redis } from '@upstash/redis';
import type { EntitlementRecord } from './entitlement-store';
import { identityKey, JSON_EQUAL_LUA, recoveryKey } from './recovery-store';
import { hashObject, type RelinkManifest } from './relink-manifest';

export type RelinkStage = 'approved' | 'reserved' | 'stripe_verified' | 'entitlement_committed' | 'reconciled' | 'rollback_pending' | 'rolled_back';
export type RelinkJournal = {
  manifest: RelinkManifest; digest: string; stage: RelinkStage; revision: number;
  epoch: number; heldReason?: string; updatedAt: number;
};
export const relinkLocks = (m: RelinkManifest) => [
  identityKey('lock-account', m.identity.accountId), identityKey('lock-email', m.identity.email),
  identityKey('lock-customer', m.purchase.customerId), identityKey('lock-subscription', m.purchase.subscriptionId),
];
const rowKey = (m: RelinkManifest) => `er:entitlement:${m.identity.email}`;
export const HALT_KEY = recoveryKey('control', 'halt');

export const RESERVE_RELINK_LUA = JSON_EQUAL_LUA + `
if redis.call('EXISTS', KEYS[9]) == 1 then return 'applies_halted' end
if redis.call('GET', KEYS[10]) ~= ARGV[4] then return 'lease_lost' end
if not matches(redis.call('GET', KEYS[1]), ARGV[1]) then return 'journal_changed' end
if not matches(redis.call('GET', KEYS[2]), ARGV[3]) then return 'snapshot_changed' end
local journal = cjson.decode(ARGV[2])
local m = journal.manifest
for i = 3, 6 do if redis.call('EXISTS', KEYS[i]) == 1 then return 'reservation_conflict' end end
local receipt = redis.call('GET', KEYS[7])
if not receipt then return 'receipt_expired' end
receipt = cjson.decode(receipt)
if receipt.consumedBy or receipt.expiresAt <= tonumber(ARGV[5]) or receipt.accountId ~= m.identity.accountId or receipt.email ~= m.identity.email or receipt.hash ~= m.receiptHash then return 'receipt_invalid' end
local pending = redis.call('GET', KEYS[8])
if not pending or cjson.decode(pending).receiptHash ~= m.receiptHash then return 'receipt_replaced' end
local owner = redis.call('GET', KEYS[11])
if owner then return 'ownership_conflict' end
for i = 3, 6 do redis.call('SET', KEYS[i], m.operationId) end
receipt.consumedBy = m.operationId
redis.call('SET', KEYS[7], cjson.encode(receipt))
redis.call('SET', KEYS[1], ARGV[2])
return 'ok'
`;

export const ADVANCE_RELINK_LUA = JSON_EQUAL_LUA + `
if redis.call('GET', KEYS[8]) ~= ARGV[3] then return 'lease_lost' end
if not matches(redis.call('GET', KEYS[1]), ARGV[1]) then return 'journal_changed' end
local next = cjson.decode(ARGV[2])
local m = next.manifest
for i = 3, 6 do if redis.call('GET', KEYS[i]) ~= m.operationId then return 'reservation_lost' end end
if tonumber(redis.call('GET', KEYS[7]) or '0') ~= next.epoch then return 'webhook_race' end
if not matches(redis.call('GET', KEYS[2]), ARGV[4]) then return 'entitlement_changed' end
if ARGV[5] ~= '' then redis.call('SET', KEYS[2], ARGV[5]) end
redis.call('SET', KEYS[1], ARGV[2])
if next.stage == 'reconciled' or next.stage == 'rolled_back' then
  for i = 3, 6 do redis.call('DEL', KEYS[i]) end
  redis.call('SET', KEYS[10], m.identity.accountId)
  local pending = redis.call('GET', KEYS[9])
  if next.stage == 'reconciled' and pending and cjson.decode(pending).receiptHash == m.receiptHash then redis.call('DEL', KEYS[9]) end
end
return 'ok'
`;

export class RelinkStore {
  constructor(readonly redis: Redis) {}
  async get(operationId: string) { return this.redis.get<RelinkJournal>(recoveryKey('operation', operationId)); }
  async row(m: RelinkManifest) { return this.redis.get<EntitlementRecord>(rowKey(m)); }
  async epoch(m: RelinkManifest) { return Number(await this.redis.get(identityKey('epoch', m.purchase.subscriptionId)) ?? 0); }
  async halted() { return Boolean(await this.redis.get(HALT_KEY)); }
  async start(m: RelinkManifest): Promise<RelinkJournal> {
    const journal: RelinkJournal = { manifest: m, digest: hashObject(m), stage: 'approved', revision: 0, epoch: 0, updatedAt: Date.now() };
    await this.redis.set(recoveryKey('operation', m.operationId), journal, { nx: true });
    const existing = await this.get(m.operationId);
    if (!existing || existing.digest !== journal.digest) throw new Error('operation_conflict');
    return existing;
  }
  async withLease<T>(m: RelinkManifest, work: (lease: string) => Promise<T>): Promise<T> {
    const key = recoveryKey('runner', m.operationId);
    const lease = randomUUID();
    if (!await this.redis.set(key, lease, { nx: true, ex: 120 })) throw new Error('operation_busy');
    try { return await work(lease); }
    finally {
      await this.redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0", [key], [lease]);
    }
  }
  async assertLease(m: RelinkManifest, lease: string) {
    // Leave more than the provider request timeout before starting an external mutation.
    const remaining = await this.redis.eval<unknown[], number>("if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end return redis.call('PTTL', KEYS[1])", [recoveryKey('runner', m.operationId)], [lease]);
    if (remaining < 30_000) throw new Error('lease_expiring');
  }
  async reserve(journal: RelinkJournal, lease: string): Promise<RelinkJournal> {
    const m = journal.manifest;
    const next: RelinkJournal = { ...journal, stage: 'reserved', revision: journal.revision + 1, epoch: await this.epoch(m), updatedAt: Date.now() };
    const result = await this.redis.eval<unknown[], string>(RESERVE_RELINK_LUA, [
      recoveryKey('operation', m.operationId), rowKey(m), ...relinkLocks(m),
      recoveryKey('receipt', m.receiptHash), identityKey('pending', m.identity.accountId), HALT_KEY,
      recoveryKey('runner', m.operationId), identityKey('owner', m.purchase.subscriptionId),
    ], [JSON.stringify(journal), JSON.stringify(next), JSON.stringify(m.legacy), lease, Date.now()]);
    if (result !== 'ok') throw new Error(result);
    return next;
  }
  async advance(journal: RelinkJournal, stage: RelinkStage, lease: string, expected: EntitlementRecord, write?: EntitlementRecord): Promise<RelinkJournal> {
    const m = journal.manifest;
    const next: RelinkJournal = { ...journal, stage, revision: journal.revision + 1, epoch: journal.epoch, updatedAt: Date.now() };
    delete next.heldReason;
    const result = await this.redis.eval<unknown[], string>(ADVANCE_RELINK_LUA, [
      recoveryKey('operation', m.operationId), rowKey(m), ...relinkLocks(m),
      identityKey('epoch', m.purchase.subscriptionId), recoveryKey('runner', m.operationId),
      identityKey('pending', m.identity.accountId), identityKey('owner', m.purchase.subscriptionId),
    ], [JSON.stringify(journal), JSON.stringify(next), lease, JSON.stringify(expected), write ? JSON.stringify(write) : '']);
    if (result !== 'ok') throw new Error(result);
    return next;
  }
  async refreshEpoch(journal: RelinkJournal, lease: string): Promise<RelinkJournal> {
    const next = { ...journal, epoch: await this.epoch(journal.manifest), revision: journal.revision + 1, updatedAt: Date.now() };
    const ok = await this.redis.eval<unknown[], number>(JSON_EQUAL_LUA + `
      if redis.call('GET', KEYS[2]) ~= ARGV[3] or not matches(redis.call('GET', KEYS[1]), ARGV[1]) then return 0 end
      redis.call('SET', KEYS[1], ARGV[2]); return 1
    `, [recoveryKey('operation', journal.manifest.operationId), recoveryKey('runner', journal.manifest.operationId)], [JSON.stringify(journal), JSON.stringify(next), lease]);
    if (!ok) throw new Error('journal_changed');
    return next;
  }
  async beginRollback(journal: RelinkJournal, lease: string): Promise<RelinkJournal> {
    const m = journal.manifest;
    const next: RelinkJournal = { ...journal, stage: 'rollback_pending', revision: journal.revision + 1, epoch: await this.epoch(m), updatedAt: Date.now() };
    const result = await this.redis.eval<unknown[], string>(JSON_EQUAL_LUA + `
      if redis.call('GET', KEYS[7]) ~= ARGV[3] or not matches(redis.call('GET', KEYS[1]), ARGV[1]) then return 'journal_changed' end
      for i = 2, 5 do local owner = redis.call('GET', KEYS[i]); if owner and owner ~= ARGV[4] then return 'reservation_conflict' end end
      redis.call('SET', KEYS[6], ARGV[4])
      for i = 2, 5 do redis.call('SET', KEYS[i], ARGV[4]) end
      redis.call('SET', KEYS[1], ARGV[2]); return 'ok'
    `, [recoveryKey('operation', m.operationId), ...relinkLocks(m), HALT_KEY, recoveryKey('runner', m.operationId)], [JSON.stringify(journal), JSON.stringify(next), lease, m.operationId]);
    if (result !== 'ok') throw new Error(result);
    return next;
  }
  async hold(journal: RelinkJournal, reason: string) {
    const m = journal.manifest;
    // Do not clobber a completed/concurrently advanced journal when reporting a failed attempt.
    await this.redis.eval(JSON_EQUAL_LUA + `
      if not matches(redis.call('GET', KEYS[1]), ARGV[1]) then return 0 end
      redis.call('SET', KEYS[1], ARGV[2])
      local p = redis.call('GET', KEYS[2])
      if p then local value = cjson.decode(p); value.state = 'held'; redis.call('SET', KEYS[2], cjson.encode(value)) end
      return 1
    `, [recoveryKey('operation', m.operationId), identityKey('pending', m.identity.accountId)], [JSON.stringify(journal), JSON.stringify({ ...journal, heldReason: reason, updatedAt: Date.now() })]);
  }
}
