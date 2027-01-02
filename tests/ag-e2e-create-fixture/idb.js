// REVIEW ONLY; synthetic IndexedDB new-task creation, no application or provider imports.
(() => {
'use strict';
const fail=s=>{throw Error(s)};
const ok=(v,s)=>{if(!v)fail(s)};
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const done=t=>new Promise((resolve,reject)=>{t.oncomplete=()=>resolve();t.onabort=()=>reject(t.error||Error('TX_ABORTED'));t.onerror=()=>{}});
async function transact(db,names,mode,fn){const t=db.transaction(names,mode);const d=done(t);d.catch(()=>{});try{const value=await fn(t);await d;return value}catch(e){try{t.abort()}catch{}await d.catch(()=>{});throw e}}
const stores=['legacy','authority','farmEpoch','selection','journal','draft','idmap','aliases','snapshot','snapshotHistory','quarantine','transportProof','transportObservation'];
const open=(name,version)=>new Promise((resolve,reject)=>{ok(/^FICTIVE_CREATE_ONLY_[a-f0-9-]+$/.test(name),'NAME_NOT_FIXTURE');const r=indexedDB.open(name,version);r.onblocked=()=>reject(Error('UPGRADE_BLOCKED'));r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('legacy'))db.createObjectStore('legacy',{keyPath:'id'});if(version===2)for(const n of stores.slice(1)){if(!db.objectStoreNames.contains(n)){const k={authority:['owner','farm'],farmEpoch:'farm',selection:'id',journal:'key',draft:'provisional',idmap:'result',aliases:'id',snapshot:'id',snapshotHistory:['id','generation','epoch','taskStateVersion'],quarantine:'id',transportProof:'key',transportObservation:['key','kind']}[n];db.createObjectStore(n,{keyPath:k})}}};r.onsuccess=()=>resolve(r.result)});
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
const actor=v=>typeof v==='string'&&/^FICTIVE-[A-Z]+$/.test(v);
const scope=(a,b)=>a.owner===b.owner&&a.farm===b.farm&&a.generation===b.generation&&a.epoch===b.epoch;
const keyOf=a=>[a.owner,a.farm];
const read=t=>n=>t.objectStore(n);
const scopeShape=a=>actor(a.owner)&&actor(a.farm)&&positive(a.generation)&&positive(a.epoch);
const bodyShape=b=>b&&Object.keys(b).sort().join(',')==='description,title'&&typeof b.title==='string'&&/^FICTIVE [A-Za-z0-9 _-]+$/.test(b.title)&&b.title.length<=80&&(b.description===null||(typeof b.description==='string'&&/^FICTIVE [A-Za-z0-9 _-]+$/.test(b.description)&&b.description.length<=120));
const canonical=(a,k,p,b)=>JSON.stringify({namespace:'FICTIVE_IDB_NEW_CREATE_V1',operation:'task.create.v1',owner:a.owner,farm:a.farm,generation:a.generation,authority_epoch:a.epoch,key:k,provisional:p,base:'ABSENT',baseVersion:0,title:b.title,description:b.description});
async function digest(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('')}
// Fixture authority and selection are NOT secure or independently authenticated. No automatic owner adoption.
// Farm-wide epoch shared across all memberships. Membership generations independent.
async function seedAuthority(db,a){ok(scopeShape(a),'SCOPE');return transact(db,['authority','farmEpoch'],'readwrite',async t=>{const get=read(t),f=await req(get('farmEpoch').get(a.farm));if(f)ok(f.epoch===a.epoch,'AUTHORITY_STALE');else await req(get('farmEpoch').add({farm:a.farm,epoch:a.epoch}));await req(get('authority').add({owner:a.owner,farm:a.farm,generation:a.generation,active:true}))})}
async function changeAuthority(db,a,active){ok(scopeShape(a)&&typeof active==='boolean','SCOPE');return transact(db,['authority','farmEpoch'],'readwrite',async t=>{const get=read(t),old=await req(get('authority').get(keyOf(a))),f=await req(get('farmEpoch').get(a.farm));ok(old&&f&&active!==old.active&&a.generation===old.generation+1&&a.epoch===f.epoch+1,'AUTHORITY_NOT_MONOTONE');await req(get('authority').put({owner:a.owner,farm:a.farm,generation:a.generation,active}));await req(get('farmEpoch').put({farm:a.farm,epoch:a.epoch}))})}
async function currentAuthority(t,l){const get=read(t),a=await req(get('authority').get(keyOf(l))),f=await req(get('farmEpoch').get(l.farm));return a?.active&&a.generation===l.generation&&f?.epoch===l.epoch}
async function select(db,a){ok(scopeShape(a),'SCOPE');return transact(db,['authority','farmEpoch','selection'],'readwrite',async t=>{const get=read(t);ok(await currentAuthority(t,a),'AUTHORITY_STALE');const prev=await req(get('selection').get('active'));const selected={id:'active',...a,selection:(prev?.selection??0)+1};await req(get('selection').put(selected));return selected})}
async function lease(t,l){const get=read(t),s=await req(get('selection').get('active'));ok(await currentAuthority(t,l)&&s&&scope(s,l)&&s.selection===l.selection,'LEASE_STALE')}
const writeStores=['authority','farmEpoch','selection','legacy','journal','draft','idmap','aliases','snapshot','snapshotHistory','quarantine','transportProof','transportObservation'];
async function freeId(get,id){ok(!(await req(get('aliases').get(id)))&&!(await req(get('legacy').get(id)))&&!(await req(get('snapshot').get(id)))&&!(await req(get('quarantine').get(id)))&&!(await req(get('idmap').get(id)))&&!(await req(get('journal').get(id)))&&!(await req(get('draft').get(id))),'ID_COLLISION')}
async function stage(db,l,k,p,b,{baseVersion=0,base='ABSENT',cut=false}={}){
 ok(scopeShape(l)&&uuid(k)&&uuid(p)&&k!==p&&bodyShape(b)&&baseVersion===0&&base==='ABSENT','INVALID_CREATE');
 const canon=canonical(l,k,p,b),hash=await digest(canon);
 return transact(db,writeStores,'readwrite',async t=>{await lease(t,l);const get=read(t),old=await req(get('journal').get(k));
 if(old){ok(scope(old,l)&&old.provisional===p&&old.canonical===canon&&old.hash===hash,'KEY_CONFLICT');return old}
 await freeId(get,k);await freeId(get,p);
 const row={key:k,provisional:p,owner:l.owner,farm:l.farm,generation:l.generation,epoch:l.epoch,operation:'task.create.v1',base:'ABSENT',baseVersion:0,canonical:canon,hash,body:{title:b.title,description:b.description},status:'pending'};
 await req(get('aliases').add({id:k,kind:'command',key:k}));await req(get('aliases').add({id:p,kind:'provisional',key:k}));await req(get('journal').add(row));
 if(cut)fail('CUT_STAGE');
 await req(get('draft').add({provisional:p,key:k,owner:l.owner,farm:l.farm,generation:l.generation,epoch:l.epoch,body:row.body,base:'ABSENT',baseVersion:0}));
 return row})
}
// E2E fixture variant: no fake ACK factory; only verified raw PG response adapter.
async function rowForSend(db,l,k){
 return transact(db,['authority','farmEpoch','selection','journal'],'readonly',async t=>{await lease(t,l);const row=await req(t.objectStore('journal').get(k));ok(row&&scope(row,l)&&(row.status==='pending'||row.status==='acked'),'SEND_SCOPE');return row})
}
async function ackFromTransport(db,l,k,envelope,{cut=''}={}){
 const staged=await rowForSend(db,l,k);
 const verified=await globalThis.transport.verify(staged,envelope); // independent browser SHA/canonical, no write yet
 const r=verified.local,core=verified.core,kind=verified.kind;
 return transact(db,writeStores,'readwrite',async t=>{await lease(t,l);const get=read(t),row=await req(get('journal').get(k));ok(row&&scope(row,l)&&row.canonical===staged.canonical&&row.hash===staged.hash&&row.provisional===staged.provisional,'ACK_SCOPE');
 const oldProof=await req(get('transportProof').get(k)),observation=await req(get('transportObservation').get([k,kind]));
 if(row.status==='acked'){const map=await req(get('idmap').get(r.result));ok(eq(row.receipt,r)&&oldProof&&eq(oldProof,core)&&map&&map.key===row.key&&map.provisional===row.provisional&&scope(map,row),'RECEIPT_CONFLICT');if(!observation)await req(get('transportObservation').add({key:k,kind}));return row}
 ok(row.status==='pending'&&!oldProof&&!observation,'RECEIPT_MISMATCH');const draft=await req(get('draft').get(row.provisional));ok(draft&&draft.key===row.key&&scope(draft,row)&&eq(draft.body,row.body),'DRAFT_MISSING');
 await freeId(get,r.result);
 await req(get('transportProof').add(core));await req(get('transportObservation').add({key:k,kind}));if(cut==='evidence')fail('CUT_EVIDENCE');
 const map={result:r.result,key:row.key,provisional:row.provisional,owner:row.owner,farm:row.farm,generation:row.generation,epoch:row.epoch,receiptSchemaVersion:1};
 await req(get('aliases').add({id:r.result,kind:'result',key:row.key}));await req(get('idmap').add(map));if(cut==='mapping')fail('CUT_MAPPING');
 await req(get('snapshot').add({id:r.result,owner:row.owner,farm:row.farm,generation:row.generation,epoch:row.epoch,taskStateVersion:1,deleted:false,projection:r.projection}));if(cut==='snapshot')fail('CUT_SNAPSHOT');
 const settled={...row,status:'acked',receipt:r};await req(get('journal').put(settled));if(cut==='journal')fail('CUT_JOURNAL');
 await req(get('draft').delete(row.provisional));return settled})
}
// Explicit simulated read assertion, not proof of actual server authentication. Harness-only.
// Payload scope and selection nonce captured at read request, rechecked at atomic apply.
const mockedRead=(l,s)=>({marker:'FICTIVE_READ_CURRENT',selection:l.selection,snapshot:{...s,owner:l.owner,farm:l.farm,generation:l.generation,epoch:l.epoch}});
const snapshotData=s=>({id:s.id,owner:s.owner,farm:s.farm,taskStateVersion:s.taskStateVersion,deleted:s.deleted,projection:s.projection});
const normalizeSnapshot=s=>({id:s.id,owner:s.owner,farm:s.farm,generation:s.generation,epoch:s.epoch,taskStateVersion:s.taskStateVersion,deleted:s.deleted,projection:s.projection});
async function refresh(db,l,proof){
 ok(proof?.marker==='FICTIVE_READ_CURRENT'&&proof.selection===l.selection,'READ_PROOF_REQUIRED');
 const raw=proof.snapshot;
 ok(raw&&uuid(raw.id)&&positive(raw.taskStateVersion)&&typeof raw.deleted==='boolean'&&scope(raw,l)&&(raw.deleted?raw.projection===null:raw.projection?.id===raw.id&&raw.projection.taskStateVersion===raw.taskStateVersion),'SNAPSHOT_INVALID');
 const s=normalizeSnapshot(raw);
 return transact(db,writeStores,'readwrite',async t=>{await lease(t,l);const get=read(t),map=await req(get('idmap').get(s.id)),current=await req(get('snapshot').get(s.id));
 if(!map){ok(!current,'UNMAPPED_SNAPSHOT');ok(!(await req(get('aliases').get(s.id)))&&!(await req(get('legacy').get(s.id))),'ID_COLLISION');const q=await req(get('quarantine').get(s.id));if(q){ok(eq(q,s),'QUARANTINE_CONFLICT');return 'quarantined'}await req(get('quarantine').add(s));return 'quarantined'}
 ok(map.owner===l.owner&&map.farm===l.farm&&current&&current.owner===l.owner&&current.farm===l.farm,'SNAPSHOT_SCOPE');ok(s.taskStateVersion>=current.taskStateVersion,'SNAPSHOT_STALE');
 if(s.taskStateVersion===current.taskStateVersion){ok(eq(snapshotData(s),snapshotData(current)),'SNAPSHOT_CONFLICT');if(scope(s,current))return 'unchanged';
 // Same task version only revalidated via explicit current mock read, retain old authority projection in append-only history.
 await req(get('snapshotHistory').add(current));await req(get('snapshot').put(s));return 'revalidated'}
 ok(!current.deleted||s.deleted,'TOMBSTONE_RECREATE');await req(get('snapshotHistory').add(current));await req(get('snapshot').put(s));return 'updated'})
}
async function visible(db,l){return transact(db,['authority','farmEpoch','selection','draft','snapshot'],'readonly',async t=>{await lease(t,l);const get=read(t);return{drafts:(await req(get('draft').getAll())).filter(x=>scope(x,l)),confirmed:(await req(get('snapshot').getAll())).filter(x=>scope(x,l)&&!x.deleted)}})}
async function all(db){return transact(db,stores,'readonly',async t=>{const out={};for(const n of stores)out[n]=await req(t.objectStore(n).getAll());return out})}
globalThis.fixture={open,transact,req,seedAuthority,changeAuthority,select,stage,rowForSend,ackFromTransport,mockedRead,refresh,visible,all};
})();
