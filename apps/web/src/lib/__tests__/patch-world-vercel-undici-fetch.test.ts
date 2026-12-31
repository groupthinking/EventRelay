import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  patchFile,
  patchInstalledWorldVercel,
  patchSource,
  patchWorldLocalSource,
  resolveWorldLocalRoot,
  resolveWorldVercelRoot,
} from '../../../scripts/patch-world-vercel-undici-fetch.mjs';

const VERCELIGNORE = fs.readFileSync(
  path.resolve(import.meta.dirname, '../../../../../.vercelignore'),
  'utf8',
);

const FIXTURE = `import { getDispatcher } from './http-client.js';
export async function doRequest(request) {
  const response = await fetch(request, {
    dispatcher: getDispatcher(),
  });
  return response;
}
`;

const QUEUE_FIXTURE = `import { getDispatcher } from './http-client.js';
export function createQueue(config) {
  return new QueueClient({
    region: 'iad1',
    dispatcher: getDispatcher(config),
  });
}
`;

const LOCAL_QUEUE_FIXTURE = `import { Agent } from 'undici';
export async function deliver(url, httpAgent) {
  return (response = await fetch(createWorkflowUrl(url), {
    method: 'POST',
    dispatcher: httpAgent,
  }));
}
`;

const LOCAL_QUEUE_URL_FIXTURE = `import { Agent } from 'undici';
export async function deliver(url, httpAgent) {
  return (response = await fetch(url, {
    method: 'POST',
    dispatcher: httpAgent,
  }));
}
`;

// world-vercel 5.13.2 no longer awaits fetch inline. It assigns the pending
// promise and races it against a headers deadline further down.
const UTILS_5_13_FIXTURE = `import { getDispatcher } from './http-client.js';
export async function makeRequest(url, config) {
  const undiciRequest = new Request(url);
  const undiciDispatcher = getDispatcher(config);
  const pending = fetch(undiciRequest, {
    dispatcher: undiciDispatcher,
  });
  return await Promise.race([pending]);
}
`;

describe('patch-world-vercel-undici-fetch (issue #1538)', () => {
  it('externalizes undici and world-vercel so webpack cannot split them', () => {
    const config = fs.readFileSync(
      path.resolve(import.meta.dirname, '../../../next.config.js'),
      'utf8',
    );
    expect(config).toMatch(
      /serverExternalPackages:\s*\[[^\]]*'undici'[^\]]*'@workflow\/world-vercel'/,
    );
  });

  it('does not let .vercelignore delete apps/web/scripts', () => {
    const patterns = VERCELIGNORE.split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
    expect(patterns).not.toContain('scripts/');
    expect(patterns).toContain('/scripts/');
  });

  it('keeps global fetch and drops dispatcher', () => {
    const { src, result } = patchSource(FIXTURE);
    expect(result).toBe('patched');
    expect(src).toContain('await fetch(request, {');
    expect(src).not.toContain('undiciFetch');
    expect(src).not.toContain('dispatcher');
  });

  it('drops the dispatcher from queue client options without a direct fetch call', () => {
    const { src, result } = patchSource(QUEUE_FIXTURE);
    expect(result).toBe('patched');
    expect(src).not.toMatch(/dispatcher:\s*getDispatcher/);
  });

  it('pairs world-local fetch with its npm Agent and preserves dispatcher settings', () => {
    const { src, result } = patchWorldLocalSource(LOCAL_QUEUE_FIXTURE);
    expect(result).toBe('patched');
    expect(src).toContain("import { Agent, fetch as undiciFetch } from 'undici';");
    expect(src).toContain('undiciFetch(createWorkflowUrl(url)');
    expect(src).toMatch(/dispatcher:\s*httpAgent/);

    const twice = patchWorldLocalSource(src);
    expect(twice.result).toBe('already-patched');
    expect(twice.src).toBe(src);
  });

  it('rewrites newer world-local url fetches to undiciFetch', () => {
    const { src, result } = patchWorldLocalSource(LOCAL_QUEUE_URL_FIXTURE);
    expect(result).toBe('patched');
    expect(src).toContain("import { Agent, fetch as undiciFetch } from 'undici';");
    expect(src).toContain('undiciFetch(url, {');
    expect(src).toMatch(/dispatcher:\s*httpAgent/);
  });

  it('undoes a prior undiciFetch rename so Request objects still work', () => {
    const renamed = `import { fetch as undiciFetch } from 'undici';\n${FIXTURE.replaceAll('await fetch(', 'await undiciFetch(')}`;
    const { src, result } = patchSource(renamed);
    expect(result).toBe('patched');
    expect(src).toContain('await fetch(request, {');
    expect(src).not.toContain('undiciFetch');
    expect(src).not.toContain('dispatcher');
  });

  it('strips the 5.13.2 undici dispatcher from the pending fetch call', () => {
    const { src, result } = patchSource(UTILS_5_13_FIXTURE);
    expect(result).toBe('patched');
    expect(src).toContain('fetch(undiciRequest, {');
    expect(src).not.toContain('undiciFetch');
    expect(src).not.toMatch(/dispatcher:\s*undiciDispatcher/);
    expect(src).not.toMatch(/dispatcher:\s*getDispatcher/);

    const twice = patchSource(src);
    expect(twice.result).toBe('already-patched');
    expect(twice.src).toBe(src);
  });

  it('is idempotent', () => {
    const once = patchSource(FIXTURE);
    const twice = patchSource(once.src);
    expect(twice.result).toBe('already-patched');
    expect(twice.src).toBe(once.src);
  });

  it('leaves files without the WDK call site alone', () => {
    const { src, result } = patchSource("export const ping = () => 'ok';\n");
    expect(result).toBe('no-fetch-call');
    expect(src).toBe("export const ping = () => 'ok';\n");
  });

  it('writes the rewrite to disk', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-vercel-patch-'));
    const file = path.join(dir, 'utils.js');
    fs.writeFileSync(file, FIXTURE);
    expect(patchFile(file)).toBe('patched');
    expect(patchFile(file)).toBe('already-patched');
    const written = fs.readFileSync(file, 'utf8');
    expect(written).toContain('await fetch(');
    expect(written).not.toContain('dispatcher');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('installed @workflow/world-vercel call sites drop dispatcher', () => {
    const results = patchInstalledWorldVercel();
    expect(results).not.toContain('not-installed');
    const pkgRoot = resolveWorldVercelRoot();
    expect(pkgRoot).toBeTruthy();
    const utils = fs.readFileSync(
      path.join(pkgRoot as string, 'dist', 'utils.js'),
      'utf8',
    );
    const httpCore = fs.readFileSync(
      path.join(pkgRoot as string, 'dist', 'http-core.js'),
      'utf8',
    );
    const queue = fs.readFileSync(
      path.join(pkgRoot as string, 'dist', 'queue.js'),
      'utf8',
    );
    const localRoot = resolveWorldLocalRoot();
    expect(localRoot).toBeTruthy();
    const localQueue = fs.readFileSync(
      path.join(localRoot as string, 'dist', 'queue.js'),
      'utf8',
    );
    // world-vercel 4.x awaited `fetch(` inline; 5.x issues `fetch(url, {...})`
    // from instrumentedFetch and awaits the pending promise further down.
    // 5.13.2 utils.js uses `fetch(undiciRequest, {...})` the same way. Either
    // form must stay on global/Next fetch (not undici's).
    expect(
      utils.includes('await fetch(') || utils.includes('fetch(undiciRequest'),
    ).toBe(true);
    expect(httpCore).toMatch(/\bfetch\(url,/);
    expect(httpCore).not.toContain('undiciFetch');
    expect(utils).not.toContain('undiciFetch');
    expect(utils).not.toMatch(/dispatcher:\s*getDispatcher/);
    expect(utils).not.toMatch(/dispatcher:\s*undiciDispatcher/);
    expect(httpCore).not.toMatch(/^\s*dispatcher,\s*$/m);
    expect(queue).not.toMatch(/dispatcher:\s*getDispatcher/);
    expect(localQueue).toContain("fetch as undiciFetch } from 'undici'");
    // world-local 4.2.x patches fetch(createWorkflowUrl(...)). Newer builds
    // deliver via nodeHttpFetch / fetch(url, { dispatcher: httpAgent }).
    const patchedLegacy = localQueue.includes('undiciFetch(createWorkflowUrl(');
    const patchedUrl = localQueue.includes('undiciFetch(url');
    const nodeHttp = localQueue.includes('nodeHttpFetch');
    expect(patchedLegacy || patchedUrl || nodeHttp).toBe(true);
    expect(localQueue).toMatch(/dispatcher:\s*httpAgent/);
  });
});
