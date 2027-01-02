import { test, expect } from "@playwright/test";

const backend = "https://ag-webfix.invalid";
const authKey = "sb-ag-webfix-auth-token";
const copyKey = "doula-offline-encrypted-v2";
const uid = "00000000-0000-0000-0000-000000000099";
const fixtureName = "P1 - copie TEST explicite";

// This spec needs the same non-production fixture build as doula-agro.spec.ts,
// plus enabled app-shell SW. All external origins except the intercepted fixture
// are blocked; no real account, credential, data or server is contacted.
test.use({ serviceWorkers:"allow" });
test("explicit encrypted enrollment, actual 8h offline reload, expiry and account separation", async ({page, context}) => {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const now = new Date("2026-04-19T10:00:00+01:00");
  const expiry = Math.floor(now.getTime()/1000)+3600;
  const calls:{url:string;method:string;authorization:string|null}[]=[];
  let backendAvailable=true;
  const network=async(offline:boolean)=>{backendAvailable=!offline;await context.setOffline(offline);};
  await page.clock.setFixedTime(now);
  await context.route("**/*", async route => {
    const request=route.request(), url=new URL(request.url()), method=request.method();
    if (url.origin===origin) return route.continue();
    if (url.origin!==backend) return route.abort();
    if (!backendAvailable) return route.abort("internetdisconnected");
    calls.push({url:request.url(),method,authorization:request.headers()["authorization"]??null});
    const headers={"access-control-allow-origin":"*","access-control-allow-methods":"GET,OPTIONS","access-control-allow-headers":"*"};
    if(method==="OPTIONS") return route.fulfill({status:204,headers});
    if(method!=="GET") return route.fulfill({status:403,headers,body:"{}"});
    const user={id:uid,aud:"authenticated",role:"authenticated",email:"qa-executant@example.invalid",app_metadata:{provider:"fixture"},user_metadata:{},created_at:"2026-01-01T00:00:00Z"};
    let data:unknown=[];
    if(url.pathname==="/auth/v1/user") data=user;
    else if(url.pathname==="/rest/v1/user_roles") data=[{user_id:uid,role:"executant"}];
    else if(url.pathname==="/rest/v1/parcels") data=[{id:"fixture-p1",farm_id:"00000000-0000-0000-0000-000000000001",name:fixtureName,type:"olivier",status:"sain",rows_count:10,trees_per_row:12,metadata:{},position:1}];
    return route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify(data)});
  });
  await context.routeWebSocket("**/*",socket=>socket.close());
  // Non-sensitive lifecycle tracing in the fixture only. Never logs credentials or data.
  page.on('console', message=>{if(message.text().startsWith('VAULT_DIAG'))console.log(message.text());});
  await page.addInitScript(()=>{const remove=Storage.prototype.removeItem,set=Storage.prototype.setItem,get=Storage.prototype.getItem;
    const diagKey='vault-fixture-lifecycle-diag';
    const append=(event:string)=>{try{const entries=JSON.parse(get.call(sessionStorage,diagKey)||'[]');entries.push({event,online:navigator.onLine,at:Date.now()});set.call(sessionStorage,diagKey,JSON.stringify(entries.slice(-24)));}catch{}};
    append('document-start');
    Storage.prototype.removeItem=function(k){if(k==='doula-offline-encrypted-v2')append('remove '+new Error().stack?.split('\n').slice(1,5).join('|'));return remove.call(this,k);};
    Storage.prototype.setItem=function(k,v){if(k==='doula-offline-encrypted-v2-revoked')append('revoke '+new Error().stack?.split('\n').slice(1,5).join('|'));return set.call(this,k,v);};
    window.addEventListener('online',()=>append('online-event'));window.addEventListener('offline',()=>append('offline-event'));
    document.addEventListener('visibilitychange',()=>append('visibility-'+document.visibilityState));window.addEventListener('pagehide',()=>append('pagehide'));window.addEventListener('pageshow',()=>append('pageshow'));
  });
  const inspect=async(stage:string)=>{const info=await page.evaluate(k=>{const raw=localStorage.getItem(k);let selectorKeys:string[]=[];try{if(raw)selectorKeys=Object.keys(JSON.parse(raw).selector);}catch{}return {online:navigator.onLine,copyPresent:!!raw,revoked:localStorage.getItem(k+'-revoked')!==null,authPresent:localStorage.getItem('sb-ag-webfix-auth-token')!==null,selectorKeys,trace:JSON.parse(sessionStorage.getItem("vault-fixture-lifecycle-diag")||"[]")};},copyKey);console.log('VAULT_DIAG '+stage+' '+JSON.stringify(info));return info;};
  await page.addInitScript(({authKey,uid,expiry})=>{
    if(localStorage.getItem("offline-test-initialized"))return;
    localStorage.setItem("offline-test-initialized","1");
    const token=[btoa(JSON.stringify({alg:"HS256",typ:"JWT"})),btoa(JSON.stringify({sub:uid,exp:expiry,iat:expiry-3600,role:"authenticated"})),"synthetic-signature"].join(".");
    localStorage.setItem(authKey,JSON.stringify({access_token:token,refresh_token:"synthetic-refresh",expires_at:expiry,expires_in:3600,token_type:"bearer",user:{id:uid,aud:"authenticated",role:"authenticated",email:"qa-executant@example.invalid",user_metadata:{},app_metadata:{provider:"fixture"},created_at:"2026-01-01T00:00:00Z"}}));
    localStorage.setItem("doula-active-role","executant");
    localStorage.setItem("doula-last-uid",uid);
  },{authKey,uid,expiry});
  await page.goto("/#/login");
  const phrase='separate synthetic passphrase';
  const original=await page.evaluate(k=>localStorage.getItem(k)!,authKey);
  const enroll=async()=>{
    await expect(page.getByRole('button',{name:'Préparer une copie chiffrée hors connexion'})).toBeVisible();
    await page.getByRole('button',{name:'Préparer une copie chiffrée hors connexion'}).click();
    await page.getByLabel('Phrase secrète locale',{exact:true}).fill(phrase);
    await page.getByLabel('Confirmer la phrase secrète locale').fill(phrase);
    await page.getByRole('button',{name:'Activer la copie locale chiffrée'}).click();
    await expect(page.getByText(/Copie chiffrée préparée/)).toBeVisible();
    const raw=await page.evaluate(k=>localStorage.getItem(k)!,copyKey);
    expect(raw).not.toContain(fixtureName);expect(raw).not.toContain(phrase);expect(raw).not.toContain('synthetic-signature');expect(raw).not.toContain(uid);expect(raw).not.toContain('executant');
  };
  const unlock=async(p=phrase)=>{
    await page.getByLabel('Phrase secrète locale',{exact:true}).fill(p);
    await page.getByRole('button',{name:'Déverrouiller la copie locale'}).click();
  };
  expect(await page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();await enroll();
  // Cold online launch with an existing encrypted copy must confirm reachability and purge.
  await page.reload();await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();await enroll();
  const bearer='Bearer '+JSON.parse(original).access_token;
  for(const endpoint of ['/auth/v1/user','/rest/v1/user_roles','/rest/v1/parcels'])expect(calls.some(c=>new URL(c.url).pathname===endpoint&&c.method==='GET'&&c.authorization===bearer)).toBe(true);
  // Seed nonempty ownerless pending journal/photo directly in only this fake browser DB.
  const journal=await page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open('ff_offline_v1',10);req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('outbox'))d.createObjectStore('outbox',{keyPath:'client_id'});if(!d.objectStoreNames.contains('photos_outbox'))d.createObjectStore('photos_outbox',{keyPath:'client_id'});if(!d.objectStoreNames.contains('conflict_log'))d.createObjectStore('conflict_log',{keyPath:'id',autoIncrement:true});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    const task={client_id:'synthetic-task',op:'task.update',table:'tasks',record_id:'fake',payload:{marker:'do not send'},status:'pending',attempts:0,next_retry_at:1,created_at:1,updated_at:1};
    const photo={client_id:'synthetic-photo',blob:new Blob(['sentinel-BLOB-bytes'],{type:'text/plain'}),filename:'fixture.txt',content_type:'text/plain',bucket:'test',path:'fake',linked_outbox_id:'synthetic-task',status:'pending',attempts:0,next_retry_at:1,created_at:1};
    await new Promise<void>((resolve,reject)=>{const t=db.transaction(['outbox','photos_outbox'],'readwrite');t.objectStore('outbox').put(task);t.objectStore('photos_outbox').put(photo);t.oncomplete=()=>resolve();t.onerror=()=>reject(t.error);});db.close();return {task,photo:{...photo,blob:'sentinel-BLOB-bytes'}};
  });
  expect(calls.some(c=>c.url.includes('/auth/v1/user'))).toBe(true);
  expect(calls.some(c=>c.url.includes('/rest/v1/user_roles')&&c.url.includes('user_id=eq.'))).toBe(true);
  expect(calls.some(c=>c.url.includes('/rest/v1/parcels')&&c.url.includes('farm_id=eq.'))).toBe(true);
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  expect((await inspect('before-cut')).copyPresent).toBe(true);await network(true);await expect.poll(()=>page.evaluate(()=>navigator.onLine)).toBe(false);await inspect('after-cut');await page.clock.setFixedTime(new Date(now.getTime()+8*3600000));
  await page.evaluate(k=>localStorage.removeItem(k),authKey);await inspect('after-auth-removal');await page.goto('/#/parcelle/pommier1');await inspect('after-hash-before-reload');await page.reload();await inspect('after-reload');
  await expect(page.getByRole('heading',{name:'Doula Agro — hors connexion'})).toBeVisible();await expect(page.getByText(fixtureName)).toHaveCount(0);
  const afterReload=await inspect('ready-to-unlock');expect(afterReload.online).toBe(false);expect(afterReload.revoked).toBe(false);expect(afterReload.copyPresent).toBe(true);await unlock('incorrect synthetic passphrase');await expect(page.getByText(/Phrase secrète incorrecte/)).toBeVisible();
  await unlock();await expect(page.getByText(fixtureName)).toBeVisible();await expect(page.getByRole('region',{name:'Phases phénologiques'})).toHaveCount(0);
  await inspect('before-second-reload');await page.reload();await expect(page.getByText(fixtureName)).toHaveCount(0);const secondReload=await inspect('after-second-reload');expect(secondReload.online).toBe(false);expect(secondReload.revoked).toBe(false);expect(secondReload.copyPresent).toBe(true);await unlock();await expect(page.getByText(fixtureName)).toBeVisible();
  // Real backend response on reconnect must purge a still-valid ciphertext.
  const beforeReconnect=calls.length;await network(false);await expect(page.getByText(/Copie verrouillée dès le retour du réseau/)).toBeVisible();await expect(page.getByText(fixtureName)).toHaveCount(0);await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k+'-revoked'),copyKey)).toBe('revoked');expect(calls.slice(beforeReconnect).some(c=>c.method==='GET'&&new URL(c.url).pathname==='/auth/v1/user'&&c.authorization===null)).toBe(true);
  await network(true);await page.reload();await expect(page.getByText(/Aucune copie locale autorisée/)).toBeVisible();
  await network(false);await page.clock.setFixedTime(now);await page.evaluate(({k,value})=>{localStorage.setItem(k,value);localStorage.setItem('doula-active-role','executant');},{k:authKey,value:original});await page.reload();await enroll();await network(true);await page.evaluate(k=>localStorage.removeItem(k),authKey);await page.reload();await unlock();await expect(page.getByText(fixtureName)).toBeVisible();
  // A true second tab changes UID while a valid vault is unlocked in the first.
  const other=await context.newPage();await other.goto('/#/login');
  await other.evaluate(({k,value})=>{const s=JSON.parse(value);s.user.id='other-account';localStorage.setItem(k,JSON.stringify(s));},{k:authKey,value:original});
  await expect(page.getByText(/Aucune copie locale autorisée/)).toBeVisible();await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();await other.close();
  await network(false);await expect(page.getByText(/Copie verrouillée dès le retour du réseau/)).toBeVisible();await expect(page.getByText(fixtureName)).toHaveCount(0);
  await network(false);await page.clock.setFixedTime(now);await page.evaluate(({k,value})=>{localStorage.setItem(k,value);localStorage.setItem('doula-active-role','executant');},{k:authKey,value:original});await page.goto('/#/login');await page.reload();await enroll();
  await network(true);await page.evaluate(k=>localStorage.removeItem(k),authKey);await page.reload();await unlock();await expect(page.getByText(fixtureName)).toBeVisible();
  // Changing the role across tabs is independently refused and purges the copy.
  const roleTab=await context.newPage();await roleTab.goto('/#/login');await roleTab.evaluate(()=>localStorage.setItem('doula-active-role','admin'));
  await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();await expect(page.getByText(fixtureName)).toHaveCount(0);await roleTab.close();
  await network(false);await page.clock.setFixedTime(now);await page.evaluate(({k,value})=>{localStorage.setItem(k,value);localStorage.setItem('doula-active-role','executant');},{k:authKey,value:original});await page.reload();await enroll();await network(true);await page.evaluate(k=>localStorage.removeItem(k),authKey);await page.reload();await unlock();await expect(page.getByText(fixtureName)).toBeVisible();
  await page.clock.setFixedTime(new Date(now.getTime()+24*3600000));await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();await expect(page.getByText(fixtureName)).toHaveCount(0);
  await page.clock.setFixedTime(now);await page.reload();await expect(page.getByText(/Aucune copie locale autorisée/)).toBeVisible();
  const after=await page.evaluate(async()=>{const db=await new Promise<IDBDatabase>((res,rej)=>{const r=indexedDB.open('ff_offline_v1',10);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});const get=(name:string,key:string)=>new Promise<any>((res,rej)=>{const r=db.transaction([name]).objectStore(name).get(key);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});const task=await get('outbox','synthetic-task'),photo=await get('photos_outbox','synthetic-photo');db.close();return {task,photo:{...photo,blob:await photo.blob.text()}};});expect(after).toEqual(journal);
  expect(calls.filter(c=>c.url.includes('/rest/v1/')&& !['GET','OPTIONS'].includes(c.method))).toEqual([]);expect(calls.filter(c=>c.url.includes('/storage/v1/')||c.url.includes('/rest/v1/rpc/'))).toEqual([]);
  await network(false);
});
