/** Rejouer sur build VITE_ISOLATED_TEST_MODE=true,
 * VITE_SUPABASE_URL=https://fm-backup-v22.localhost,
 * VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_fictitious.
 * Aucun domaine réel, aucun compte réel, données et jetons fictifs uniquement.
 */
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
const origin="http://127.0.0.1:4622";
const mockHost="fm-backup-v22.localhost";
const uid="00000000-0000-0000-0000-000000000099";
const external=[], forbidden=[], paged=[];
const expectedTables=["parcels","trees","module_records","recommendations","tasks","task_executions","alerts",
  "supplier_purchases","profiles","user_roles","conflict_log","weather_alert_settings","parcel_predictions","parcel_sections_config"];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try {
  const ctx=await browser.newContext({timezoneId:"Africa/Algiers",serviceWorkers:"block",acceptDownloads:true,viewport:{width:430,height:850}});
  const page=await ctx.newPage();
  await ctx.addInitScript(()=>Object.defineProperty(Navigator.prototype,"onLine",{get:()=>false,configurable:true}));
  await ctx.routeWebSocket("**/*", ws=>ws.close());
  await ctx.route("**/*",async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin===origin)return route.continue();
    const method=req.method();
    if(u.hostname!==mockHost){external.push(u.origin); return route.abort();}
    const headers={"content-type":"application/json","access-control-allow-origin":"*",
      "access-control-allow-headers":"*","access-control-allow-methods":"GET,HEAD,OPTIONS",
      "access-control-expose-headers":"content-range"};
    if(method==="OPTIONS") return route.fulfill({status:204,headers,body:""});
    if(method!=="GET"&&method!=="HEAD"){forbidden.push({path:u.pathname,method});return route.fulfill({status:405,headers,body:"{}"});}
    if(u.pathname.startsWith("/auth/v1/user")) return route.fulfill({status:200,headers,body:JSON.stringify({id:uid,aud:"authenticated",role:"authenticated",email:"fiction@example.invalid",user_metadata:{},app_metadata:{}})});
    const table=u.pathname.match(/^\/rest\/v1\/([^/]+)/)?.[1];
    if (!table) return route.fulfill({status:200,headers,body:"[]"});
    const count=req.headers().prefer?.includes("count=exact");
    if(!count){
      const body=table==="user_roles"?[{id:"role1",user_id:uid,role:"admin"}]:
        table==="supplier_purchases"?[{id:"agrimax-fixture",supplier_name:"Fournisseur fictif",product_name:"Produit fictif",
          purchase_date:"2026-12-01",quantity:2,unit:"kg",price_per_unit:3,total_cost:6,paid_amount:6,consumed:0}]:[];
      return route.fulfill({status:200,headers,body:JSON.stringify(body)});
    }
    const from=Number(u.searchParams.get("offset")||req.headers().range?.split("-")[0]||0);
    const limit=Math.min(Number(u.searchParams.get("limit")||500),1000);
    paged.push({table,from,limit,order:u.searchParams.get("order"),method});
    if(["parcel_predictions","parcel_sections_config"].includes(table))
      return route.fulfill({status:404,headers,body:JSON.stringify({code:"PGRST205",message:"CANARY_BACKEND_ERROR"})});
    const rows=table==="parcels"?Array.from({length:1205},(_,i)=>({id:String(i).padStart(5,"0"),name:"Parcelle fictive",type:"olivier",status:"sain",position:i,metadata:{}})):
      table==="module_records"?[{id:"mr-fixture",payload:{quantity:4,api_key:"CANARY_REMOTE_KEY",json:JSON.stringify({recovery_key:"CANARY_REMOTE_RECOVERY",business:9})}}]:[];
    const body=rows.slice(from,from+limit);
    headers["content-range"]=body.length?`${from}-${from+body.length-1}/${rows.length}`:`*/${rows.length}`;
    return route.fulfill({status:200,headers,body:JSON.stringify(body)});
  });
  await page.goto(origin+"/fixture-empty.html");
  await page.evaluate(async ({uid})=>{
    const token="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwOTkiLCJleHAiOjQxMDI0NDQ4MDB9.mock";
    localStorage.setItem("sb-fm-backup-v22-auth-token",JSON.stringify({access_token:token,token_type:"bearer",expires_in:86400,expires_at:Math.floor(Date.now()/1000)+86400,refresh_token:"CANARY_FAKE_SESSION_TOKEN",user:{id:uid,aud:"authenticated",role:"authenticated",email:"fiction@example.invalid",user_metadata:{},app_metadata:{},created_at:"2026-01-01T00:00:00Z"}}));
    localStorage.setItem("doula-config",JSON.stringify({role:"admin",bgColor:"",bgImage:"",configured:true,lang:"fr"}));
    localStorage.setItem("assistant-memoire-recovery-key","CANARY_AM_RECOVERY");
    localStorage.setItem("doula-ovin-animals","CANARY_OVIN");
    localStorage.setItem("firebaseLocalStorage","CANARY_FIREBASE");
    localStorage.setItem("doula-device-id","CANARY_DEVICE");
    for(const flag of ["doula-agrimax-seeded-v1","doula_seed_bordereau_36387","doula_seed_bordereau_001_2026","doula_seed_bordereau_002_2026","doula_seed_bordereau_2026_03","doula_seed_frigo_achats_2026","doula_team_members_migrated_real_7_v1"])localStorage.setItem(flag,"1");
    localStorage.setItem("doula-suppliers",JSON.stringify([{id:"agrimax-fixture",supplierName:"Fournisseur fictif",productName:"Produit fictif",purchaseDate:"2026-12-01",quantity:2,unit:"kg",pricePerUnit:3,totalCost:6,paidAmount:6,consumed:0}]));
    localStorage.setItem("doula_team_members_v1","[]");
    localStorage.setItem("doula-needs-draft-v1:p3:2027",JSON.stringify({crop:"olive-fictif",proof:"preuve",nested:{recovery_key:"CANARY_LOCAL_KEY"},serialized:JSON.stringify({password:"CANARY_NESTED_PASSWORD",quantity:12})}));
    localStorage.setItem("doula_reco_draft_v2_prod_other-account","CANARY_OTHER_ACCOUNT");
    localStorage.setItem("doula_reco_draft_v2_isolated_"+uid,JSON.stringify({draft:"brouillon-fictif"}));
    sessionStorage.setItem("doula_isolated_test_session_v1","admin_test");
    sessionStorage.setItem("doula-session-active","1");
    const setup=(name,version,init)=>new Promise((resolve,reject)=>{
      const r=indexedDB.open(name,version);r.onupgradeneeded=()=>init(r.result);
      r.onerror=()=>reject(r.error);r.onsuccess=()=>{r.result.close();resolve(null);};
    });
    await setup("ff_offline_v1",10,db=>{
      const out=db.createObjectStore("outbox",{keyPath:"client_id"});
      for(const k of ["status","next_retry_at","table","op","created_at"])out.createIndex(k,k);
      out.add({client_id:"op-fixture",status:"synced",op:"task.update",table:"tasks",attempts:0,next_retry_at:0,created_at:0,updated_at:0,payload:{quantity:8,secret:"CANARY_AG_IDB",embedded:JSON.stringify({cryptokey:"CANARY_EMBEDDED",value:"fictif"})}});
      const photos=db.createObjectStore("photos_outbox",{keyPath:"client_id"});
      for(const k of ["status","next_retry_at","linked_outbox_id","created_at"])photos.createIndex(k,k);
      photos.add({client_id:"photo-fixture",status:"synced",next_retry_at:0,created_at:0,attempts:0,blob:new Blob(["CANARY_IMAGE_BINARY"]),filename:"fictif.png",bucket:"fake",path:"fake"});
      const conflicts=db.createObjectStore("conflict_log",{keyPath:"id",autoIncrement:true});
      for(const k of ["table","record_id","created_at","synced_to_server"]) conflicts.createIndex(k,k);
    });
    await setup("assistant-memoire",1,db=>db.createObjectStore("records",{keyPath:"id"}).add({id:"x",recovery_key:"CANARY_AM_DB"}));
    await setup("firebaseLocalStorageDb",1,db=>db.createObjectStore("record",{keyPath:"id"}).add({id:"x",token:"CANARY_FIREBASE_DB"}));
    await setup("doula-ovin",1,db=>db.createObjectStore("animals",{keyPath:"id"}).add({id:"x",notes:"CANARY_OVIN_DB"}));
  },{uid});
  await page.goto(origin+"/#/configuration");
  const button=page.getByRole("button",{name:"Sauvegarder / Exporter (JSON)",exact:true});
  await button.waitFor({timeout:15000}); await button.scrollIntoViewIfNeeded(); await page.waitForTimeout(1500);
  await page.evaluate(()=>{
    window.exportAccess={dbs:[],transactions:[],writes:[]};
    const open=IDBFactory.prototype.open,tx=IDBDatabase.prototype.transaction;
    IDBFactory.prototype.open=function(...args){window.exportAccess.dbs.push(args[0]);return open.apply(this,args)};
    IDBDatabase.prototype.transaction=function(...args){window.exportAccess.transactions.push({db:this.name,mode:args[1]||"readonly"});return tx.apply(this,args)};
    const set=Storage.prototype.setItem,remove=Storage.prototype.removeItem;
    Storage.prototype.setItem=function(...args){window.exportAccess.writes.push(args[0]);return set.apply(this,args)};
    Storage.prototype.removeItem=function(...args){window.exportAccess.writes.push(args[0]);return remove.apply(this,args)};
  });
  const writesBefore=forbidden.length;
  const downloaded=page.waitForEvent("download",{timeout:45000});
  await button.click();
  const dl=await downloaded;
  await dl.saveAs("../export-ui-fictif.json");
  const raw=await fs.readFile("../export-ui-fictif.json","utf8");
  const packet=JSON.parse(raw);
  console.log("version",packet.version,"auth",packet.data.supabase.authenticated,"tables",packet.data.supabase.tables.map(t=>[t.table,t.status,t.rowCount]),"paging",paged);
  assert.equal(packet.version,"2.2.0");
  assert.equal(packet.readOnly,true); assert.equal(packet.completeness,"partial");
  assert.equal(packet.scope.rlsLimited,true); assert.equal(packet.scope.draftAccountVerified,true); assert.equal(packet.scope.atomicSnapshot,false);
  assert(packet.missingResources.includes("supabase_storage_files"));
  assert(packet.missingResources.includes("restoration_not_validated"));
  assert.equal(packet.checksums.payloadSha256,createHash("sha256").update(JSON.stringify(packet.data,null,2)).digest("hex"));
  assert.equal(packet.data.supabase.authenticated,true);
  assert.deepEqual(packet.data.supabase.tables.map(t=>t.table),expectedTables);
  assert.deepEqual(paged.filter(x=>x.table==="parcels").map(x=>x.from),[0,500,1000]);
  assert.equal(packet.data.supabase.tables.find(x=>x.table==="parcels").rowCount,1205);
  assert.equal(packet.data.supabase.tables.find(x=>x.table==="parcels").expectedRowCount,1205);
  assert.equal(packet.data.supabase.tables.find(x=>x.table==="parcel_predictions").status,"error");
  assert.equal(packet.data.supabase.tables.find(x=>x.table==="parcel_sections_config").status,"error");
  assert.equal(packet.data.local.indexedDB.length,1);
  assert.equal(packet.data.local.indexedDB[0].name,"ff_offline_v1");
  assert.equal(packet.data.local.indexedDB[0].rowCount,2);
  assert.equal(packet.inventory.binaryValuesExcluded,1);
  assert(packet.data.local.localStorage["doula-suppliers"]);
  assert(packet.data.local.localStorage["doula-needs-draft-v1:p3:2027"]);
  assert(packet.data.local.localStorage["doula_reco_draft_v2_isolated_"+uid]);
  assert(!raw.includes("CANARY_"),"sensitive or foreign simulated data leaked");
  const localSuppliers=JSON.parse(packet.data.local.localStorage["doula-suppliers"]);
  assert.equal(localSuppliers.length,1);assert.equal(localSuppliers[0].id,"agrimax-fixture");
  const draft=JSON.parse(packet.data.local.localStorage["doula-needs-draft-v1:p3:2027"]);
  assert.equal(draft.crop,"olive-fictif");assert.deepEqual(JSON.parse(draft.serialized),{quantity:12});
  console.log("Background blocked writes before export",writesBefore,"after",forbidden.length,"during",forbidden.slice(writesBefore));
  assert.equal(forbidden.length,writesBefore,"write attempted during export");
  const accesses=await page.evaluate(()=>window.exportAccess);
  console.log("Access instrumentation:",JSON.stringify(accesses));
  assert(accesses.dbs.every(name=>name==="ff_offline_v1"));
  assert(accesses.transactions.every(tx=>tx.db==="ff_offline_v1"&&tx.mode==="readonly"));
  assert(!accesses.writes.some(key=>["assistant-memoire-recovery-key","doula-ovin-animals","doula-suppliers"].includes(key)));
  assert.deepEqual(accesses.writes,[],"aucune écriture localStorage durant export");
  await page.getByText("Détails de cet export partiel").waitFor();
  await page.getByText("Détails de cet export partiel").click();
  await page.screenshot({path:"../configuration-v22.png",fullPage:true});
  console.log("PASS Configuration: export JSON AG fictif téléchargé; 1 205 lignes, 3 pages, secrets exclus, base AG readonly seule, SHA-256 valide, statut partiel. Requêtes externes bloquées:",external.length);
}finally{await browser.close()}
