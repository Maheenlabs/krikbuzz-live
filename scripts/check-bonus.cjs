// Run only against a local production build with a disposable database and AI keys unset.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const url = 'http://127.0.0.1:3198/';
const key = 'krikbuzz:demo:score:v1';

async function run(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const errors = [], posts = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('request', r => {
    if (r.method() === 'POST') posts.push([new URL(r.url()).pathname,r.postDataJSON()]);
  });
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() { window.previous = window.recognition; window.recognition = this; this.onstart(); }
      stop() { this.stopped = true; }
      abort() { this.onend(); }
    };
  });
  await page.goto(url);
  await page.locator('.status.live').waitFor();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Page.enable');
  const manifest = await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifest.errors, []);
  assert.equal(JSON.parse(manifest.data).display, 'standalone');
  const check = await cdp.send('Page.getInstallabilityErrors');
  console.log('Edge installability', check.installabilityErrors.map(e=>e.errorId));
  assert.deepEqual(check.installabilityErrors,[]);
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k))?.seq > 0,key);
  await context.setOffline(true);
  await page.getByText('Offline',{exact:true}).waitFor();
  const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)),key);
  assert.deepEqual(Object.keys(saved).sort(),['innings','overs','runRate','runs','savedAt','seq','wickets']);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('.stale').waitFor();
  assert.match(await page.locator('.stale').innerText(), /stale/);
  assert.match(await page.locator('.status').innerText(),/^Offline/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  assert.equal(await page.locator('.score .sr').textContent(),
    saved.runs+' runs for '+saved.wickets+' wickets after '+saved.overs+' overs');
  await context.setOffline(false);
  await page.locator('.status.live').waitFor();
  await page.waitForFunction(({key,seq})=>JSON.parse(localStorage.getItem(key)).seq>seq,{key,seq:saved.seq});
  console.log('Offline reload and automatic live recovery passed');
  const mic = page.getByRole('button',{name:/^(Use|Retry) microphone$/});
  const input = page.locator('#ask input');
  await mic.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button',{name:'Cancel listening'}).click();
  await mic.click();
  await page.evaluate(()=>{
    window.recognition.onerror({error:'not-allowed'});
    window.recognition.onend();
  });
  await page.getByText(/access denied/).waitFor();
  await mic.click();
  await page.evaluate(()=>{
    window.previous.onend();
    window.recognition.onaudiostart();
    window.recognition.onspeechstart();
    window.recognition.onresult({results:[{isFinal:false,0:{transcript:'What’s the'}}]});
  });
  await page.getByText(/Interim transcript/).waitFor();
  await page.getByRole('button',{name:'Stop listening'}).click();
  assert.ok(await page.evaluate(()=>window.recognition.stopped));
  await page.evaluate(()=>{
    window.recognition.onresult({results:[{isFinal:true,0:{transcript:'What’s the current score'}}]});
    window.recognition.onend();
  });
  assert.equal(await input.inputValue(),'What’s the current score');
  assert.deepEqual(posts,[]);
  await input.fill('What’s the current score?!');
  const response = page.waitForResponse(r=>r.url().endsWith('/ask'));
  await page.locator('#ask button:not([type])').click();
  const reply = await response;
  assert.equal(reply.status(),200);
  assert.match((await reply.json()).answer,/Score — \d+\/\d+\./);
  assert.deepEqual(posts,[['/api/matches/demo/ask',{question:'What’s the current score?!'}]]);
  for(const width of [320,375,768,1280]) {
    await page.setViewportSize({width,height:800});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  }
  const paths = await page.evaluate(async()=>{
    const cache = await caches.open((await caches.keys())[0]);
    return (await cache.keys()).map(r=>new URL(r.url).pathname);
  });
  assert.equal(paths.length,6);
  assert.ok(paths.every(path=>/^\/(manifest\.webmanifest|ball-(192|512)\.png|assets\/index-[\w-]+\.(css|js))?$/.test(path)));
  assert.deepEqual(errors,[]);
  const fallback = await context.newPage();
  await fallback.addInitScript(()=>{window.SpeechRecognition = window.webkitSpeechRecognition = undefined;});
  await fallback.goto(url);
  await fallback.getByText(/unavailable in this browser/).waitFor();
  await fallback.locator('#ask input').fill('Wickets');
  assert.equal(await fallback.locator('#ask .mic').count(),0);
  const typed = fallback.waitForResponse(r=>r.url().endsWith('/ask'));
  await fallback.locator('#ask input').press('Enter');
  assert.equal((await typed).status(),200);
  console.log('Mock voice, cancel, denial, explicit Ask, text fallback, cache and widths passed');
}

(async()=>{
  const browser = await chromium.launchPersistentContext('',{channel:'msedge',viewport:{width:320,height:740}});
  try { await run(browser); } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
