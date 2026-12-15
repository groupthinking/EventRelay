import { lstat, open, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import Stripe from 'stripe';
import { recoveryRedis } from '../src/lib/billing/recovery-store';
import { resolveUpstashRedisCredentials } from '../src/lib/billing/redis-credentials';
import { policySchema, hashObject, type RelinkManifest } from '../src/lib/billing/relink-manifest';
import { stripeRelinkProvider } from '../src/lib/billing/relink-stripe';
import { classifyLegacy, createRelinkManifest, readEntitlementInventory, readRecoveryInventory, verifyUniquePurchase } from '../src/lib/billing/relink-inventory';
import { RelinkStore } from '../src/lib/billing/relink-journal';
import { executeRelink, rollbackDigest } from '../src/lib/billing/relink-executor';

const HELP = 'Operator-only recovery: --mode inventory|dry-run|apply|reconcile|rollback --policy /restricted/policy.json --output /restricted/report.json [--input /restricted/case-or-manifest.json] [--approval /restricted/signed-approval.json]. Default: inventory. No implicit environment loading. Outputs are private and never overwritten. Authority enrollment, environment verification, and live execution require separate approval.';

async function restrictedPath(file: string, existing: boolean): Promise<string> {
  if (!path.isAbsolute(file)) throw new Error('absolute_restricted_path_required');
  const parent = await realpath(path.dirname(file));
  const repository = await realpath(path.resolve(import.meta.dirname, '../../..'));
  if (parent === repository || parent.startsWith(repository + path.sep)) throw new Error('reports_must_stay_outside_git');
  const directory = await lstat(parent);
  if (!directory.isDirectory() || directory.mode & 0o077 || directory.uid !== process.getuid?.()) throw new Error('private_operator_directory_required');
  const resolved = path.join(parent, path.basename(file));
  if (existing) {
    const info = await lstat(resolved);
    if (!info.isFile() || info.isSymbolicLink() || info.mode & 0o077 || info.uid !== process.getuid?.() || info.size > 5_000_000) throw new Error('private_operator_file_required');
  }
  return resolved;
}
const readRestricted = async (file: string) => JSON.parse(await readFile(await restrictedPath(file, true), 'utf8')) as unknown;

async function main() {
  const { values } = parseArgs({ options: {
    mode: { type: 'string', default: 'inventory' }, policy: { type: 'string' }, output: { type: 'string' },
    input: { type: 'string' }, approval: { type: 'string' }, help: { type: 'boolean' },
  }, strict: true });
  if (values.help) { console.info(HELP); return; }
  const mode = values.mode;
  if (!['inventory', 'dry-run', 'apply', 'reconcile', 'rollback'].includes(mode) || !values.policy || !values.output) throw new Error('explicit_policy_and_output_required');
  const policy = policySchema.parse(await readRestricted(values.policy));
  const output = await restrictedPath(values.output, false);
  const verifyTarget = async () => {
    const credentials = resolveUpstashRedisCredentials();
    if (!credentials || new URL(credentials.url).origin !== policy.target.redisOrigin ||
        process.env.VERCEL_PROJECT_ID !== policy.target.projectId || process.env.VERCEL_ENV !== policy.target.environment) throw new Error('target_not_verified');
    const key = process.env.STRIPE_SECRET_KEY ?? '';
    const expected = policy.target.livemode ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/;
    if (!expected.test(key)) throw new Error('stripe_mode_mismatch');
  };
  const file = await open(output, 'wx', 0o600);
  try {
  await verifyTarget();
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { timeout: 20_000, maxNetworkRetries: 0 });
  const provider = stripeRelinkProvider(stripe);
  if (await provider.account() !== policy.target.stripeAccount) throw new Error('stripe_account_mismatch');
  const redis = await recoveryRedis();
  let report: unknown;
  if (mode === 'inventory') {
    const inventory = await readEntitlementInventory(redis);
    const cases = [];
    for (const { key, record } of inventory.rows) {
      if (record.accountId) continue;
      const duplicates = inventory.rows.filter(({ record: other }) => record.stripeSubscriptionId && other.stripeSubscriptionId === record.stripeSubscriptionId);
      cases.push({ key, record, verdict: duplicates.length > 1
        ? { classification: 'ESCALATE', reasons: ['duplicate_purchase_mapping'] }
        : await classifyLegacy(record, provider, policy) });
    }
    const missing = [];
    let startingAfter: string | undefined;
    let stripeComplete = false;
    for (let page = 0; page < 50; page++) {
      const subscriptions = await stripe.subscriptions.list({ status: 'all', limit: 100, starting_after: startingAfter });
      for (const sub of subscriptions.data) {
        const relevant = sub.metadata.plan === 'pro' || sub.items.data.some((item) => policy.products.some((product) => product.price === item.price.id));
        if (relevant && !inventory.rows.some(({ record }) => record.stripeSubscriptionId === sub.id)) missing.push({ subscriptionId: sub.id, classification: 'HOLD', reasons: ['missing_local_record'] });
      }
      if (!subscriptions.has_more) { stripeComplete = true; break; }
      startingAfter = subscriptions.data.at(-1)?.id;
      if (!startingAfter) break;
    }
    const recovery = await readRecoveryInventory(redis);
    report = { target: policy.target, complete: inventory.complete && stripeComplete && recovery.complete && !inventory.invalidKeys.length, invalidKeys: inventory.invalidKeys, cases, missing, recovery: recovery.records };
  } else {
    if (!values.input) throw new Error('input_required');
    const input = await readRestricted(values.input);
    if (mode === 'dry-run') {
      const manifest = await createRelinkManifest(input, redis, provider, policy);
      report = { classification: 'PASS', manifest, digest: hashObject(manifest), note: 'PASS means eligible for explicit signature review, not permission to apply.' };
    } else {
      if (!values.approval) throw new Error('signed_approval_required');
      const manifest = input as RelinkManifest;
      const journal = await executeRelink(manifest, await readRestricted(values.approval), mode as 'apply' | 'reconcile' | 'rollback', {
        store: new RelinkStore(redis), provider, policy, verifyTarget,
        verifyUniquePurchase: (m) => verifyUniquePurchase(redis, m),
      });
      report = { classification: journal.stage === 'reconciled' ? 'PASS' : 'HOLD', journal,
        rollbackHash: rollbackDigest(manifest, await provider.snapshot(manifest.purchase.subscriptionId), await new RelinkStore(redis).row(manifest)) };
    }
  }
  await file.writeFile(JSON.stringify(report, null, 2));
  console.info(JSON.stringify({ mode, reportWritten: true }));
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const reason = /^[a-z_]{3,80}$/.test(message) ? message : 'provider_or_validation_error';
    await file.writeFile(JSON.stringify({ classification: 'HOLD', reason, note: 'Inspect the durable journal before retrying; an external effect may have succeeded.' }, null, 2));
    throw error;
  } finally { await file.close(); }
}

main().catch((error: unknown) => {
  // Never print provider exceptions, manifests, emails, keys, receipts, or file contents.
  console.error(JSON.stringify({ classification: 'HOLD', reason: 'operator_review_required', errorType: error instanceof Error ? error.name : 'unknown' }));
  process.exitCode = 1;
});
