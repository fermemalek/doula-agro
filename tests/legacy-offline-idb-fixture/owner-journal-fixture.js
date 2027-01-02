// Disposable synthetic IndexedDB contract, NOT an app integration, no network.
// Identity strings here are fictional, not Auth credentials.
(() => {
const req=r=>new Promise((y,n)=>{r.onsuccess=()=>y(r.result);r.onerror=()=>n(r.error)});
const complete=t=>new Promise((y,n)=>{t.oncomplete=()=>y();t.onabort=()=>n(t.error||Error("aborted"));t.onerror=()=>{}});
const open=(name,version,upgrade)=>new Promise((y,n)=>{let r=indexedDB.open(name,version);r.onupgradeneeded=()=>upgrade(r.result);r.onerror=()=>n(r.error);r.onsuccess=()=>y(r.result)});
const ownerKey=(owner,farm)=>{if(!/^FICTIVE-[A-Z]+$/.test(owner)||!/^FICTIVE-[A-Z]+$/.test(farm))throw Error('unbound owner/farm');return [owner,farm]};
const key=(owner,farm,id)=>[...ownerKey(owner,farm),id];
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b); // fixture payload only fixed keys/primitive, not general canonical server hash
async function withTx(db,stores,mode,fn){const t=db.transaction(stores,mode);let done=complete(t);done.catch(()=>{});try{let v=await fn(t);await done;return v}catch(e){try{t.abort()}catch{}await done.catch(()=>{});throw e}}
async function newDb(){return open('ff_offline_owner_fixture_v1',1,d=>{
 d.createObjectStore('snapshot',{keyPath:['owner','farm','record']});
 const q=d.createObjectStore('journal',{keyPath:['owner','farm','key']});
 q.createIndex('record',['owner','farm','record']);
})}
async function legacyDb(){return open('ff_offline_legacy_fixture_v1',1,d=>{
 const a=d.createObjectStore('outbox',{keyPath:'client_id'});
 ['status','next_retry_at','table','op','created_at'].forEach(x=>a.createIndex(x,x));
 const p=d.createObjectStore('photos_outbox',{keyPath:'client_id'});
 ['status','next_retry_at','linked_outbox_id','created_at'].forEach(x=>p.createIndex(x,x));
 const c=d.createObjectStore('conflict_log',{keyPath:'id',autoIncrement:true});
 ['table','record_id','created_at','synced_to_server'].forEach(x=>c.createIndex(x,x));
})}
async function read(db,o,f,r){let record=key(o,f,r);return withTx(db,['snapshot','journal'],'readonly',async t=>{
 const s=await req(t.objectStore('snapshot').get(record));
 const qs=await req(t.objectStore('journal').index('record').getAll(record));
 const p=qs.find(q=>q.status==='pending');
 return {snapshot:s||null,pending:p||null,visible:p?p.payload:(s?s.payload:null)};
})}
async function snapshot(db,o,f,r,version,payload){let k=key(o,f,r);if(!Number.isSafeInteger(version)||version<1)throw Error('invalid version');return withTx(db,['snapshot'],'readwrite',async t=>{
 const st=t.objectStore('snapshot'),old=await req(st.get(k));
 if(old&&old.version>version)throw Error('stale snapshot');
 if(old&&old.version===version&&!eq(old.payload,payload))throw Error('contradictory version');
 await req(st.put({owner:o,farm:f,record:r,version,payload}));
})}
async function stage(db,o,f,r,k,baseVersion,payload,injectAbort=false){key(o,f,r);return withTx(db,['journal','snapshot'],'readwrite',async t=>{
 const j=t.objectStore('journal'),old=await req(j.get(key(o,f,k)));
 if(old){if(old.record!==r||old.baseVersion!==baseVersion||!eq(old.payload,payload))throw Error('key conflict');return old;}
 const s=await req(t.objectStore('snapshot').get(key(o,f,r)));
 if(!s||s.version!==baseVersion)throw Error('base stale or missing');
 const existing=await req(j.index('record').getAll(key(o,f,r)));
 if(existing.some(q=>q.status==='pending'))throw Error('unacknowledged record');
 const row={owner:o,farm:f,record:r,key:k,baseVersion,payload,status:'pending'};
 await req(j.add(row)); // no put replacing unacknowledged key
 if(injectAbort)throw Error('injected abort after stage');
 return row;
})}
// A receipt below is a fictive validated value passed by harness; NO real remote verification implemented.
// Pending cleared only on matching owner/record/key/baseVersion/payload and newer version; both stores commit together.
async function ack(db,o,f,r,k,receipt,injectAbort=false){key(o,f,r);return withTx(db,['journal','snapshot'],'readwrite',async t=>{
 const j=t.objectStore('journal'),st=t.objectStore('snapshot'),p=await req(j.get(key(o,f,k)));
 if(!p||p.record!==r||receipt.owner!==o||receipt.farm!==f||receipt.record!==r||receipt.key!==k||receipt.baseVersion!==p.baseVersion||!eq(receipt.payload,p.payload)||!Number.isSafeInteger(receipt.version)||receipt.version<=p.baseVersion)throw Error('receipt mismatch');
 if(p.status==='acked'){if(!eq(p.receipt,receipt))throw Error('receipt conflict');return p;}
 const s=await req(st.get(key(o,f,r)));
 // A newer independent snapshot needs reconciliation; preserve pending, never overwrite.
 if(s&&(s.version>receipt.version||(s.version===receipt.version&&!eq(s.payload,receipt.payload))))throw Error('receipt snapshot collision');
 await req(st.put({owner:o,farm:f,record:r,version:receipt.version,payload:receipt.payload}));
 if(injectAbort)throw Error('injected abort between receipt and journal');
 const row={...p,status:'acked',receipt};await req(j.put(row));return row;
})}
globalThis.fixture={req,withTx,newDb,legacyDb,read,snapshot,stage,ack};
})();
