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
