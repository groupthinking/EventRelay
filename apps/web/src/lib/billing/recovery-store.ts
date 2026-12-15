import { createHash, randomBytes } from 'node:crypto';
import type { Redis } from '@upstash/redis';
import { createUpstashRedisClient } from './upstash-client';
import type { BillingIdentity } from './billing-context';

export const recoveryKey = (kind: string, id: string) => `er:billing-recovery:v1:${kind}:${id}`;
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const identityKey = (kind: string, value: string) => recoveryKey(kind, digest(value));
export const RECEIPT_TTL_SECONDS = 24 * 60 * 60;
export const OAUTH_FRESHNESS_MS = 10 * 60 * 1000;

export async function recoveryRedis(): Promise<Redis> {
  const redis = await createUpstashRedisClient();
  if (!redis) throw new Error('billing_storage_unavailable');
  return redis;
}

export const JSON_EQUAL_LUA = `
local function equal(a, b)
  if type(a) ~= type(b) then return false end
  if type(a) ~= 'table' then return a == b end
  for k, v in pairs(a) do if not equal(v, b[k]) then return false end end
  for k, _ in pairs(b) do if a[k] == nil then return false end end
  return true
end
local function matches(raw, expected)
  return equal(raw and cjson.decode(raw) or cjson.null, cjson.decode(expected))
end
`;

export type RecoveryReceipt = BillingIdentity & {
  hash: string;
  issuedAt: number;
  expiresAt: number;
  oauthVerifiedAt: number;
  consumedBy?: string;
};
export type PendingRecovery = BillingIdentity & { receiptHash: string; state: 'pending' | 'held'; expiresAt: number };

export const ISSUE_RECEIPT_LUA = `
if redis.call('EXISTS', KEYS[4]) == 1 then return 'review_pending' end
local n = redis.call('INCR', KEYS[3])
if n == 1 then redis.call('EXPIRE', KEYS[3], 3600) end
if n > 3 then return 'rate_limited' end
local previous = redis.call('GET', KEYS[2])
if previous then
  local p = cjson.decode(previous)
  redis.call('DEL', ARGV[4] .. p.receiptHash)
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3])
redis.call('SET', KEYS[2], ARGV[2])
return 'ok'
`;

export async function issueRecoveryReceipt(identity: BillingIdentity, oauthVerifiedAt: number, now = Date.now()) {
  if (!Number.isSafeInteger(oauthVerifiedAt) || oauthVerifiedAt > now || now - oauthVerifiedAt > OAUTH_FRESHNESS_MS) {
    throw new Error('reauthentication_required');
  }
  const redis = await recoveryRedis();
  const receipt = randomBytes(32).toString('hex');
  const hash = digest(receipt);
  const expiresAt = now + RECEIPT_TTL_SECONDS * 1000;
  const record: RecoveryReceipt = { ...identity, hash, issuedAt: now, expiresAt, oauthVerifiedAt };
  const pending: PendingRecovery = { ...identity, receiptHash: hash, expiresAt, state: 'pending' };
  const result = await redis.eval<unknown[], string>(ISSUE_RECEIPT_LUA, [
    recoveryKey('receipt', hash), identityKey('pending', identity.accountId),
    identityKey('rate', identity.accountId), identityKey('lock-account', identity.accountId),
  ], [JSON.stringify(record), JSON.stringify(pending), RECEIPT_TTL_SECONDS, recoveryKey('receipt', '')]);
  if (result !== 'ok') throw new Error(result);
  return { receipt, expiresAt };
}

export async function getPendingRecovery(accountId: string): Promise<PendingRecovery | null> {
  const redis = await recoveryRedis();
  return redis.get<PendingRecovery>(identityKey('pending', accountId));
}

export async function hasRecoveryReservation(identity: BillingIdentity): Promise<boolean> {
  const redis = await createUpstashRedisClient();
  if (!redis) {
    if (process.env.NODE_ENV === 'production') throw new Error('billing_storage_unavailable');
    return false;
  }
  return Boolean(await redis.eval<unknown[], number>("return redis.call('EXISTS', KEYS[1], KEYS[2])", [
    identityKey('lock-email', identity.email), identityKey('lock-account', identity.accountId),
  ], []));
}

export async function deferRelinkingSubscription(subscriptionId: string): Promise<void> {
  const redis = await createUpstashRedisClient();
  if (!redis) {
    if (process.env.NODE_ENV === 'production') throw new Error('billing_storage_unavailable');
    return;
  }
  const deferred = await redis.eval<unknown[], number>(`
    if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
    redis.call('INCR', KEYS[2])
    return 1
  `, [identityKey('lock-subscription', subscriptionId), identityKey('epoch', subscriptionId)], []);
  if (deferred) throw new Error('billing_recovery_in_progress');
}
