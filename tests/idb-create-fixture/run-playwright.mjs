// TEST-ONLY. No app imports, credentials, cloud calls, or persistent browser profile.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
const files = new Map([
 ['/index.html', ['index.html','text/html; charset=utf-8']],
 ['/fixture.js', ['fixture.js','text/javascript; charset=utf-8']],
 ['/cases.js', ['cases.js','text/javascript; charset=utf-8']],
]);
const served = new Map();
for (const [url,[file,contentType]] of files) served.set(url,[await readFile(new URL(file,import.meta.url)),contentType]);
const server=createServer((req,res)=>{
  const entry=served.get(req.url);
  if(req.method!=='GET'||!entry){res.writeHead(404,{'Cache-Control':'no-store'});return res.end();}
  res.writeHead(200,{'Content-Type':entry[1],'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'"});
  res.end(entry[0]);
});
assert.equal(process.env.AG_IDB_CREATE_REVIEWED_ONCE,'1');
let browser;
try {
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run']});
  const context=await browser.newContext({serviceWorkers:'block'});
  const unexpected=[];const pageErrors=[];
  await context.route('**/*', async route=>{
    const u=route.request().url();
    if(u===origin+'/index.html'||u===origin+'/fixture.js'||u===origin+'/cases.js')return route.continue();
    if(u===origin+'/favicon.ico')return route.fulfill({status:204,body:''});
    unexpected.push(u);return route.abort();
  });
  const page=await context.newPage();
  page.on('pageerror',e=>pageErrors.push(String(e)));
  await page.goto(origin+'/index.html',{waitUntil:'load',timeout:15000});
  await page.waitForFunction(()=>{const s=document.getElementById('result')?.textContent||'';return s.includes('TOTAL ')||s.includes('FAIL ')},{},{timeout:30000});
  const evidence=await page.locator('#result').innerText();
  console.log(evidence);
  const lines=evidence.trim().split('\n');
  assert.equal(lines.length,8,'must produce exactly 7 PASS + total');
  assert.deepEqual(lines.slice(0,7).map(l=>Number(/^PASS (\d+) /.exec(l)?.[1])),Array.from({length:7},(_,i)=>i+1));
  assert.equal(lines.at(-1),'TOTAL 7 PASS: native IndexedDB create-only, synthetic identities and receipts');
  assert.deepEqual(pageErrors,[],'uncaught browser error');
  assert.deepEqual(unexpected,[],'unexpected network request');
  await context.close();
} catch(e) {
  console.error('HOLD native IDB fixture:',e);
  process.exitCode=1;
} finally {
  if(browser) await browser.close().catch(()=>{});
  if(server.listening) await new Promise(resolve=>server.close(resolve));
}
