/* Release check candidate. npm install playwright; npx playwright install chromium.
   node apps/web/scripts/video-workspace-release-smoke.mjs */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const home = new URL(process.argv[2] ?? 'http://127.0.0.1:3789');
assert.ok(home.protocol === 'https:' ||
  (home.protocol === 'http:' && ['localhost','127.0.0.1'].includes(home.hostname)));
const fixture = 'auJzb1D-fag';
const browser = await chromium.launch({executablePath: process.env.CHROMIUM || undefined});
try {
  for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
    const context = await browser.newContext({viewport, serviceWorkers:'block'});
    try {
      const rejected = [];
      await context.route('**/*', route => {
        const req = route.request();
        if (new URL(req.url()).origin !== home.origin) return route.abort();
        if (req.method() !== 'GET') {rejected.push(req.method());return route.abort();}
        return route.continue();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      await page.goto(home.href,{waitUntil:'networkidle'});
      if (viewport.width <= 1040) {
        await page.getByRole('button',{name:'Open navigation',exact:true}).click();
        const drawer = page.locator('dialog.vw-drawer[open]');
        try { await drawer.getByRole('link',{name:'Discover',exact:true}).waitFor({state:'visible'}); } catch (cause) { console.error((await page.locator('.video-workspace').ariaSnapshot()).slice(0,2500)); throw cause; }
        await drawer.getByRole('button',{name:'Close navigation',exact:true}).click();
      } else {
        await page.getByRole('navigation',{name:'Workspace'}).getByRole('link',{name:'Discover',exact:true}).waitFor({state:'visible'});
      }
      await page.getByRole('searchbox',{name:'Search videos and channels'}).waitFor({state:'visible'});
      await page.getByRole('link',{name:/Try a sample.*cached real pack/i}).click();
      const split = page.getByRole('button',{name:'Split',exact:true});
      const focus = page.getByRole('button',{name:'Focus',exact:true});
      const source = page.getByRole('textbox',{name:'YouTube URL'});
      await page.getByText(/Cached sample · captured/).waitFor({state:'visible',timeout:60_000});
      const assertSource = async()=>assert.equal(new URL(await source.inputValue()).searchParams.get('v'),fixture);
      assert.equal(await split.getAttribute('aria-pressed'),'true'); await assertSource();
      await focus.click(); assert.equal(await focus.getAttribute('aria-pressed'),'true'); assert.equal(await split.getAttribute('aria-pressed'),'false'); await assertSource();
      await split.click(); assert.equal(await split.getAttribute('aria-pressed'),'true'); assert.equal(await focus.getAttribute('aria-pressed'),'false'); await assertSource();
      assert.deepEqual(rejected,[],'Unexpected attempted write');
      console.log(JSON.stringify({passed:true,checkedAt:new Date().toISOString(),viewport,origin:home.origin,studio:page.url(),fixture,layouts:['Split','Focus','Split'],offOriginBlocked:true,nonGetBlocked:true}));
    } finally {await context.close();}
  }
} finally {await browser.close();}
