// Synthetic browser adapter. No provider, bearer token, production or app imports.
(() => {
'use strict';
const VERSION='AG_E2E_ADAPTER_V1',id=n=>'a7770000-0000-4000-8000-0000000000'+String(n).padStart(2,'0');
const profile=Object.freeze({'FICTIVE-A/FICTIVE-F':Object.freeze({actor:id(11),farm:id(1)}),'FICTIVE-C/FICTIVE-F':Object.freeze({actor:id(12),farm:id(1)}),'FICTIVE-B/FICTIVE-G':Object.freeze({actor:id(13),farm:id(2)})});
const fail=s=>{throw Error(s)}, ok=(v,s)=>{if(!v)fail(s)},uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const keys=(v,expected)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===expected.split(',').sort().join(',');
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const pgText=o=>'{'+Object.keys(o).sort((a,b)=>a.length-b.length||(a<b?-1:a>b?1:0)).map(k=>JSON.stringify(k)+': '+JSON.stringify(o[k])).join(', ')+'}'; // ASCII flat PG17 fixture
function command(row){return {adapter:VERSION,owner:row.owner,farm:row.farm,generation:row.generation,epoch:row.epoch,key:row.key,provisional:row.provisional,base:'ABSENT',baseVersion:0,body:row.body,localHash:row.hash}}
async function verify(row,envelope){
 const m=profile[row.owner+'/'+row.farm];ok(m,'ADAPTER_SCOPE');
 const localCanonical=JSON.stringify({namespace:'FICTIVE_IDB_NEW_CREATE_V1',operation:'task.create.v1',owner:row.owner,farm:row.farm,generation:row.generation,authority_epoch:row.epoch,key:row.key,provisional:row.provisional,base:'ABSENT',baseVersion:0,title:row.body.title,description:row.body.description});
 ok(row.canonical===localCanonical&&row.hash===await sha(localCanonical),'LOCAL_CANONICAL');
 const pgCanonical=pgText({namespace:'FICTIVE_LOCAL_17',canonical_version:'pg17_fixed_jsonb_v1',operation:'task.create.v1',actor:m.actor,farm:m.farm,generation:row.generation,authority_epoch:row.epoch,key:row.key,provisional_id:row.provisional,base:'ABSENT',title:row.body.title,description:row.body.description,assigned_to:m.actor,kind:'generale',priority:'normale',status:'a_faire',due_date:null,parcel_id:null,linked_alert_id:null,recurrence:null});
 const pgHash=await sha(pgCanonical);
 ok(keys(envelope,'adapter,receipt')&&envelope.adapter===VERSION,'RAW_MISMATCH');
 const q=envelope.receipt;
 ok(keys(q,'command_key,provisional_id,result_id,body_sha256,receipt_schema_version,creation_state_version,projection,replayed,fictive')&&q.command_key===row.key&&q.provisional_id===row.provisional&&uuid(q.result_id)&&q.result_id!==row.key&&q.result_id!==row.provisional&&q.body_sha256===pgHash&&q.receipt_schema_version===1&&q.creation_state_version===1&&q.fictive===true&&typeof q.replayed==='boolean','RAW_MISMATCH');
 const v=q.projection;ok(keys(v,'id,farm_id,title,description,status,task_state_version')&&v.id===q.result_id&&v.farm_id===m.farm&&v.title===row.body.title&&v.description===row.body.description&&v.status==='a_faire'&&v.task_state_version===1,'RAW_MISMATCH');
 const rawCore={command_key:q.command_key,provisional_id:q.provisional_id,result_id:q.result_id,body_sha256:q.body_sha256,receipt_schema_version:q.receipt_schema_version,creation_state_version:q.creation_state_version,projection:{id:v.id,farm_id:v.farm_id,title:v.title,description:v.description,status:v.status,task_state_version:v.task_state_version},fictive:q.fictive};
 const local={key:q.command_key,provisional:q.provisional_id,result:q.result_id,owner:row.owner,farm:row.farm,generation:row.generation,epoch:row.epoch,operation:row.operation,base:'ABSENT',baseVersion:0,canonical:localCanonical,hash:row.hash,receiptSchemaVersion:q.receipt_schema_version,creationStateVersion:q.creation_state_version,projection:{id:v.id,title:v.title,description:v.description,status:v.status,taskStateVersion:v.task_state_version}};
 return {local,core:{key:row.key,adapter:VERSION,localCanonical,localHash:row.hash,pgCanonical,pgHash,rawCore},kind:q.replayed?'replayed':'created'}
}
// Counters only, no request or response contents in diagnostics.
let fetchFailures=0,bodyStreamFailures=0;
async function send(row){let response;try{response=await fetch('/fictive/task-create-v1',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(command(row)),redirect:'error',cache:'no-store'})}catch{fetchFailures++;fail('TRANSPORT_UNCERTAIN')}
 if(!response.ok)fail('HTTP_'+response.status);ok(response.headers.get('content-type')==='application/json','RESPONSE_TYPE');
 ok(response.body&&!response.bodyUsed&&!response.body.locked,'RESPONSE_BODY_STATE');
 let text;try{text=await response.text()}catch(e){if(e instanceof TypeError){bodyStreamFailures++;fail('TRANSPORT_UNCERTAIN')}throw e}
 ok(text.length<=8192,'RESPONSE_SIZE');return JSON.parse(text)}
globalThis.transport={command,send,verify,diagnostics:()=>({fetchFailures,bodyStreamFailures})};
})();
