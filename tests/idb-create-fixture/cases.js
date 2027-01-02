// Review only, not run. Assertions exact refusal; all state purely synthetic.
(async()=>{
const f=globalThis.fixture,out=document.getElementById('result'),log=s=>out.textContent+=s+'\n';
const ok=(v,s)=>{if(!v)throw Error(s||'assertion')},eq=(a,b)=>ok(JSON.stringify(a)===JSON.stringify(b),'state mismatch');
const refuse=async(fn,msg)=>{try{await fn()}catch(e){eq(e.message,msg);return}throw Error('expected '+msg)};
const u=()=>crypto.randomUUID(),name='FICTIVE_CREATE_ONLY_'+u(),A={owner:'FICTIVE-A',farm:'FICTIVE-F',generation:1,epoch:1},B={owner:'FICTIVE-B',farm:'FICTIVE-G',generation:1,epoch:1},A2={...A,owner:'FICTIVE-C'},AF={...A,farm:'FICTIVE-H'},body={title:'FICTIVE TASK ONE',description:null};let db,db2;
let groups=0;const group=async(n,fn)=>{await fn();log('PASS '+(++groups)+' '+n)};
const refresh=(d,l,s)=>f.refresh(d,l,f.mockedRead(l,s));const baseline=async()=>f.all(db);const unchanged=async b=>eq(await baseline(),b);
let l,k=u(),p=u(),legacyId=u(),oldBlob='FICTIVE opaque historical record',row,receipt;
try{
await group('C0 absent creation + v1 preservation + reopen',async()=>{
 const v1=await f.open(name,1);await f.transact(v1,['legacy'],'readwrite',t=>f.req(t.objectStore('legacy').add({id:legacyId,payload:oldBlob,owner:null})));v1.close();db=await f.open(name,2);
 await f.seedAuthority(db,A);await f.seedAuthority(db,B);await f.seedAuthority(db,A2);await f.seedAuthority(db,AF);l=await f.select(db,A);
 const b=await baseline();eq(b.legacy,[{id:legacyId,payload:oldBlob,owner:null}]);eq(b.snapshot,[]);eq(b.idmap,[]);
 await refuse(()=>f.stage(db,l,k,p,body,{base:'PRESENT',baseVersion:1}),'INVALID_CREATE');await unchanged(b);
 await refuse(()=>f.stage(db,l,k,p,body,{cut:true}),'CUT_STAGE');await unchanged(b);
 row=await f.stage(db,l,k,p,body);eq(row.base,'ABSENT');eq(row.baseVersion,0);const after=await baseline();eq(after.snapshot,[]);eq(after.draft.length,1);eq(after.journal.length,1);eq(after.aliases.length,2);db.close();db=await f.open(name,2);await unchanged(after);eq(await f.stage(db,l,k,p,body),row);await unchanged(after)
});
await group('C1 collision triplet, exact concurrent replay and distinct intent',async()=>{
 const b=await baseline();await refuse(()=>f.stage(db,l,k,u(),body),'KEY_CONFLICT');await refuse(()=>f.stage(db,l,u(),p,body),'ID_COLLISION');await refuse(()=>f.stage(db,l,p,u(),body),'ID_COLLISION');await refuse(()=>f.stage(db,l,legacyId,u(),body),'ID_COLLISION');await refuse(()=>f.stage(db,l,u(),legacyId,body),'ID_COLLISION');await refuse(()=>f.stage(db,l,k,p,{...body,title:'FICTIVE ALTERED'}),'KEY_CONFLICT');await unchanged(b);
 db2=await f.open(name,2);const kk=u(),pp=u();const [a,b2]=await Promise.all([f.stage(db,l,kk,pp,body),f.stage(db2,l,kk,pp,body)]);eq(a,b2);ok(a.key!==row.key);const after=await baseline();eq(after.journal.length,2);eq(after.draft.length,2);eq(after.snapshot,[]);eq(after.aliases.length,4)
});
await group('C2 receipt body/scope and collision against old, pending, refresh',async()=>{
 receipt=f.fakeReceipt(row,u());let b=await baseline();
 for(const patch of [{owner:B.owner},{farm:B.farm},{generation:2},{epoch:2},{key:u()},{provisional:u()},{baseVersion:1},{receiptSchemaVersion:2},{creationStateVersion:2},{hash:'bad'},{canonical:'bad'},{projection:{...receipt.projection,title:'FICTIVE FAKE'}}]){await refuse(()=>f.ack(db,l,{...receipt,...patch}),'RECEIPT_MISMATCH');await unchanged(b)}
 for(const result of [k,p]){await refuse(()=>f.ack(db,l,f.fakeReceipt(row,result)),'RECEIPT_COLLISION');await unchanged(b)}
 for(const result of [legacyId,b.journal.find(j=>j.key!==k).key,b.draft.find(j=>j.key!==k).provisional]){await refuse(()=>f.ack(db,l,f.fakeReceipt(row,result)),'ID_COLLISION');await unchanged(b)}
 for(const id of [k,p,legacyId]){const ss={id,owner:A.owner,farm:A.farm,taskStateVersion:1,deleted:false,projection:f.fakeReceipt(row,id).projection};await refuse(()=>refresh(db,l,ss),'ID_COLLISION');await unchanged(b)}
 const unknown=u(),s={id:unknown,owner:A.owner,farm:A.farm,taskStateVersion:1,deleted:false,projection:f.fakeReceipt(row,unknown).projection};
 eq(await refresh(db,l,s),'quarantined');b=await baseline();eq(b.snapshot,[]);await refuse(()=>f.ack(db,l,f.fakeReceipt(row,unknown)),'ID_COLLISION');await unchanged(b)
});
await group('C3 atomic ACK cutpoints + re-open + concurrent ACK exact',async()=>{
 const b=await baseline();for(const [cut,msg] of [['mapping','CUT_MAPPING'],['snapshot','CUT_SNAPSHOT'],['journal','CUT_JOURNAL']]){await refuse(()=>f.ack(db,l,receipt,{cut}),msg);db.close();db=await f.open(name,2);await unchanged(b)}
 const [a,a2]=await Promise.all([f.ack(db,l,receipt),f.ack(db2,l,receipt)]);eq(a,a2);eq(a.status,'acked');let after=await baseline();eq(after.idmap.length,1);eq(after.snapshot.length,1);eq(after.draft.length,1);eq(after.journal.find(x=>x.key===k).receipt,receipt);eq(after.idmap[0].result,receipt.result);eq(after.idmap[0].provisional,p);
 db.close();db=await f.open(name,2);await unchanged(after);await f.ack(db,l,receipt);await unchanged(after);await refuse(()=>f.ack(db,l,f.fakeReceipt(row,u())),'RECEIPT_CONFLICT');await unchanged(after);eq((await f.stage(db,l,k,p,body)).status,'acked');await unchanged(after);const other=after.journal.find(x=>x.key!==k);await refuse(()=>f.ack(db,l,f.fakeReceipt(other,receipt.result)),'ID_COLLISION');await unchanged(after)
});
await group('C4 late response/owner/farm switch and epoch/gen stale',async()=>{
 const b=await baseline(),other=b.journal.find(x=>x.key!==k),otherReceipt=f.fakeReceipt(other,u()),oldLease=l;let lb=await f.select(db2,B);
 const switched=await baseline();await refuse(()=>f.ack(db,oldLease,otherReceipt),'LEASE_STALE');await unchanged(switched);await refuse(()=>f.ack(db,lb,otherReceipt),'RECEIPT_MISMATCH');await unchanged(switched);eq(await f.visible(db2,lb),{drafts:[],confirmed:[]});await refuse(()=>f.stage(db,lb,k,p,body),'KEY_CONFLICT');await unchanged(switched);
 let lc=await f.select(db,A2);eq(await f.visible(db,lc),{drafts:[],confirmed:[]});const lf=await f.select(db,AF);eq(await f.visible(db,lf),{drafts:[],confirmed:[]});await refuse(()=>f.ack(db,lf,otherReceipt),'RECEIPT_MISMATCH');l=await f.select(db,A);await refuse(()=>f.ack(db,oldLease,otherReceipt),'LEASE_STALE');
 const original=b.snapshot.find(x=>x.id===receipt.result),aOldLease=l,oldRead=f.mockedRead(l,original);
 // Select A2 just before A revocation: same farm epoch must invalidate other membership's lease, not only A.
 const a2Before=await f.select(db2,A2);const beforeRevoke=await baseline();
 await refuse(()=>f.changeAuthority(db,{...A,generation:1,epoch:2},false),'AUTHORITY_NOT_MONOTONE');await unchanged(beforeRevoke);
 await f.changeAuthority(db,{...A,generation:2,epoch:2},false);let revoked=await baseline();await refuse(()=>f.visible(db2,a2Before),'LEASE_STALE');await refuse(()=>f.select(db2,A2),'AUTHORITY_STALE');await refuse(()=>f.ack(db,aOldLease,otherReceipt),'LEASE_STALE');await unchanged(revoked);
 const a2Fresh=await f.select(db2,{...A2,epoch:2});eq(await f.visible(db2,a2Fresh),{drafts:[],confirmed:[]});
 await f.changeAuthority(db,{...A,generation:3,epoch:3},true);await refuse(()=>f.visible(db2,a2Fresh),'LEASE_STALE');l=await f.select(db,{...A,generation:3,epoch:3});const fresh=await baseline();
 await refuse(()=>f.ack(db,l,otherReceipt),'RECEIPT_MISMATCH');await refuse(()=>f.ack(db,l,receipt),'RECEIPT_MISMATCH');
 await refuse(()=>f.refresh(db,l,original),'READ_PROOF_REQUIRED');await refuse(()=>f.refresh(db,l,oldRead),'READ_PROOF_REQUIRED');await unchanged(fresh);
 eq(await f.visible(db,l),{drafts:[],confirmed:[]});eq(fresh.draft.length,1);eq(fresh.legacy,b.legacy);eq(fresh.snapshot,b.snapshot);
 // Explicit fresh simulated external read, not a receipt and not an adoption of an unmatched local record.
 const serverMock={id:receipt.result,owner:A.owner,farm:A.farm,taskStateVersion:1,deleted:false,projection:receipt.projection};
 eq(await refresh(db,l,serverMock),'revalidated');const revalidated=await baseline();eq(revalidated.snapshotHistory,[original]);eq((await f.visible(db,l)).confirmed.length,1);eq(revalidated.journal,fresh.journal);eq(revalidated.draft,fresh.draft);eq(revalidated.idmap,fresh.idmap);eq(revalidated.legacy,fresh.legacy)
});
await group('C5 monotone snapshot not overwritten by replay or stale refresh',async()=>{
 // Fresh new intention under current authority; historical receipt with old authority remains unable to reconcile.
 const rr=await f.stage(db,l,u(),u(),body),r=f.fakeReceipt(rr,u());await f.ack(db,l,r);let b=await baseline();let s=b.snapshot.find(x=>x.id===r.result);
 const newer={...s,taskStateVersion:2,projection:{...s.projection,title:'FICTIVE MODIFIED',taskStateVersion:2}};eq(await refresh(db,l,newer),'updated');b=await baseline();await refuse(()=>refresh(db,l,s),'SNAPSHOT_STALE');await unchanged(b);await f.ack(db,l,r);await unchanged(b);
 await refuse(()=>refresh(db,l,{...newer,projection:{...newer.projection,title:'FICTIVE CONTRADICTION'}}),'SNAPSHOT_CONFLICT');await unchanged(b);
 const tomb={...newer,taskStateVersion:3,deleted:true,projection:null};eq(await refresh(db,l,tomb),'updated');b=await baseline();await f.ack(db,l,r);await unchanged(b);await refuse(()=>refresh(db,l,{...newer,taskStateVersion:4,projection:{...newer.projection,taskStateVersion:4}}),'TOMBSTONE_RECREATE');await unchanged(b);ok(!(await f.visible(db,l)).confirmed.some(x=>x.id===r.result))
});
await group('C6 final durability and unmatched history intact',async()=>{const b=await baseline();db.close();db2.close();db2=null;db=await f.open(name,2);await unchanged(b);eq(b.legacy,[{id:legacyId,payload:oldBlob,owner:null}]);eq(b.quarantine.length,1);eq(b.draft.length,1);eq(b.idmap.length,2);eq(b.snapshot.length,2);eq(b.snapshotHistory.length,3);eq(b.journal.length,3);eq(b.aliases.length,8);ok(b.snapshot.some(x=>x.deleted));eq(b.journal.filter(x=>x.status==='acked').length,2);eq(b.journal.filter(x=>x.status==='pending').length,1)});
log('TOTAL 7 PASS: native IndexedDB create-only, synthetic identities and receipts')
}catch(e){log('FAIL '+String(e.message||e))}finally{db?.close();db2?.close()}
})();
