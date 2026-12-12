import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const url = new URL(process.env.STUDIO_URL ?? 'http://127.0.0.1:3789/studio');
if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('This fixture test is loopback-only.');
const pack = JSON.parse(readFileSync(new URL('../src/lib/sample-pack/auJzb1D-fag.pack.json', import.meta.url), 'utf8')).data;
const video = {
  id: 'browser-acceptance', status: 'complete', progress: 100, title: 'Saved video browser acceptance', url: pack.source_url,
  transcript: pack.transcript?.full_text ?? '',
  videoPack: { packId: pack.id, videoId: pack.video_id, sourceUrl: pack.source_url, sourceHash: pack.provenance.source_hash, version: pack.version, pack },
};
const browser = await chromium.launch({executablePath: process.env.CHROMIUM, args:['--disable-gpu','--disable-software-rasterizer']});
try {
  const context = await browser.newContext();
  const forbidden=[];
  await context.route('**/*', route => {
    const req = route.request(); const dest = new URL(req.url());
    if (dest.origin !== url.origin || req.method() !== 'GET') {
      if (dest.origin === url.origin) forbidden.push(req.url());
      return route.abort();
    }
    return route.continue();
  });
  await context.addInitScript((row) => {
    if (!localStorage.getItem('eventrelay-dashboard-v1')) {
      localStorage.setItem('eventrelay-dashboard-v1', JSON.stringify({state:{videos:[row]},version:0}));
    }
  },video);
  const page=await context.newPage();
  await page.goto(url.href, {waitUntil:'domcontentloaded', timeout:90000});
  const saved=page.getByRole('combobox',{name:'Saved videos'});
  await saved.selectOption(video.id);
  assert.equal(await page.getByRole('button',{name:'Run in browser'}).count(),0);
  const run = async () => {
    await page.getByRole('button',{name:'Use this checklist plan'}).click();
    await page.getByRole('button',{name:'Run in browser'}).click();
    return page.getByRole('region',{name:'Interactive checklist'});
  };
  let view=await run();
  let task=view.getByRole('checkbox').first();
  assert.equal(await task.isChecked(),false);
  await task.check();
  assert.equal(await task.isChecked(),true);
  const jump=view.getByRole('button',{name:/Jump to .* in the video/}).first();
  await jump.waitFor();
  const [,m,s] = (await jump.innerText()).match(/(\d+):(\d{2})/);
  await jump.click();
  await page.waitForFunction(({vid,sec})=>Array.from(document.querySelectorAll('iframe')).some(f=>f.src.includes('/embed/'+vid) && new URL(f.src).searchParams.get('start')===sec), {vid:pack.video_id,sec:String(Number(m)*60+Number(s))});
  await page.reload({waitUntil:'domcontentloaded'});
  await saved.selectOption(video.id);
  view=await run();
  task=view.getByRole('checkbox').first();
  assert.equal(await task.isChecked(),true);
  assert.deepEqual(forbidden,[]);
  console.log('PASS: real Studio in Chromium opened a saved real-video checklist, checked a step, verified persistence after page reload, and handed the timestamp to the actual YouTube iframe. Video playback itself was blocked by the test.');
} finally { await browser.close(); }
