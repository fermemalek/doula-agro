import { test, expect } from "@playwright/test";

const backend = "https://ag-webfix.invalid";
const authKey = "sb-ag-webfix-auth-token";
const copyKey = "doula-offline-consultation-v1";
const uid = "00000000-0000-0000-0000-000000000099";
const fixtureName = "P1 - copie TEST explicite";

// This spec needs the same non-production fixture build as doula-agro.spec.ts,
// plus enabled app-shell SW. All external origins except the intercepted fixture
// are blocked; no real account, credential, data or server is contacted.
test.use({ serviceWorkers:"allow" });
test("online authenticated copy, actual offline reload, expiry and account separation", async ({page, context}) => {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const now = new Date("2026-04-19T10:00:00+01:00");
  const expiry = Math.floor(now.getTime()/1000)+3600;
  const calls:{url:string;method:string}[]=[];
  await page.clock.setFixedTime(now);
  await context.route("**/*", async route => {
    const request=route.request(), url=new URL(request.url()), method=request.method();
    if (url.origin===origin) return route.continue();
    if (url.origin!==backend) return route.abort();
    calls.push({url:request.url(),method});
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
  await page.addInitScript(({authKey,uid,expiry})=>{
    if(localStorage.getItem("offline-test-initialized"))return;
    localStorage.setItem("offline-test-initialized","1");
    const token=[btoa(JSON.stringify({alg:"HS256",typ:"JWT"})),btoa(JSON.stringify({sub:uid,exp:expiry,iat:expiry-3600,role:"authenticated"})),"synthetic-signature"].join(".");
    localStorage.setItem(authKey,JSON.stringify({access_token:token,refresh_token:"synthetic-refresh",expires_at:expiry,expires_in:3600,token_type:"bearer",user:{id:uid,aud:"authenticated",role:"authenticated",email:"qa-executant@example.invalid",user_metadata:{},app_metadata:{provider:"fixture"},created_at:"2026-01-01T00:00:00Z"}}));
    localStorage.setItem("doula-active-role","executant");
    localStorage.setItem("doula-last-uid",uid);
  },{authKey,uid,expiry});
  await page.goto("/#/login");
  await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toContain(fixtureName);
  expect(calls.some(c=>c.url.includes("/auth/v1/user"))).toBe(true);
  expect(calls.some(c=>c.url.includes("/rest/v1/user_roles")&&c.url.includes("user_id=eq."))).toBe(true);
  expect(calls.some(c=>c.url.includes("/rest/v1/parcels")&&c.url.includes("farm_id=eq."))).toBe(true);
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  const before = calls.length;
  await context.setOffline(true);
  await page.goto("/#/parcelle/pommier1");
  await page.reload();
  await expect(page.getByRole("heading",{name:"Doula Agro — hors connexion"})).toBeVisible();
  await expect(page.getByText(fixtureName)).toBeVisible();
  await expect(page.getByRole("region",{name:"Phases phénologiques"})).toHaveCount(0);
  // A valid (non-expired) copy must be removed, not just hidden, on account switch.
  const original=await page.evaluate(k=>localStorage.getItem(k)!,authKey);
  await page.evaluate(k=>{
    const session=JSON.parse(localStorage.getItem(k)!);
    session.user.id="other-account";
    localStorage.setItem(k,JSON.stringify(session));
    window.dispatchEvent(new StorageEvent("storage",{key:k}));
  },authKey);
  await expect(page.getByText(/Aucune copie locale autorisée/)).toBeVisible();
  await expect(page.getByText(fixtureName)).toHaveCount(0);
  await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();
  // Restore fixture A and rewarm via real captured HTTP reads, not stale snapshot.
  await context.setOffline(false);
  await page.evaluate(({k,value})=>localStorage.setItem(k,value),{k:authKey,value:original});
  await page.goto("/#/login");
  await page.reload();
  await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toContain(fixtureName);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(fixtureName)).toBeVisible();
  await page.clock.setFixedTime(new Date(expiry*1000));
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(page.getByText(/Aucune copie locale autorisée/)).toBeVisible();
  await expect(page.getByText(fixtureName)).toHaveCount(0);
  await page.clock.setFixedTime(now);
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(page.getByText(/Aucune copie locale autorisée/)).toBeVisible();
  await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),copyKey)).toBeNull();
  expect(calls.slice(before).filter(c=>c.url.includes("/rest/v1/")&&c.method!=="GET")).toEqual([]);
  expect(calls.filter(c=>c.url.includes("/rest/v1/")&&!["GET","OPTIONS"].includes(c.method))).toEqual([]);
  await context.setOffline(false);
});
