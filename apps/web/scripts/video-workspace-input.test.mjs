import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captionText, previewAssets } from './video-workspace-input.mjs';

test('caption text preserves literal comparisons and decodes each entity once', () => {
  assert.equal(captionText('1 < 2 > 0\n<c>OK</c><00:01:03.012> &amp;#39; &#39;'), "1 < 2 > 0 OK &#39; '");
  assert.equal(captionText('how&nbsp;to <i>read</i> &amp; write'), 'how to read & write');
});

test('the preview serves a fixed snapshot of the built page and JS/CSS only', t => {
  const root = mkdtempSync(join(tmpdir(), 'uvai-preview-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'index.html'), 'hello');
  for (const file of ['example.js', 'example.css', 'notes.txt']) {
    writeFileSync(join(root, 'assets', file), file);
  }
  const assets = previewAssets(root);
  assert.deepEqual([...assets.keys()].sort(), ['/', '/assets/example.css', '/assets/example.js', '/index.html']);
  assert.equal(assets.get('/').toString(), 'hello');
  assert.equal(assets.get('/assets/example.js').toString(), 'example.js');
});

test('Vercel enables the workspace in production and on its dedicated preview only', () => {
  const { buildCommand } = JSON.parse(readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8'));
  assert.ok(buildCommand.endsWith('npm run build'));
  const command = buildCommand.slice(0, -'npm run build'.length) + 'printf %s "$NEXT_PUBLIC_VIDEO_WORKSPACE"';
  for (const [target, ref, flag] of [
    ['production', 'main', '1'],
    ['preview', 'feat/restore-video-workspace-ui', '1'],
    ['preview', 'another-branch', '0'],
    ['development', 'main', '0'],
  ]) {
    assert.equal(execFileSync('sh', ['-c', command], {
      encoding: 'utf8',
      env: { ...process.env, VERCEL_ENV: target, VERCEL_GIT_COMMIT_REF: ref },
    }), flag);
  }
});
