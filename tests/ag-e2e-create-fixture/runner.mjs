// REVIEW-ONLY. Solely synthetic PostgreSQL/IndexedDB over localhost. No third-party DB client.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,rm,stat} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createServer,createConnection} from 'node:net';
import {createServer as httpServer} from 'node:http';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
const HERE=dirname(fileURLToPath(import.meta.url)), ROOT=resolve(process.env.AG_E2E_ROOT||''), PREFIX=resolve(process.env.AG_E2E_PREFIX||'');
assert.equal(process.env.AG_E2E_APPROVED_ONCE,'1');
assert.match(ROOT,/^\/[^\n]+\/ag-e2e-fixture\.[A-Za-z0-9]+$/);assert.equal(PREFIX,join(ROOT,'pg-prefix'));
const sha=s=>createHash('sha256').update(s).digest('hex');
const load=async n=>readFile(join(HERE,n));
for(const [n,hash] of [['ddl.sql','65fb342c618e0cb53bd63b65dca917b99c2d78e23705d7356e9144b6b73fabbb'],['seed.sql','8dc2e4f83518b8b3a730aa3dc434540ce4b65ee625ec43728635270041bb8a50']])assert.equal(sha(await load(n)),hash);
const id=n=>'a7770000-0000-4000-8000-0000000000'+String(n).padStart(2,'0'),F=id(1),G=id(2),A=id(11),C=id(12),B=id(13),VERSION='AG_E2E_ADAPTER_V1';
const profiles=Object.freeze({A:Object.freeze({owner:'FICTIVE-A',farm:'FICTIVE-F',actor:A,pgFarm:F,sid:id(21)}),C:Object.freeze({owner:'FICTIVE-C',farm:'FICTIVE-F',actor:C,pgFarm:F,sid:id(22)}),B:Object.freeze({owner:'FICTIVE-B',farm:'FICTIVE-G',actor:B,pgFarm:G,sid:id(23)})});
const local=(p,generation=1,epoch=1)=>({owner:p.owner,farm:p.farm,generation,epoch});
const body={title:'FICTIVE TASK ONE',description:null};
const pgDir=join(ROOT,'fixture-cluster'),passFile=join(ROOT,'pg-passfile'),pwFile=join(ROOT,'init-pw'),user='fixture_installer',dbName='ag_tenant_fictive_review',password=randomBytes(24).toString('hex');
const paths={postgres:join(PREFIX,'bin/postgres'),initdb:join(PREFIX,'bin/initdb'),pg_ctl:join(PREFIX,'bin/pg_ctl'),psql:join(PREFIX,'bin/psql')};
const env=Object.freeze({PATH:'/usr/bin:/bin',HOME:ROOT,TMPDIR:ROOT,LANG:'C',LC_ALL:'C',TZ:'UTC',PGPASSFILE:passFile});
const run=(bin,args,{input='',timeout=15000}={})=>new Promise((resolve,reject)=>{
 assert.ok(Object.values(paths).includes(bin),'absolute bin allowlist');
 const child=spawn(bin,args,{env,cwd:ROOT,shell:false,stdio:['pipe','pipe','pipe']});
 let stdout='',stderr='',overflow=false;const cap=256*1024;
 const timer=setTimeout(()=>child.kill('SIGKILL'),timeout);
 const collect=(s,chunk)=>{if(s.length+chunk.length>cap){overflow=true;child.kill('SIGKILL')}return s+chunk};
 child.stdout.on('data',x=>{if(!overflow)stdout=collect(stdout,x.toString())});child.stderr.on('data',x=>{if(!overflow)stderr=collect(stderr,x.toString())});
 child.on('error',()=>{clearTimeout(timer);reject(Error('CHILD_START'))});child.stdin.on('error',()=>{});
 child.on('close',(code,signal)=>{clearTimeout(timer);resolve({code,signal,stdout,stderr,overflow})});child.stdin.end(input);
});
const good=r=>{assert.equal(r.code,0,'child exit');assert.equal(r.signal,null);assert.equal(r.overflow,false);return r.stdout.trim()};
const reservePort=()=>new Promise((resolve,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))})});
const pgPort=await reservePort();await writeFile(join(ROOT,'fixture-pg-port'),String(pgPort)+'\n',{mode:0o600,flag:'wx'});const psql=(sql,params={},database=dbName)=>run(paths.psql,['-X','-w','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-h','127.0.0.1','-p',String(pgPort),'-U',user,'-d',database,...Object.entries(params).flatMap(([k,v])=>['-v',k+'='+String(v)]),'-f','-'],{input:sql});
const COMMIT_MARK='FICTIVE_COMMIT_OBSERVED';
const setupSQL=async()=>{const v=good(await psql("SELECT current_setting('server_version_num')||'|'||host(inet_server_addr());",{},'postgres'));assert.equal(v,'170012|127.0.0.1');console.log('PG_VERSION',v);
 good(await psql('CREATE DATABASE ag_tenant_fictive_review;',{},'postgres'));
 const ddl=(await load('ddl.sql')).toString(),seed=(await load('seed.sql')).toString();
 const denied=await psql(ddl);assert.notEqual(denied.code,0);assert.match(denied.stderr,/P0001: fixture installation refused/);
 good(await psql("SET fm.tenant_fixture_install='reviewed-disposable-only';\n"+ddl+'\n'+seed));
 const check=good(await psql("SELECT count(*) FROM pg_roles WHERE rolname LIKE 'ag_tf_%' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit;"));assert.equal(check,'7');
 assert.equal(good(await psql("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ag_tenant_fixture' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity AND pg_get_userbyid(c.relowner)='ag_tf_data_owner';")),'8');
 assert.equal(good(await psql("SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles u ON u.oid=m.member WHERE r.rolname LIKE 'ag_tf_%' OR u.rolname LIKE 'ag_tf_%';")),'0');
};
const guard=(role)=>`DO $$BEGIN IF current_user <> '${role}' OR current_database()<>'ag_tenant_fictive_review' OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1' OR current_setting('server_version_num')<>'170012' THEN RAISE EXCEPTION 'fixture context invalid'; END IF; END$$;\n`;
// All scripts are fixed constants. Values passed as psql variables only into quoted SQL literals.
const rpcScript=gate=>"BEGIN;\nSET LOCAL ROLE ag_tf_api;\n"+guard('ag_tf_api')+(gate?"SET LOCAL fm.tenant_fixture_enable='1';\n":"")+"SET LOCAL fm.tf.mock_sub=:'sub';\nSET LOCAL fm.tf.mock_sid=:'sid';\nSELECT ag_tenant_fixture_api.create_task(:'farm'::uuid,:'generation'::bigint,:'epoch'::bigint,:'key'::uuid,:'provisional'::uuid,:'body'::jsonb);\nCOMMIT;\n\\echo "+COMMIT_MARK+"\n";
const brokerScript="BEGIN;\nSET LOCAL ROLE ag_tf_broker_api;\n"+guard('ag_tf_broker_api')+"SET LOCAL fm.tenant_fixture_enable='1';\nSET LOCAL fm.tenant_broker_enable='1';\nSELECT ag_tenant_fixture_api.change_member(:'farm'::uuid,:'target'::uuid,'admin',:'active'::boolean,'FICTIVE-E2E');\nCOMMIT;\n\\echo "+COMMIT_MARK+"\n";
function parseRPC(r){if(r.code!==0||r.signal||r.overflow){assert.ok(!r.stdout.includes(COMMIT_MARK),'unexpected commit marker');const match=/ERROR:\s+([0-9A-Z]{5}):\s+([^\n]+)/.exec(r.stderr);if(!match)throw Error('PSQL_UNCLASSIFIED');const e=Error(match[2].trim());e.sqlstate=match[1];throw e}
 const lines=r.stdout.trim().split('\n');assert.equal(lines.length,2);assert.equal(lines[1],COMMIT_MARK);const value=JSON.parse(lines[0]);console.log('PSQL_COMMIT');return value}
const rpc=async(p,c,gate=true)=>parseRPC(await psql(rpcScript(gate),{sub:p.actor,sid:p.sid,farm:p.pgFarm,generation:c.generation,epoch:c.epoch,key:c.key,provisional:c.provisional,body:JSON.stringify(c.body)}));
const broker=async(p,active)=>parseRPC(await psql(brokerScript,{farm:p.pgFarm,target:p.actor,active}));
const tables=['farm_registry','membership','membership_audit','mock_session','task','receipt','other_ledger','legacy_shadow'];
async function pgState(){const sql="SELECT jsonb_build_object("+tables.map(t=>"'"+t+"',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text),'[]') FROM ag_tenant_fixture."+t+" r)").join(',')+");";
 return JSON.parse(good(await psql(sql)))}
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const keys=(v,s)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===s.split(',').sort().join(',');
const bodyOK=b=>keys(b,'title,description')&&typeof b.title==='string'&&/^FICTIVE [A-Za-z0-9 _-]+$/.test(b.title)&&b.title.length<=80&&(b.description===null||(typeof b.description==='string'&&/^FICTIVE [A-Za-z0-9 _-]+$/.test(b.description)&&b.description.length<=120));
const pos=n=>Number.isSafeInteger(n)&&n>0;
function localCanon(p,c){return JSON.stringify({namespace:'FICTIVE_IDB_NEW_CREATE_V1',operation:'task.create.v1',owner:p.owner,farm:p.farm,generation:c.generation,authority_epoch:c.epoch,key:c.key,provisional:c.provisional,base:'ABSENT',baseVersion:0,title:c.body.title,description:c.body.description})}
function pgCanon(p,c){const o={namespace:'FICTIVE_LOCAL_17',canonical_version:'pg17_fixed_jsonb_v1',operation:'task.create.v1',actor:p.actor,farm:p.pgFarm,generation:c.generation,authority_epoch:c.epoch,key:c.key,provisional_id:c.provisional,base:'ABSENT',title:c.body.title,description:c.body.description,assigned_to:p.actor,kind:'generale',priority:'normale',status:'a_faire',due_date:null,parcel_id:null,linked_alert_id:null,recurrence:null};return '{'+Object.keys(o).sort((a,b)=>Buffer.byteLength(a)-Buffer.byteLength(b)||Buffer.compare(Buffer.from(a),Buffer.from(b))).map(k=>JSON.stringify(k)+': '+JSON.stringify(o[k])).join(', ')+'}'}
function validCommand(p,c,raw){return keys(c,'adapter,owner,farm,generation,epoch,key,provisional,base,baseVersion,body,localHash')&&c.adapter===VERSION&&c.owner===p.owner&&c.farm===p.farm&&pos(c.generation)&&pos(c.epoch)&&uuid(c.key)&&uuid(c.provisional)&&c.key!==c.provisional&&c.base==='ABSENT'&&c.baseVersion===0&&bodyOK(c.body)&&c.localHash===sha(localCanon(p,c))&&raw===JSON.stringify(c)} // exact JSON lexical encoding rejects duplicate/unknown keys; strict fixture browser JSON.stringify.
function verifyPG(p,c,r){assert.ok(keys(r,'command_key,provisional_id,result_id,body_sha256,receipt_schema_version,creation_state_version,projection,replayed,fictive'));assert.equal(r.command_key,c.key);assert.equal(r.provisional_id,c.provisional);assert.ok(uuid(r.result_id)&&r.result_id!==c.key&&r.result_id!==c.provisional);assert.equal(r.body_sha256,sha(pgCanon(p,c)));assert.equal(r.receipt_schema_version,1);assert.equal(r.creation_state_version,1);assert.equal(r.fictive,true);assert.equal(typeof r.replayed,'boolean');assert.deepEqual(r.projection,{id:r.result_id,farm_id:p.pgFarm,title:c.body.title,description:c.body.description,status:'a_faire',task_state_version:1})}
const tokens=new Map(),hooks=new Map(),lossFence=new Set(),events=[];let internalError=null,origin;
const allowed=new Map([['/index.html',['index.html','text/html; charset=utf-8']],['/transport.js',['transport.js','text/javascript; charset=utf-8']],['/idb.js',['idb.js','text/javascript; charset=utf-8']],['/browser-harness.js',['browser-harness.js','text/javascript; charset=utf-8']]]);
const jsonify=(res,status,x)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(x))};
const route='/fictive/task-create-v1';
async function handle(req,res){
 if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==new URL(origin).host)return jsonify(res,403,{error:'DENIED'});
 if(req.method==='GET'&&allowed.has(req.url)){const [n,type]=allowed.get(req.url);res.writeHead(200,{'content-type':type,'cache-control':'no-store','content-security-policy':"default-src 'none'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"});return res.end(await load(n))}
 if(req.url!==route||req.method!=='POST')return jsonify(res,404,{error:'DENIED'});
 if(req.headers.origin!==origin||req.headers['content-type']!=='application/json'||req.headers['transfer-encoding']||!/^\d+$/.test(req.headers['content-length']||'')||Number(req.headers['content-length'])>8192)return jsonify(res,403,{error:'DENIED'});
 const cm=/^fixture=([0-9a-f]{64})$/.exec(req.headers.cookie||''),p=cm&&tokens.get(cm[1]);if(!p)return jsonify(res,403,{error:'DENIED'});
 let raw='',size=0;for await(const chunk of req){size+=chunk.length;if(size>8192){req.destroy();return}raw+=chunk.toString('utf8')}
 let c;try{c=JSON.parse(raw)}catch{return jsonify(res,400,{error:'DENIED'})}
 if(!validCommand(p,c,raw))return jsonify(res,403,{error:'DENIED'});
 // A loss experiment keeps the command fenced until the harness explicitly disarms after reload.
 // Count every valid request; never let an automatic repeat get a successful response or second RPC.
 events.push({kind:'request',key:c.key});
 if(lossFence.has(c.key)){events.push({kind:'fenced_repeat',key:c.key});return jsonify(res,409,{error:'DENIED'})}
 if(hooks.get(c.key)?.kind==='drop_partial')lossFence.add(c.key);
 let r;try{r=await rpc(p,c);verifyPG(p,c,r)}catch(e){if(e.sqlstate==='42501'&&e.message==='fixture request denied'){events.push({kind:'denied',key:c.key,scope:p.owner});return jsonify(res,403,{error:'DENIED'})}throw e}
 events.push({kind:'commit',key:c.key,scope:p.owner,command:c,replayed:r.replayed,receipt:r,pgHash:r.body_sha256});const hook=hooks.get(c.key);if(hook){hooks.delete(c.key);
 if(hook.kind==='drop_partial'){
  const full=Buffer.from(JSON.stringify({adapter:VERSION,receipt:r}),'utf8'),part=full.subarray(0,12);
  assert.ok(part.length>0&&part.length<full.length);
  res.writeHead(200,{'content-type':'application/json','content-length':String(full.length),'cache-control':'no-store','connection':'close','x-fictive-loss':'partial-v1'});
  res.flushHeaders();await new Promise((resolve,reject)=>res.write(part,e=>e?reject(e):resolve()));
  events.push({kind:'partial_written',key:c.key,partialBytes:part.length,declaredBytes:full.length});
  await hook.release; // harness only: wait for actual browser response-header event
  res.destroy();events.push({kind:'dropped',key:c.key});return
 }
 if(hook.kind==='hold'){await hook.release;events.push({kind:'released',key:c.key})}
 if(hook.kind==='corrupt'){r=structuredClone(r);hook.mutate(r)}
 }
 return jsonify(res,200,{adapter:VERSION,receipt:r})
}
const server=httpServer((req,res)=>handle(req,res).catch(()=>{internalError='HTTP_INTERNAL';if(!res.headersSent)jsonify(res,500,{error:'DENIED'});else res.destroy()}));server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=32;
const connections=new Set();server.on('connection',s=>{connections.add(s);s.on('close',()=>connections.delete(s))});
let browser,context,page,started=false,offline=false,n=0,rootError=false;
const unexpected=[],pageErrors=[];const check=async(label,fn)=>{console.log('BEGIN',label);await fn();console.log('PASS',++n,label)};
const evalH=(fn,...args)=>page.evaluate(({fn,args})=>globalThis.H[fn](...args),{fn,args});
const all=()=>evalH('all');
const localErrorMatches=(message,code)=>typeof message==='string'&&typeof code==='string'&&/^[A-Z][A-Z0-9_]*$/.test(code)&&message.split('\n',1)[0]===('page.evaluate: Error: '+code);
const failLocal=async(fn,msg)=>{try{await fn()}catch(e){assert.ok(localErrorMatches(e?.message,msg),'unexpected Playwright refusal first line');return}assert.fail('expected refusal')};
// Pure parser assertions run before the first RPC/browser action in this reviewed harness.
assert.equal(localErrorMatches('page.evaluate: Error: RAW_MISMATCH\n    at verify (fixture.js:1:1)','RAW_MISMATCH'),true);
assert.equal(localErrorMatches('page.evaluate: Error: RAW_MISMATCH','RAW_MISMATCH'),true);
for(const wrong of ['page.evaluate: Error: RAW_MISMATCH_EXTRA','page.evaluate: Error: RAW_MISMATCH detail','page.evaluate: Error: DIFFERENT\nRAW_MISMATCH','Error: RAW_MISMATCH','page.evaluate: TimeoutError: RAW_MISMATCH','RAW_MISMATCH','page.evaluate: Error: RAW_MISMATCH\r\n    at x'])assert.equal(localErrorMatches(wrong,'RAW_MISMATCH'),false);
const waitCommit=async key=>{for(let i=0;i<100;i++){if(events.some(e=>e.kind==='commit'&&e.key===key))return;await new Promise(r=>setTimeout(r,50))}throw Error('COMMIT_NOT_OBSERVED')};
const cookie=async p=>{tokens.clear();const token=randomBytes(32).toString('hex');tokens.set(token,p);await context.clearCookies();await context.addCookies([{name:'fixture',value:token,url:origin,httpOnly:true,sameSite:'Strict'}])};
const postRaw=async c=>page.evaluate(async c=>{const r=await fetch('/fictive/task-create-v1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(c),credentials:'same-origin'});return {status:r.status,body:await r.json()}},c);
const openPage=async(name,initial=false)=>{if(!initial){await evalH('close');await page.reload({waitUntil:'load'})}await evalH('open',name,2)};
const pgPairs=async (base,keysExpected)=>{const s=await pgState();assert.equal(s.task.length,keysExpected.length);assert.equal(s.receipt.length,keysExpected.length);assert.deepEqual(s.task.map(t=>t.command_key).sort(),[...keysExpected].sort());assert.deepEqual(s.receipt.map(t=>t.command_key).sort(),[...keysExpected].sort());for(const k of keysExpected){const t=s.task.find(t=>t.command_key===k),r=s.receipt.find(r=>r.command_key===k);assert.equal(t.id,r.result_id);assert.equal(t.provisional_id,r.provisional_id);assert.equal(t.farm_id,r.farm_id);assert.equal(t.actor,r.actor);assert.equal(t.generation,r.generation);assert.equal(t.authority_epoch,r.authority_epoch);const event=events.find(e=>e.kind==='commit'&&e.key===k);assert.ok(event);const p=Object.values(profiles).find(x=>x.owner===event.scope);assert.ok(p);assert.deepEqual(r.canonical_body,JSON.parse(pgCanon(p,event.command)));assert.equal(r.body_sha256,sha(pgCanon(p,event.command)));assert.equal(r.result_id,event.receipt.result_id);assert.deepEqual(r.projection,event.receipt.projection);assert.equal(t.title,event.command.body.title);assert.equal(t.description,event.command.body.description);assert.equal(t.task_state_version,1);assert.equal(r.creation_state_version,1);assert.equal(r.receipt_schema_version,1)}for(const t of ['legacy_shadow','other_ledger','mock_session'])assert.deepEqual(s[t],base[t]);return s};
const ackProof=(s,r)=>{const q=r.receipt,k=q.command_key,proof=s.transportProof.find(x=>x.key===k);assert.ok(proof);assert.equal(proof.pgHash,q.body_sha256);assert.equal(sha(proof.pgCanonical),proof.pgHash);assert.equal(sha(proof.localCanonical),proof.localHash);const {replayed,...raw}=q;assert.deepEqual(proof.rawCore,raw);assert.ok(s.transportObservation.some(o=>o.key===k&&o.kind===(replayed?'replayed':'created')));assert.equal(s.idmap.find(x=>x.key===k).result,q.result_id);assert.equal(s.journal.find(x=>x.key===k).status,'acked')};
async function refusedPort(port){await new Promise((resolve,reject)=>{const s=createConnection({host:'127.0.0.1',port});s.setTimeout(2000);s.once('connect',()=>{s.destroy();reject(Error('PORT_STILL_OPEN'))});s.once('error',e=>{if(e.code==='ECONNREFUSED')resolve();else reject(e)});s.once('timeout',()=>{s.destroy();reject(Error('PORT_UNKNOWN'))})})}
try{
 for(const bin of Object.values(paths)){assert.ok((await stat(bin)).isFile());assert.match(good(await run(bin,['--version'])),/17\.12\b/)}
 await mkdir(pgDir,{mode:0o700});await writeFile(pwFile,password+'\n',{mode:0o600,flag:'wx'});await writeFile(passFile,`127.0.0.1:${pgPort}:*:${user}:${password}\n`,{mode:0o600,flag:'wx'});
 good(await run(paths.initdb,['-D',pgDir,'-U',user,'--pwfile='+pwFile,'--auth-local=scram-sha-256','--auth-host=scram-sha-256','--locale=C','--encoding=UTF8','--no-instructions'],{timeout:60000}));await rm(pwFile);
 // pg_ctl typed fixed launcher options, no client controlled paths/commands.
 good(await run(paths.pg_ctl,['-D',pgDir,'-l',join(ROOT,'pg.log'),'-o',`-h 127.0.0.1 -p ${pgPort} -c unix_socket_directories=''`,'-w','start'],{timeout:30000}));started=true;const pidLines=(await readFile(join(pgDir,'postmaster.pid'),'utf8')).split('\n');assert.match(pidLines[0],/^\d+$/);assert.equal(pidLines[1],pgDir);assert.equal(Number(pidLines[3]),pgPort);await writeFile(join(ROOT,'fixture-pg-pid'),pidLines[0]+'\n',{mode:0o600,flag:'wx'});await setupSQL();const base=await pgState();
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});origin='http://127.0.0.1:'+server.address().port;await writeFile(join(ROOT,'fixture-http-port'),String(server.address().port)+'\n',{mode:0o600,flag:'wx'});
 browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run']});console.log('CHROMIUM_VERSION',browser.version());
 context=await browser.newContext({serviceWorkers:'block'});await context.route('**/*',r=>{const u=r.request().url();if(u===origin+route&&r.request().method()==='POST'){return offline?r.abort():r.continue()}if([...allowed.keys()].some(p=>u===origin+p)&&r.request().method()==='GET')return r.continue();if(u===origin+'/favicon.ico')return r.fulfill({status:204,body:''});unexpected.push(u);return r.abort()});
 page=await context.newPage();page.on('pageerror',e=>pageErrors.push(String(e)));await page.goto(origin+'/index.html',{waitUntil:'load'});const name='FICTIVE_CREATE_ONLY_'+randomUUID(),legacy=randomUUID();let l,staged=[],envelopes=[];
 async function stage(lease=l){const k=randomUUID(),p=randomUUID();await evalH('stage',lease,k,p,body);staged.push(k);return k}
 const sameDB=async s=>assert.deepEqual(await all(),s);
 const samePG=async s=>assert.deepEqual(await pgState(),s);
 await check('E0 gate/role/HTTP scope',async()=>{await evalH('open',name,1);await evalH('seedLegacy',legacy);await evalH('open',name,2);for(const p of Object.values(profiles))await evalH('seed',local(p));l=await evalH('select',local(profiles.A));await cookie(profiles.A);
 const fake={generation:1,epoch:1,key:randomUUID(),provisional:randomUUID(),body};await assert.rejects(()=>rpc(profiles.A,fake,false),e=>e.sqlstate==='42501'&&e.message==='fixture request denied');assert.deepEqual(await pgState(),base);
 const unknown=await fetch(origin+'/not-allowed',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'});assert.equal(unknown.status,404);
 const anonymous=await fetch(origin+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'});assert.equal(anonymous.status,403);
 assert.equal((await postRaw({...fake,subject:A})).status,403);assert.deepEqual(await pgState(),base)
 });
 let k1,k2,k3,k4,k5,k6;
 await check('E1 offline stage reopen then committed raw receipt',async()=>{offline=true;k1=await stage();const before=await all();await failLocal(()=>evalH('send',l,k1),'TRANSPORT_UNCERTAIN');await sameDB(before);await samePG(base);await openPage(name);await sameDB(before);offline=false;const cmd=await evalH('command',l,k1);for(const extra of [{subject:A},{role:'admin'},{sid:id(21)},{result_id:randomUUID()},{localHash:'0'.repeat(64)}])assert.equal((await postRaw({...cmd,...extra})).status,403);await samePG(base);const r=await evalH('send',l,k1);assert.equal(r.receipt.replayed,false);await evalH('ack',l,k1,r);envelopes.push(r);ackProof(await all(),r);await pgPairs(base,[k1])});
 await check('E2 incomplete body after COMMIT then durable explicit retry',async()=>{
  k2=await stage();const pending=await all(),beforeDiag=await evalH('diagnostics');let release;
  const headerBarrier=new Promise(r=>release=r);hooks.set(k2,{kind:'drop_partial',release:headerBarrier});
  const header=page.waitForResponse(r=>r.url()===origin+route&&r.request().method()==='POST'&&r.status()===200&&r.headers()['x-fictive-loss']==='partial-v1'&&r.request().postDataJSON()?.key===k2,{timeout:20000});
  const firstSend=evalH('send',l,k2);firstSend.catch(()=>{});
  let observedHeaders=false;
  try{
   const h=await header;assert.ok(Number(h.headers()['content-length'])>12);observedHeaders=true;
   assert.equal(events.filter(e=>e.key===k2&&e.kind==='commit').length,1);release();
   await failLocal(()=>firstSend,'TRANSPORT_UNCERTAIN');
  }finally{
   release(); // no blocked handler if a required observation fails; outcome remains HOLD
   const d=await evalH('diagnostics');
   console.log('E2_LOSS_COUNTS',JSON.stringify({headers:observedHeaders?1:0,requests:events.filter(e=>e.key===k2&&e.kind==='request').length,commits:events.filter(e=>e.key===k2&&e.kind==='commit').length,partial:events.filter(e=>e.key===k2&&e.kind==='partial_written').length,dropped:events.filter(e=>e.key===k2&&e.kind==='dropped').length,fencedRepeats:events.filter(e=>e.key===k2&&e.kind==='fenced_repeat').length,fetchFailureDelta:d.fetchFailures-beforeDiag.fetchFailures,bodyStreamFailureDelta:d.bodyStreamFailures-beforeDiag.bodyStreamFailures}))
  }
  const d=await evalH('diagnostics');assert.equal(d.fetchFailures,beforeDiag.fetchFailures);assert.equal(d.bodyStreamFailures,beforeDiag.bodyStreamFailures+1);
  assert.equal(events.filter(e=>e.key===k2&&e.kind==='request').length,1);assert.equal(events.filter(e=>e.key===k2&&e.kind==='commit').length,1);assert.equal(events.filter(e=>e.key===k2&&e.kind==='fenced_repeat').length,0);
  const partial=events.filter(e=>e.key===k2&&e.kind==='partial_written');assert.equal(partial.length,1);assert.ok(partial[0].partialBytes<partial[0].declaredBytes);assert.equal(events.filter(e=>e.key===k2&&e.kind==='dropped').length,1);assert.ok(lossFence.has(k2));
  const pgAfter=await pgPairs(base,[k1,k2]);await sameDB(pending);await openPage(name);await sameDB(pending);
  assert.equal(events.filter(e=>e.key===k2&&e.kind==='request').length,1);assert.equal(events.filter(e=>e.key===k2&&e.kind==='fenced_repeat').length,0);
  assert.equal(lossFence.delete(k2),true); // only now explicit replay may reach PG
  const r=await evalH('send',l,k2);assert.equal(r.receipt.replayed,true);assert.equal(events.filter(e=>e.key===k2&&e.kind==='request').length,2);assert.equal(events.filter(e=>e.key===k2&&e.kind==='commit').length,2);assert.equal(events.filter(e=>e.key===k2&&e.kind==='fenced_repeat').length,0);
  const first=events.find(x=>x.key===k2&&x.kind==='commit').receipt;assert.deepEqual({...first,replayed:true},r.receipt);await samePG(pgAfter);await evalH('ack',l,k2,r);envelopes.push(r);ackProof(await all(),r);const settled=await all();await evalH('ack',l,k2,r);await sameDB(settled)
 });
 await check('E3 raw mismatch, atomic evidence cuts, quarantine conflict',async()=>{k3=await stage();const pending=await all();let pgAfter;
 for(const mutate of [r=>r.body_sha256='0'.repeat(64),r=>r.result_id=r.provisional_id,r=>r.provisional_id=randomUUID(),r=>r.creation_state_version=2,r=>r.projection.title='FICTIVE WRONG']){hooks.set(k3,{kind:'corrupt',mutate});const r=await evalH('send',l,k3);await failLocal(()=>evalH('ack',l,k3,r),'RAW_MISMATCH');await sameDB(pending);if(!pgAfter)pgAfter=await pgPairs(base,[k1,k2,k3]);else await samePG(pgAfter)}
 const r=await evalH('send',l,k3);for(const [cut,msg] of [['evidence','CUT_EVIDENCE'],['mapping','CUT_MAPPING'],['snapshot','CUT_SNAPSHOT'],['journal','CUT_JOURNAL']]){await failLocal(()=>evalH('ack',l,k3,r,cut),msg);await openPage(name);await sameDB(pending);await samePG(pgAfter)}
 await evalH('ack',l,k3,r);envelopes.push(r);ackProof(await all(),r);
 k4=await stage();const raw=await evalH('send',l,k4),v=raw.receipt.projection;assert.equal(await evalH('quarantine',l,{id:v.id,owner:l.owner,farm:l.farm,taskStateVersion:v.task_state_version,deleted:false,projection:{id:v.id,title:v.title,description:v.description,status:v.status,taskStateVersion:v.task_state_version}}),'quarantined');const quarantine=await all();await failLocal(()=>evalH('ack',l,k4,raw),'ID_COLLISION');await sameDB(quarantine);await pgPairs(base,[k1,k2,k3,k4])
 });
 await check('E4 delayed response switch and actual broker epoch revoke/regrant',async()=>{k5=await stage();const oldCommand=await evalH('command',l,k5),oldLease=l;let release;const hold=new Promise(r=>release=r);hooks.set(k5,{kind:'hold',release:hold});
 const late=evalH('send',l,k5);late.catch(()=>{});try{await waitCommit(k5);const lb=await evalH('select',local(profiles.B));await cookie(profiles.B);release();const raw=await late;
 await failLocal(()=>evalH('ack',oldLease,k5,raw),'LEASE_STALE');await failLocal(()=>evalH('ack',lb,k5,raw),'SEND_SCOPE');assert.deepEqual(await evalH('visible',lb),{drafts:[],confirmed:[]});
 assert.equal((await postRaw(oldCommand)).status,403);const other={...oldCommand,owner:profiles.B.owner,farm:profiles.B.farm};other.localHash=sha(localCanon(profiles.B,other));assert.equal((await postRaw(other)).status,403)
 }finally{release()}
 const lc=await evalH('select',local(profiles.C));await cookie(profiles.C);const r1=await broker(profiles.A,false);assert.deepEqual(r1,{fictive:true,generation:2,authority_epoch:2});await evalH('change',local(profiles.A,2,2),false);await failLocal(()=>evalH('visible',lc),'LEASE_STALE');
 const lc2=await evalH('select',local(profiles.C,1,2));assert.deepEqual(await evalH('visible',lc2),{drafts:[],confirmed:[]});const r2=await broker(profiles.A,true);assert.deepEqual(r2,{fictive:true,generation:3,authority_epoch:3});await evalH('change',local(profiles.A,3,3),true);await failLocal(()=>evalH('visible',lc2),'LEASE_STALE');l=await evalH('select',local(profiles.A,3,3));await cookie(profiles.A);
 assert.deepEqual(await evalH('visible',l),{drafts:[],confirmed:[]});await failLocal(()=>evalH('send',l,k5),'SEND_SCOPE');assert.equal((await postRaw(oldCommand)).status,403);
 k6=await stage(l);const fresh=await evalH('send',l,k6);await evalH('ack',l,k6,fresh);envelopes.push(fresh);ackProof(await all(),fresh)
 });
 await check('E5 exact final pair and local evidence baselines',async()=>{const pgFinal=await pgPairs(base,[k1,k2,k3,k4,k5,k6]),now=await all();assert.equal(now.journal.length,6);assert.equal(now.draft.length,2);assert.equal(now.idmap.length,4);assert.equal(now.aliases.length,16);assert.equal(now.snapshot.length,4);assert.equal(now.transportProof.length,4);assert.equal(now.transportObservation.length,4);assert.equal(now.quarantine.length,1);assert.equal(now.snapshotHistory.length,0);assert.equal(now.journal.filter(x=>x.status==='acked').length,4);assert.deepEqual(now.legacy,[{id:legacy,payload:'FICTIVE historical unassigned',owner:null}]);
 for(const r of envelopes)ackProof(now,r);for(const k of [k4,k5]){assert.equal(now.journal.find(x=>x.key===k).status,'pending');assert.ok(!now.transportProof.some(x=>x.key===k))}
 assert.equal(pgFinal.membership_audit.length,2);for(const f of base.farm_registry)assert.deepEqual(pgFinal.farm_registry.find(x=>x.farm_id===f.farm_id),f.farm_id===F?{...f,authority_epoch:3}:f);assert.equal(pgFinal.farm_registry.length,base.farm_registry.length);assert.equal(pgFinal.membership.length,base.membership.length);for(const m of base.membership){const after=pgFinal.membership.find(x=>x.farm_id===m.farm_id&&x.user_id===m.user_id);assert.deepEqual(after,m.farm_id===F&&m.user_id===A?{...m,generation:3}:m)}
 const audit=pgFinal.membership_audit.sort((a,b)=>a.prior_epoch-b.prior_epoch);for(let i=0;i<2;i++){const x=audit[i];assert.equal(x.farm_id,F);assert.equal(x.target_user,A);assert.equal(x.prior_role,'admin');assert.equal(x.new_role,'admin');assert.equal(x.prior_active,i===0);assert.equal(x.new_active,i!==0);assert.equal(x.prior_generation,i+1);assert.equal(x.new_generation,i+2);assert.equal(x.prior_epoch,i+1);assert.equal(x.new_epoch,i+2);assert.equal(x.approval_ref,'FICTIVE-E2E');assert.equal(x.issuer_marker,'FICTIVE-LOCAL-BROKER')}
 await openPage(name);await sameDB(now);assert.equal((await evalH('visible',l)).confirmed.length,1);assert.deepEqual(unexpected,[]);assert.deepEqual(pageErrors,[]);assert.equal(internalError,null)
 });
 console.log('RESULT',n,'E2E GROUPS PASS synthetic only')
}catch(e){rootError=true;const safeMessage=String(e.message||'').replaceAll(password,'[redacted]').replace(/[0-9a-f]{64}/g,'[digest-or-token]').slice(0,800);console.error('HOLD',n,'groups completed',e.name,typeof e.sqlstate==='string'?e.sqlstate:'NO_SQLSTATE',safeMessage);process.exitCode=1}
finally{
 let cleanupFailed=false;const clean=async(fn,name)=>{try{await fn()}catch{cleanupFailed=true;console.log('CLEANUP_HOLD',name)}};
 await clean(async()=>{if(context)await context.close()},'browser context');await clean(async()=>{if(browser)await browser.close()},'browser');
 const httpPort=server.address()?.port;for(const s of connections)s.destroy();await clean(async()=>{if(server.listening)await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))},'HTTP');
 if(httpPort)await clean(()=>refusedPort(httpPort),'HTTP port');
 await clean(async()=>{if(started)good(await run(paths.pg_ctl,['-D',pgDir,'-w','stop','-m','fast'],{timeout:30000}))},'PG');
 await clean(()=>refusedPort(pgPort),'PG port');
 if(!cleanupFailed)await clean(async()=>{await rm(pgDir,{recursive:true,force:true});await rm(passFile,{force:true});await rm(pwFile,{force:true})},'cluster files');
 if(cleanupFailed){process.exitCode=1;console.log('HOLD cleanup requires exact disposable supervisor')}else console.log('CLEANUP local browser/HTTP/PG closed; exact temp DB removed');
}
