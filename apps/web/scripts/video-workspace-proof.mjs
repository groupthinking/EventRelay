// Run from apps/web with node --import tsx. Builds only the repository template.
// Input is untrusted public metadata and text, never a generated shell command.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const require = createRequire(import.meta.url);
const { assembleAppBuilder } = require('../src/lib/assemble-app-builder.ts');
const sha = value => createHash('sha256').update(value).digest('hex');
const [input, id, destination] = process.argv.slice(2);
assert(input && destination && /^[\w-]{11}$/.test(id), 'Expected metadata directory, YouTube ID and new output directory');
const out = resolve(destination);
const meta = JSON.parse(readFileSync(join(input, id + '.info.json'), 'utf8'));
assert.equal(meta.id, id);
assert(['UCXZCJLdBC09xxGZ6gcdrc6A', 'UCLq8gNoee7oXM7MvTdjyQvA'].includes(meta.channel_id));
assert(Number.isFinite(meta.duration) && meta.duration > 0);
const vtt = join(input, id + '.en.vtt');
const captions = existsSync(vtt) ? readFileSync(vtt, 'utf8') : '';
function seconds(value) {
  return value.split(':').reduce((sum, item) => sum * 60 + Number(item), 0);
}
const segments = [];
for (const cue of captions.replaceAll('\r', '').split(/\n\s*\n/)) {
  const match = cue.match(/^(\d+:\d\d:\d\d\.\d+) --> (\d+:\d\d:\d\d\.\d+).*\n([\s\S]+)/m);
  if (!match) continue;
  const text = match[3].replace(/<[^>]*>/g, '').replaceAll('&nbsp;', ' ').replaceAll('&amp;', '&').replaceAll('&#39;', "'").replace(/\s+/g, ' ').trim();
  const start_s = seconds(match[1]);
  const end_s = seconds(match[2]);
  if (!text || text === segments.at(-1)?.text) continue;
  assert(start_s >= 0 && end_s > start_s && end_s <= meta.duration + 2);
  segments.push({ idx: segments.length, start_s, end_s, text });
}
if (captions) assert(segments.length > 1, 'No usable timestamped English text');
const chapters = (meta.chapters || []).map(c => ({
  start: c.start_time, end: c.end_time, topic: c.title, key_points: [],
}));
if (!chapters.length) {
  // Group actual cues for navigation. These titles are excerpts, not model inferences.
  const stride = Math.max(1, Math.ceil(segments.length / 6));
  for (let i = 0; i < segments.length; i += stride) {
    chapters.push({ start: segments[i].start_s, end: segments[i + stride]?.start_s ?? meta.duration,
      topic: segments[i].text.slice(0, 84), key_points: [] });
  }
}
assert(chapters.length >= 2, 'Need two independently navigable sections');
for (const [i, c] of chapters.entries()) {
  assert(typeof c.topic === 'string' && c.topic.trim() && Number.isFinite(c.start) &&
    c.start >= 0 && c.start < c.end && c.end <= meta.duration + 2 && (!i || c.start > chapters[i - 1].start));
}
const sourceUrl = 'https://www.youtube.com/watch?v=' + id;
const sourceHash = sha(JSON.stringify({ version: 'v0', video_id: id }));
const transcript = segments.length ? { full_text: segments.map(s => s.text).join(' '), language: 'en', segments } : null;
// Derived review prompts, never instructions attributed to the speaker.
const sopSteps = chapters.map((chapter, index) => ({
  id: 'review-' + sha(JSON.stringify(chapter)).slice(0, 16),
  order: index + 1,
  title: 'Review ' + chapter.topic,
  description: 'Check the source at ' + Math.floor(chapter.start) + 's before using this section.',
  timestamp: chapter.start,
}));
const source = { videoId: id, sourceUrl, sourceHash, transcript, chapters, sopSteps };
mkdirSync(out);
const { receipt } = await assembleAppBuilder(source, { workspaceDir: out, runGates: true });
assert.equal(receipt.sourceHash, sourceHash);
for (const name of ['install', 'build', 'typecheck']) {
  assert.equal(receipt.gates.find(g => g.name === name)?.status, 'pass', name);
}
const dist = join(out, 'dist');
const server = createServer((req, res) => {
  const path = req.url === '/' ? '/index.html' : req.url;
  if (!/^\/(index\.html|assets\/[\w.-]+\.(js|css))$/.test(path) || !existsSync(join(dist, path))) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html');
  res.end(readFileSync(join(dist, path)));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.RECONSTRUCTION_CHROMIUM || undefined });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // Assert the requested YouTube URL without depending on iframe playback, sign-in or ads.
  await page.route('**/*', route => route.request().url().startsWith(url + '/') ? route.continue() : route.abort());
  await page.goto(url);
  const frame = page.getByTestId('source-youtube');
  const embed = new URL(await frame.getAttribute('src'));
  assert.equal(embed.origin, 'https://www.youtube-nocookie.com');
  assert.equal(embed.pathname, '/embed/' + id);
  assert.equal(await page.getByTestId('outline-chapter').count(), chapters.length);
  if (transcript) assert((await page.getByTestId('pack-transcript').textContent()).startsWith(transcript.full_text.slice(0, 80)));
  else assert.equal(await page.getByTestId('transcript-empty').count(), 1);
  const target = page.getByTestId('outline-chapter').nth(1);
  assert((await target.innerText()).includes(chapters[1].topic.slice(0, 12)));
  await target.click();
  const requested = new URL(await frame.getAttribute('src'));
  assert.equal(requested.pathname, embed.pathname);
  assert.equal(requested.searchParams.get('start'), String(Math.floor(chapters[1].start)));
  await page.locator('[data-mini-tab="actions"]').click();
  const task = page.getByTestId('action-check').first();
  assert.equal(await page.getByTestId('action-check').count(), chapters.length);
  assert.equal(await task.isChecked(), false);
  await task.check();
  await page.reload();
  assert.equal(await task.isChecked(), true);
  await page.locator('[data-mini-tab="runbook"]').click();
  assert.equal(await page.getByTestId('sop-check').count(), chapters.length);
  await page.getByTestId('sop-check').last().check();
  await page.reload();
  await page.locator('[data-mini-tab="runbook"]').click();
  assert.equal(await page.getByTestId('sop-check').last().isChecked(), true);
  // A portable review copy lets the owner open the exact compiled assets without a dev server.
  const html = readFileSync(join(dist, 'index.html'), 'utf8')
    .replace(/<link [^>]*href="https:\/\/fonts\.[^>]+>/g, '')
    .replace(/<script type="module" crossorigin src="\/(assets\/[\w.-]+\.js)"><\/script>/,
      (_, file) => '<script type="module">' + readFileSync(join(dist, file), 'utf8').replace(/<\/script/gi, '<\\/script') + '</script>')
    .replace(/<link rel="stylesheet" crossorigin href="\/(assets\/[\w.-]+\.css)">/,
      (_, file) => '<style>' + readFileSync(join(dist, file), 'utf8') + '</style>');
  assert(!html.includes('"/assets/'), 'Unbundled asset');
  const portable = join(out, 'workspace.html');
  writeFileSync(portable, html);
  const localUrl = pathToFileURL(portable).href;
  await page.unroute('**/*');
  await page.route('**/*', route => route.request().url() === localUrl ? route.continue() : route.abort());
  await page.goto(localUrl);
  await page.locator('[data-mini-tab="runbook"]').click();
  await page.getByTestId('sop-check').first().check();
  await page.reload();
  await page.locator('[data-mini-tab="runbook"]').click();
  assert.equal(await page.getByTestId('sop-check').first().isChecked(), true);
  assert.deepEqual(errors, []);
  const result = {
    portableSha256: sha(html),
    reviewSteps: 'Local chapter review prompts derived from the supplied text. No inferred or executed external tasks.',
    verifiedAt: new Date().toISOString(), title: meta.title, channelId: meta.channel_id, uploaded: meta.upload_date,
    sourceUrl, sourceHash, inputDigest: sha(JSON.stringify(source)), templateDigest: receipt.filesDigest,
    mode: transcript ? 'local captions' : 'local chapter metadata only',
    segments: segments.length, chapters: chapters.length, chapterSource: meta.chapters?.length ? 'YouTube' : 'caption intervals',
    verified: ['install', 'build', 'typecheck', 'source embed identity', 'chapter count', 'transcript presence or absence', 'second chapter URL change', 'chapter review checklist', 'action and runbook persistence after reload', 'portable file persistence'],
    seekRequest: requested.href, unverified: ['playback', 'AI extraction', 'external actions', 'hosted deployment'],
  };
  writeFileSync(join(out, 'browser-proof.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
} finally {
  await browser?.close();
  server.close();
}
