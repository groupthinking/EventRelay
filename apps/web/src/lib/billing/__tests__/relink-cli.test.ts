import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

it('defaults to read-only inventory, refuses unverified targets, and emits a private HOLD report', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'relink-cli-fixture-'));
  const policyPath = path.join(directory, 'policy.json');
  const outputPath = path.join(directory, 'report.json');
  const { publicKey } = generateKeyPairSync('ed25519');
  await writeFile(policyPath, JSON.stringify({
    target: { projectId: 'fixture-project', environment: 'development', stripeAccount: 'acct_fixture', livemode: false, redisOrigin: 'https://fixture.invalid' },
    targetVerificationRef: 'fixture:target', authority: { keyId: 'hayden', publicKey: publicKey.export({ format: 'pem', type: 'spki' }), enrollmentRef: 'fixture:enrollment' },
    products: [{ price: 'price_fixture', product: 'prod_fixture', currency: 'usd' }],
  }), { mode: 0o600 });
  try {
    const result = await promisify(execFile)(process.execPath, ['--import', 'tsx', 'scripts/relink-legacy-subscribers.ts', '--policy', policyPath, '--output', outputPath], {
      cwd: process.cwd(), timeout: 10_000,
      // No inherited provider credentials: this smoke check must stop before networking.
      env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'test' },
    }).then(() => ({ code: 0, stderr: '' }), (error: { code: number; stderr: string }) => error);
    expect(result.code).toBe(1);
    expect(result.stderr).not.toContain('fixture-project');
    expect(JSON.parse(await readFile(outputPath, 'utf8'))).toMatchObject({ classification: 'HOLD', reason: 'target_not_verified' });
  } finally { await rm(directory, { recursive: true, force: true }); }
});
