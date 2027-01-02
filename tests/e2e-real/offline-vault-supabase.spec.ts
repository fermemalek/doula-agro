import { test, expect } from '@playwright/test';
// @ts-expect-error reviewed standalone fixture JS; no production module imports
import {login,logoutLocal,config,URL as TEST_PROVIDER} from './real-test-auth.mjs';
const authKey='sb-ewdofzdydqrweqxycyre-auth-token',copyKey='doula-offline-encrypted-v2';
const fixtureName='FICTIVE A1';
test.use({serviceWorkers:'allow',trace:'off',screenshot:'off'});
test('actual isolated Supabase Auth/RLS + V4 vault: simulated 8h clock, Chromium cold offline, reconnect + UID switch',async({page,context})=>{
 config();const a=await login('A');let b:any;
 try{
  b=await login('B');expect(a.user.id!==b.user.id).toBe(true);const actual=Date.now();await page.clock.setFixedTime(new Date(actual));
  const origin=new URL(test.info().project.use.baseURL!).origin;let cut=false;const calls:Array<{path:string;method:string;bearer:boolean;bearerA:boolean}>=[];
  await context.route('**/*',async route=>{const r=route.request(),u=new URL(r.url());if(u.origin===origin)return route.continue();if(u.origin!==TEST_PROVIDER)return route.abort();if(cut)return route.abort('internetdisconnected');const method=r.method();if(!['GET','OPTIONS'].includes(method)||!['/auth/v1/user','/rest/v1/rpc/read_parcels_v1'].includes(u.pathname))return route.abort();calls.push({path:u.pathname,method,bearer:!!r.headers().authorization,bearerA:r.headers().authorization===`Bearer ${a.access_token}`});return route.continue();});
  await context.routeWebSocket('**/*',socket=>socket.close());
  await page.addInitScript(({authKey,session})=>{if(localStorage.getItem('vault-real-test-initialized'))return;localStorage.setItem('vault-real-test-initialized','1');localStorage.setItem(authKey,JSON.stringify(session));localStorage.setItem('doula-active-role','admin');localStorage.setItem('doula-last-uid',session.user.id);},{authKey,session:a});
  const network=async(offline:boolean)=>{cut=offline;await context.setOffline(offline);};
  // Ephemeral synthetic passphrase; never shared, persisted, logged or reused as Auth credential.
  const phrase='isolated synthetic local vault test phrase';
  async function enroll(){await page.getByRole('button',{name:'Préparer une copie chiffrée hors connexion'}).click();await page.getByLabel('Phrase secrète locale',{exact:true}).fill(phrase);await page.getByLabel('Confirmer la phrase secrète locale').fill(phrase);await page.getByRole('button',{name:'Activer la copie locale chiffrée'}).click();await expect(page.getByText(/Copie chiffrée préparée/)).toBeVisible();expect(await page.evaluate(k=>{const raw=localStorage.getItem(k)||'';return raw.length>0&&!raw.includes('FICTIVE A1');},copyKey)).toBe(true);}
  async function unlock(p=phrase){await page.getByLabel('Phrase secrète locale',{exact:true}).fill(p);await page.getByRole('button',{name:'Déverrouiller la copie locale'}).click();}
  await page.goto('/#/login');await enroll();expect(calls.some(c=>c.path==='/auth/v1/user'&&c.bearerA)).toBe(true);expect(calls.some(c=>c.path==='/rest/v1/rpc/read_parcels_v1'&&c.bearerA)).toBe(true);
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await network(true);await page.clock.setFixedTime(new Date(actual+8*3600000));await page.evaluate(k=>localStorage.removeItem(k),authKey);await page.reload();await expect(page.getByRole('heading',{name:'Doula Agro — hors connexion'})).toBeVisible();expect(await page.evaluate(()=>navigator.onLine)).toBe(false);await expect(page.getByText(fixtureName)).toHaveCount(0);
  await unlock('incorrect isolated synthetic phrase');await expect(page.getByText(/Phrase secrète incorrecte/)).toBeVisible();await unlock();await expect(page.getByText(fixtureName)).toBeVisible();await expect(page.getByText('FICTIVE A2')).toBeVisible();await expect(page.getByText('FICTIVE B1')).toHaveCount(0);
  await page.reload();await expect(page.getByText(fixtureName)).toHaveCount(0);await unlock();await expect(page.getByText(fixtureName)).toBeVisible();
  const before=calls.length;await network(false);await expect(page.getByText(/Copie verrouillée dès le retour du réseau/)).toBeVisible();await expect(page.getByText(fixtureName)).toHaveCount(0);await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();expect(calls.slice(before).some(c=>c.path==='/auth/v1/user'&&!c.bearer)).toBe(true);
  // Re-enrol from actual still-valid signed TEST session with real wall-clock restored,
  // then show different actual Auth UID cannot inherit offline ciphertext.
  await page.clock.setFixedTime(new Date(actual));await page.evaluate(({k,s})=>{localStorage.setItem(k,JSON.stringify(s));localStorage.setItem('doula-active-role','admin');},{k:authKey,s:a});await page.reload();await enroll();await network(true);await page.evaluate(k=>localStorage.removeItem(k),authKey);await page.reload();await unlock();await expect(page.getByText(fixtureName)).toBeVisible();
  const other=await context.newPage();await other.goto('/#/login');await other.evaluate(({k,s})=>localStorage.setItem(k,JSON.stringify(s)),{k:authKey,s:b});await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();await expect(page.getByText(fixtureName)).toHaveCount(0);await other.close();
  await network(false);await page.clock.setFixedTime(new Date(actual));await page.evaluate(({k,s})=>{localStorage.setItem(k,JSON.stringify(s));localStorage.setItem('doula-active-role','admin');},{k:authKey,s:a});await page.reload();await enroll();await network(true);await page.evaluate(k=>localStorage.removeItem(k),authKey);await page.reload();await unlock();await expect(page.getByText(fixtureName)).toBeVisible();
  await page.clock.setFixedTime(new Date(actual+25*3600000));await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();await expect(page.getByText(fixtureName)).toHaveCount(0);await page.clock.setFixedTime(new Date(actual));await page.reload();await expect(page.getByText(/Aucune copie locale autorisée/)).toBeVisible();
  expect(calls.every(c=>['GET','OPTIONS'].includes(c.method))).toBe(true);
  await network(false);
 }finally{
  // All SDK Auth storage is confined to this disposable TEST browser context.
  // Clear only this synthetic vault/SDK namespace, then destroy the context even on failure.
  try{try{await page.evaluate(k=>{localStorage.removeItem(k);localStorage.removeItem('doula-offline-encrypted-v2');localStorage.removeItem('doula-offline-encrypted-v2-revoked');localStorage.removeItem('vault-real-test-initialized');sessionStorage.clear();},authKey);}catch{}await context.close();}
  finally{try{await logoutLocal(a);}finally{if(b)await logoutLocal(b);}}
 }
});
