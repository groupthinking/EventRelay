import type { Redis } from '@upstash/redis';
import {
  readEntitlementFromFile,
  writeEntitlementToFile,
  resetEntitlementFileStoreForTests,
} from './entitlement-file-store';
import { resolveUpstashRedisCredentials } from './redis-credentials';
import { createUpstashRedisClient } from './upstash-client';
import { identityKey, JSON_EQUAL_LUA } from './recovery-store';

export type PlanTier = 'free' | 'pro';

export type EntitlementRecord = {
  // Absent on legacy records, which must never authorize account access.
  accountId?: string;
  email: string;
  plan: PlanTier;
  status: 'active' | 'trialing' | 'canceled' | 'past_due' | 'inactive';
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  leadModel: string;
  updatedAt: string;
};

const memoryStore = new Map<string, EntitlementRecord>();

let redisPromise: Promise<Redis | null> | null = null;

export function assertEntitlementDurability(): void {
  if (process.env.NODE_ENV !== 'production') return;
  if (resolveUpstashRedisCredentials()) {
    return;
  }
  throw new Error(
    'Durable entitlement storage is not configured in production. Set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (or the KV_REST_API_URL + KV_REST_API_TOKEN provided by the Vercel Upstash integration) for cross-instance entitlement durability',
  );
}

async function getRedis(): Promise<Redis | null> {
  if (redisPromise) return redisPromise;
  redisPromise = createUpstashRedisClient();
  return redisPromise;
}

export function normalizeBillingEmail(email: string): string {
  return email.trim().toLowerCase();
}

function entitlementKey(email: string): string {
  return `er:entitlement:${normalizeBillingEmail(email)}`;
}

export async function getEntitlement(email: string): Promise<EntitlementRecord | null> {
  const normalized = normalizeBillingEmail(email);
  const redis = await getRedis();
  if (redis) {
    // No file fallback after a durable miss or outage: it could resurrect revoked access.
    return redis.eval<unknown[], EntitlementRecord | null>(`
      if redis.call('EXISTS', KEYS[1]) == 1 then return nil end
      return redis.call('GET', KEYS[2])
    `, [identityKey('lock-email', normalized), entitlementKey(normalized)], []);
  }
  if (process.env.NODE_ENV === 'production') throw new Error('billing_storage_unavailable');

  const fromFile = await readEntitlementFromFile(normalized);
  if (fromFile) {
    memoryStore.set(normalized, fromFile);
    return fromFile;
  }

  return memoryStore.get(normalized) ?? null;
}

export const SAVE_ENTITLEMENT_LUA = JSON_EQUAL_LUA + `
for i = 2, 5 do
  if redis.call('EXISTS', KEYS[i]) == 1 then return 'reserved' end
end
local current = redis.call('GET', KEYS[1])
if not matches(current, ARGV[1]) then return 'stale' end
local next = cjson.decode(ARGV[2])
if current then
  local old = cjson.decode(current)
  if old.accountId and old.accountId ~= next.accountId then return 'owner_conflict' end
  if not old.accountId and old.stripeSubscriptionId then return 'legacy_requires_recovery' end
  if old.stripeSubscriptionId and old.stripeSubscriptionId ~= next.stripeSubscriptionId then return 'purchase_conflict' end
end
local owner = redis.call('GET', KEYS[6])
if owner and owner ~= next.accountId then return 'owner_conflict' end
redis.call('SET', KEYS[1], ARGV[2])
if next.accountId and next.stripeSubscriptionId then redis.call('SET', KEYS[6], next.accountId) end
return 'ok'
`;

export async function saveEntitlement(record: EntitlementRecord, expected?: EntitlementRecord | null): Promise<EntitlementRecord> {
  assertEntitlementDurability();
  const normalized = normalizeBillingEmail(record.email);
  const stored: EntitlementRecord = {
    ...record,
    email: normalized,
    updatedAt: new Date().toISOString(),
  };
  const redis = await getRedis();
  if (!redis && process.env.NODE_ENV === 'production') throw new Error('billing_storage_unavailable');
  const previous = expected === undefined ? await getEntitlement(normalized) : expected;
  if (redis) {
    const result = await redis.eval<unknown[], string>(SAVE_ENTITLEMENT_LUA, [
      entitlementKey(normalized), identityKey('lock-email', normalized),
      identityKey('lock-account', record.accountId ?? ''),
      identityKey('lock-customer', record.stripeCustomerId ?? ''),
      identityKey('lock-subscription', record.stripeSubscriptionId ?? ''),
      identityKey('owner', record.stripeSubscriptionId ?? ''),
    ], [JSON.stringify(previous), JSON.stringify(stored)]);
    if (result !== 'ok') throw new Error(`entitlement_${result}`);
    return stored;
  }

  const actual = await getEntitlement(normalized);
  if (JSON.stringify(actual) !== JSON.stringify(previous)) throw new Error('entitlement_stale');
  if (actual?.accountId && actual.accountId !== stored.accountId) throw new Error('entitlement_owner_conflict');
  if (actual && !actual.accountId && actual.stripeSubscriptionId) throw new Error('entitlement_legacy_requires_recovery');
  await writeEntitlementToFile(stored);
  memoryStore.set(normalized, stored);
  return stored;
}

export async function isProSubscriber(email: string | undefined | null): Promise<boolean> {
  if (!email?.trim()) return false;
  const ent = await getEntitlement(email);
  return ent?.plan === 'pro' && (ent.status === 'active' || ent.status === 'trialing');
}

export function resetEntitlementStoreForTests(): void {
  memoryStore.clear();
  redisPromise = null;
  resetEntitlementFileStoreForTests();
}
