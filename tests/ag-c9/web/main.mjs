import {registerPlugin} from './capacitor-core.mjs';
import {createAGSandbox} from './ag-native-sandbox.mjs';
import {exportOffline,previewOffline} from './ag-offline-adapter.mjs';
const $=id=>document.getElementById(id);
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const complete=t=>new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onabort=()=>reject(t.error??Error('transaction annulée'));t.onerror=()=>{}});
const must=(v,m)=>{if(!v)throw Error(m)};
const SOURCE='fm-ag-test-source-c9',DEST='fm-ag-test-restored-c9';
const schema={outbox:'client_id, status, next_retry_at, table, op, created_at',photos_outbox:'client_id, status, next_retry_at, linked_outbox_id, created_at',conflict_log:'++id, table, record_id, created_at, synced_to_server'};
const out={client_id:'FAKE-OUT',op:'execution.create',table:'task_executions',record_id:'FAKE-TASK',payload:{note:'FICTIF'},status:'pending',attempts:0,next_retry_at:100,created_at:90,updated_at:95,base_updated_at:null};
const photo={client_id:'FAKE-PHOTO',blob:new Blob([new Uint8Array([0,66,255,3,2,1])],{type:'image/png'}),filename:'fictive.png',content_type:'image/png',bucket:'parcel-photos',path:'fictif/executions/fictive.png',linked_outbox_id:out.client_id,linked_field:'photo_urls',status:'pending',attempts:0,next_retry_at:100,created_at:90};
const conflict={id:1,table:'tasks',record_id:'FAKE-TASK',base_updated_at:null,server_updated_at:null,my_payload:{x:1},server_snapshot:{x:2},resolved_strategy:'last-write-wins',created_at:99,synced_to_server:false};
let db,accepted=false,busy=false;
// The browser-only test runner supplies this in a local synthetic origin. APK uses actual native plugins.
const reg=globalThis.__agMockRegister??registerPlugin;
const bridge=createAGSandbox({registerPlugin:reg});
const buttons=['ag-export','ag-open','ag-restore','ag-notif-start','ag-notif-cancel-a','ag-notif-state'];
function controls(){for(const b of buttons)$(b).disabled=busy||!db||(b==='ag-restore'&&!accepted)}
function clear(){const password=$('ag-password').value,confirmation=$('ag-confirm').value;$('ag-password').value='';$('ag-confirm').value='';return {password,confirmation}}
function report(r){$('ag-counts').replaceChildren();for(const [section,n] of Object.entries(r.counts??{})){const li=document.createElement('li');li.textContent=section+': '+n;$('ag-counts').append(li)}}
async function existing(name){return new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onupgradeneeded=()=>r.transaction.abort();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function seed(){let created=false;
 const c=await new Promise((resolve,reject)=>{const r=indexedDB.open(SOURCE,1);
  r.onupgradeneeded=e=>{must(e.oldVersion===0,'version source');created=true;for(const [n,sig] of Object.entries(schema)){const f=sig.split(',').map(x=>x.trim()),s=r.result.createObjectStore(n,{keyPath:f[0].replace('++',''),autoIncrement:f[0].startsWith('++')});for(const ix of f.slice(1))s.createIndex(ix,ix)}};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 if(created){const t=c.transaction(Object.keys(schema),'readwrite'),end=complete(t);t.objectStore('outbox').add(out);t.objectStore('photos_outbox').add(photo);const s=t.objectStore('conflict_log');s.add(conflict);s.add({...conflict,id:900});s.delete(900);await end}
 const t=c.transaction(Object.keys(schema),'readonly');
 const counts=await Promise.all(Object.keys(schema).map(k=>req(t.objectStore(k).count())));
 must(counts.every(n=>n===1),'source fictive modifiée');return c;
}
async function guard(id,fn){if(busy)return;busy=true;controls();$(id).textContent='En cours';try{await fn()}catch(e){$(id).textContent='REFUS : '+String(e.message??e)}finally{busy=false;controls()}}
$('ag-export').onclick=()=>guard('ag-status',async()=>{const {password,confirmation}=clear();accepted=false;bridge.clearPreview();const r=await bridge.saveOffline(db,password,confirmation,new Date().toISOString());report(r);$('ag-status').textContent=r.status==='cancelled'?'Export annulé':'SAF enregistré et relu intégralement';});
$('ag-open').onclick=()=>guard('ag-status',async()=>{const {password}=clear();accepted=false;bridge.clearPreview();report({});const r=await bridge.openOffline(password);if(r.status==='cancelled'){$('ag-status').textContent='Sélection annulée';return}report(r);accepted=true;$('ag-status').textContent='Archive authentifiée par mot de passe – aperçu seul';});
$('ag-restore').onclick=()=>guard('ag-status',async()=>{
 const {password}=clear();must(accepted,'aperçu requis');accepted=false;
 const r=await bridge.restoreNew(password,DEST,SOURCE,'RESTAURER-AG-TEST');
 const dst=await existing(DEST);try{
  const stamp='2026-12-25T10:00:00Z',old=await previewOffline(await exportOffline(db,password,stamp),password),next=await previewOffline(await exportOffline(dst,password,stamp),password);
  must(JSON.stringify(old.sections)===JSON.stringify(next.sections),'source/destination différentes');
  must(next.sections.photos_outbox[0].blob.base64==='AEL/AwIB','photo octets');
  must(next.sections.native_counter[0].nextKey===901,'compteur');
  const tx=dst.transaction('conflict_log','readwrite'),end=complete(tx),{id,...value}=conflict,n=await req(tx.objectStore('conflict_log').add(value));await end;must(n===901,'générateur réel');
 }finally{dst.close()}
 report(r);$('ag-status').textContent='Restauration indépendante validée – 3 magasins, Blob, compteur 901, source intacte';
});
const key='fm-ag-testsim-c9-fixture-ledger';
const load=()=>{const v=localStorage.getItem(key);return v?JSON.parse(v):{tasks:[],ledger:{}}};
const store=x=>localStorage.setItem(key,JSON.stringify(x));
const prefs={enabled:true,silent:false,allowUrgent:false};
const actor={authenticated:true,farmId:'farm-c9-fiction',userId:'user-c9-fiction',role:'executant'};
const iso=ms=>new Date(ms).toISOString();
const makeTask=(id,due,stamp)=>({id,farm_id:actor.farmId,assigned_to:actor.userId,title:'FICTIF '+id,description:'[Rappel: 1 heure avant]',kind:'generale',priority:'normale',status:'a_faire',due_date:iso(due+3600000),updated_at:iso(stamp)});
async function plan(state){const input={identity:actor,now:new Date().toISOString(),days:1,ledger:state.ledger,decodeTaskDescription:v=>({reminderPrefix:v}),snapshot:{scope:{farmId:actor.farmId,userId:actor.userId},complete:true,approvalComplete:true,reminderAudienceComplete:true,tasks:state.tasks,approvedTaskRevisions:state.tasks.map(t=>({taskId:t.id,updated_at:t.updated_at})),reminders:[],authorizedFarmReminderIds:[]}};
 const r=await bridge.reconcileBusiness(input,prefs);must(r.complete,'pont non confirmé '+JSON.stringify(r.journal??[]));state.ledger=r.ledger;store(state);$('ag-notif-proof').textContent=JSON.stringify({actual:r.actual.map(x=>({key:x.key,id:x.id,actualMode:x.actualMode})),journal:r.journal});return r;}
$('ag-notif-start').onclick=()=>guard('ag-notif-status',async()=>{const state=load();must(state.tasks.length===0,'recette déjà planifiée');const n=Date.now(),due=n+95000;state.tasks=[makeTask('A',due,n),makeTask('B',due,n)];const r=await plan(state);must(r.actual.length===2,'A/B non planifiées');$('ag-notif-status').textContent='A et B planifiées';});
$('ag-notif-cancel-a').onclick=()=>guard('ag-notif-status',async()=>{const state=load();must(state.tasks.length===2,'A/B absentes');state.tasks=state.tasks.map(t=>t.id==='A'?{...t,status:'annule',updated_at:new Date().toISOString()}:t);const r=await plan(state);must(r.actual.length===1&&r.actual[0].key.includes('B'),'annulation ciblée non prouvée');$('ag-notif-status').textContent='A annulée, B conservée';});
$('ag-notif-state').onclick=()=>guard('ag-notif-status',async()=>{const r=await reg('FmAlarm').listManaged();must(r.status==='journal-only','journal indisponible');$('ag-notif-proof').textContent=JSON.stringify(r);$('ag-notif-status').textContent='Journal relu (pas preuve OS)';});
seed().then(v=>{db=v;$('ag-ready').textContent='Prêt – source fictive isolée';controls()}).catch(e=>{$('ag-ready').textContent='REFUS : '+e.message});
