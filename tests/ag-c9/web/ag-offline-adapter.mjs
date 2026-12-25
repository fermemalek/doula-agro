import {createBackup} from './backup-core.mjs';
import {encryptBackup,decryptBackup} from './encryption.mjs';
export const SCHEMA='AG-OFFLINE-IDB-v1';
export const STORES=['outbox','photos_outbox','conflict_log'];
export const SECTIONS=[...STORES,'native_counter'];
const SPEC={outbox:'client_id, status, next_retry_at, table, op, created_at',photos_outbox:'client_id, status, next_retry_at, linked_outbox_id, created_at',conflict_log:'++id, table, record_id, created_at, synced_to_server'};
export const opts={expectedAppId:'AG',expectedSchemaVersion:SCHEMA,requiredSections:SECTIONS};
const need=(x,e)=>{if(!x)throw Error('AG_OFFLINE: '+e)};
const req=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
const done=t=>new Promise((res,rej)=>{t.oncomplete=res;t.onabort=()=>rej(t.error??Error('abort'));t.onerror=()=>{}});
const plain=x=>x&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const str=x=>typeof x==='string'&&x.length>0&&x.length<=4096;
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const statuses=['pending','processing','synced','error'];
const b64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)};
const unb64=s=>{need(typeof s==='string'&&s.length<=2800000&&s.length%4===0&&/^[a-zA-Z0-9+/]*={0,2}$/.test(s),'photo base64');const b=Uint8Array.from(atob(s),c=>c.charCodeAt(0));need(b64(b)===s&&b.length<=2_000_000,'photo non canonique ou volumineuse');return b};
const hex=b=>[...new Uint8Array(b)].map(k=>k.toString(16).padStart(2,'0')).join('');
const sha=async b=>hex(await crypto.subtle.digest('SHA-256',b));
export function inspectSchema(db){
 need(db.name.startsWith('fm-ag-test-'),'source fixture isolée requise');
 need(db.objectStoreNames.length===3&&STORES.every(x=>db.objectStoreNames.contains(x)),'inventaire magasins incorrect');
 const tx=db.transaction(STORES,'readonly');
 for(const n of STORES){const s=tx.objectStore(n),fields=SPEC[n].split(',').map(x=>x.trim());need(s.keyPath===fields[0].replace('++','')&&s.autoIncrement===fields[0].startsWith('++'),'clé primaire différente '+n);need(s.indexNames.length===fields.length-1&&fields.slice(1).every(x=>s.indexNames.contains(x)),'index divergents '+n);for(const ix of fields.slice(1)){const i=s.index(ix);need(i.keyPath===ix&&!i.unique&&!i.multiEntry,'index inattendu '+ix)}}
}
function snapshot(db){
 inspectSchema(db);
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORES,'readwrite'),rows={};let pending=STORES.length,next=null,deliberate=false,fault;
  tx.onabort=()=>deliberate&&!fault?resolve({...rows,native_counter:[{store:'conflict_log',nextKey:next}]}):reject(fault??tx.error??Error('snapshot failed'));
  tx.oncomplete=()=>reject(Error('unexpected source commit'));
  const finish=()=>{if(--pending===0){deliberate=true;tx.abort()}};
  try{for(const n of STORES){const s=tx.objectStore(n),r=s.getAll();r.onerror=e=>fault=e.target.error;r.onsuccess=()=>{rows[n]=r.result;if(n!=='conflict_log')return finish();const p=s.add({});p.onerror=e=>fault=e.target.error;p.onsuccess=()=>{next=p.result;finish()}}}}catch(e){fault=e;tx.abort()}
 })
}
function validateRowKeys(rows,key){const ids=new Set();for(const r of rows){need(plain(r)&&(key==='id'?integer(r[key])&&r[key]>0:str(r[key]))&&!ids.has(r[key]),'clé invalide ou dupliquée');ids.add(r[key])}return ids}
async function checkRows(s){
 const out=validateRowKeys(s.outbox,'client_id'),photo=validateRowKeys(s.photos_outbox,'client_id'),ids=validateRowKeys(s.conflict_log,'id');
 for(const r of s.outbox)need(str(r.op)&&str(r.table)&&statuses.includes(r.status)&&integer(r.attempts)&&integer(r.created_at)&&integer(r.updated_at)&&integer(r.next_retry_at)&&Object.hasOwn(r,'payload'),'outbox invalide');
 for(const p of s.photos_outbox){need(str(p.filename)&&str(p.content_type)&&p.bucket==='parcel-photos'&&str(p.path)&&!p.path.split('/').some(x=>!x||x==='.'||x==='..')&&!p.path.includes('\\')&&statuses.includes(p.status)&&integer(p.attempts)&&integer(p.created_at)&&integer(p.next_retry_at),'photo invalide');need(p.linked_outbox_id==null||out.has(p.linked_outbox_id),'photo sans opération liée');need(plain(p.blob)&&Object.keys(p.blob).length===3&&p.blob.type===p.content_type,'blob descriptor');const b=unb64(p.blob.base64);need(await sha(b)===p.blob.sha256,'photo SHA');}
 for(const r of s.conflict_log)need(str(r.table)&&str(r.record_id)&&integer(r.created_at)&&typeof r.synced_to_server==='boolean'&&r.resolved_strategy==='last-write-wins'&&Object.hasOwn(r,'my_payload')&&Object.hasOwn(r,'server_snapshot'),'conflit invalide');
 const ctr=s.native_counter;need(ctr.length===1&&plain(ctr[0])&&Object.keys(ctr[0]).length===2&&ctr[0].store==='conflict_log'&&integer(ctr[0].nextKey)&&ctr[0].nextKey>0&&[...ids].every(x=>x<ctr[0].nextKey),'compteur invalide');
}
export async function exportOffline(db,password,createdAt=new Date().toISOString()){
 const sections=await snapshot(db);
 for(const row of sections.photos_outbox){need(row.blob instanceof Blob&&row.blob.size<=2_000_000,'photo non portable/trop volumineuse');const b=new Uint8Array(await row.blob.arrayBuffer());row.blob={type:row.blob.type,sha256:await sha(b),base64:b64(b)}}
 await checkRows(sections);
 const container=await createBackup({appId:'AG',schemaVersion:SCHEMA,createdAt,sections},{requiredSections:SECTIONS});
 return encryptBackup(JSON.stringify(container),password,opts);
}
export async function previewOffline(raw,password){
 const {payload}=await decryptBackup(raw,password,opts);await checkRows(payload.sections);return payload;
}
async function createNew(name){
 need(typeof name==='string'&&name.startsWith('fm-ag-test-'),'nouveau nom test obligatoire');
 return new Promise((res,rej)=>{let created=false;const r=indexedDB.open(name,1);r.onupgradeneeded=e=>{if(e.oldVersion!==0){r.transaction.abort();return}created=true;const db=r.result;for(const n of STORES){const f=SPEC[n].split(',').map(v=>v.trim()),s=db.createObjectStore(n,{keyPath:f[0].replace('++',''),autoIncrement:f[0].startsWith('++')});for(const ix of f.slice(1))s.createIndex(ix,ix)} };r.onsuccess=()=>{if(!created){r.result.close();rej(Error('profil existant refusé'))}else res(r.result)};r.onerror=()=>rej(r.error);r.onblocked=()=>rej(Error('profil bloqué'))})
}
export async function restoreOffline(raw,password,name,{confirmed=false,injectFailure=false}={}){
 need(confirmed===true,'confirmation fictive requise');
 const payload=await previewOffline(raw,password),s=structuredClone(payload.sections);
 for(const p of s.photos_outbox)p.blob=new Blob([unb64(p.blob.base64)],{type:p.blob.type});
 const db=await createNew(name);
 try{
  const t=db.transaction(STORES,'readwrite'),finished=done(t);
  for(const n of STORES){const store=t.objectStore(n);for(const r of s[n])store.add(r);if(n==='conflict_log'){const k=s.native_counter[0].nextKey-1;if(k>=1&&!s[n].some(r=>r.id===k)){store.add({id:k});store.delete(k)}}}
  if(injectFailure)t.abort();
  await finished;
  const check=await snapshot(db);need(check.native_counter[0].nextKey===s.native_counter[0].nextKey,'compteur post restore');for(const n of ['outbox','conflict_log'])need(JSON.stringify(check[n])===JSON.stringify(s[n]),'table différente');
  for(let i=0;i<check.photos_outbox.length;i++){const p=check.photos_outbox[i],q=s.photos_outbox[i];need(p.client_id===q.client_id&&await sha(await p.blob.arrayBuffer())===await sha(await q.blob.arrayBuffer()),'photo restaurée différente')}
  return {db,payload};
 }catch(e){db.close();await req(indexedDB.deleteDatabase(name));throw e}
}
