import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

const home=new URL(process.env.STUDIO_TEST_URL ?? 'http://127.0.0.1:3789/studio');
assert.ok(['localhost','127.0.0.1'].includes(home.hostname),'Loopback only');
const file=process.env.STUDIO_CAPTIONS_FILE;
if (!file) throw Error('Set STUDIO_CAPTIONS_FILE to an authorized local timestamped transcript.');
const captions=readFileSync(file,'utf8');
const expected=Number(process.env.STUDIO_EXPECTED_CUES);
assert.ok(expected>0);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
try {
  const context=await browser.newContext({serviceWorkers:'block'});
  const writes=[];
  await context.route('**/*', route=>{
    const req=route.request();
    if(req.method()!=='GET') {writes.push(req.method());return route.abort();}
    return new URL(req.url()).origin===home.origin ? route.continue() : route.abort();
  });
  const page=await context.newPage();
  await page.goto(home.href,{waitUntil:'domcontentloaded',timeout:90_000});
  await page.getByRole('button',{name:'Import timestamped captions'}).click({timeout:30_000});
  for(const [name,value] of [
    ['Source YouTube URL','https://www.youtube.com/watch?v=BQrohJ3PT7I'],
    ['Timestamped captions',captions],['What to build','Auto-label new GitHub issues'],
    ['Trigger','An issue is opened'],['Available tools (comma separated)','GitHub Actions, GitHub CLI'],
    ['Constraints','Use a disposable repo. No writes in this test.'],['How to verify success','A new issue receives the triage label'],
  ]) await page.getByLabel(name,{exact:true}).fill(value);
  await page.getByRole('button',{name:'Build caption-based plan'}).click();
  const result=page.getByRole('region',{name:'Caption-based plan'});
  await result.waitFor({state:'visible'});
  assert.match(await result.innerText(),new RegExp('Imported '+expected+' timestamped cues for BQrohJ3PT7I'));
  assert.match(await result.innerText(),/Video Pack Build Plan/);
  await result.getByText('Open source timestamps',{exact:true}).click();
  for (const time of [0,233,350,472]) {
    const link=result.getByRole('link',{name:time+'s',exact:true});
    assert.equal(await link.getAttribute('href'),'https://www.youtube.com/watch?v=BQrohJ3PT7I&t='+time+'s');
  }
  await page.getByLabel('Timestamped captions',{exact:true}).fill('No timestamps');
  await page.getByRole('button',{name:'Build caption-based plan'}).click();
  await page.getByText(/Start with a timestamp/).waitFor();
  assert.equal(await result.count(),0,'Invalid replacement must not retain the prior result');
  assert.deepEqual(writes,[]);
  console.log(JSON.stringify({checkedAt:new Date().toISOString(),video:'BQrohJ3PT7I',cues:expected,checkedLinks:[0,233,350,472],draftPlan:true,invalidReplacementCleared:true,attemptedNonGet:0}));
} finally {await browser.close();}
