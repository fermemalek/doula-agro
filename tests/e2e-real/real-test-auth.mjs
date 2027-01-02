import { openSync,closeSync,writeSync,fstatSync,constants } from 'node:fs';
import { isAbsolute,resolve,relative } from 'node:path';
import { tmpdir } from 'node:os';
export const URL='https://ewdofzdydqrweqxycyre.supabase.co';
export const FARM_A='91000000-0000-4000-8000-000000000001',FARM_B='91000000-0000-4000-8000-000000000002';
class SafeTestError extends Error{constructor(code,status){super(code);this.code=code;this.status=status;}}
function check(value,code,status){if(!value)throw new SafeTestError(code,status);}
export function safeError(error){return error instanceof SafeTestError?`${error.code}${Number.isInteger(error.status)?' HTTP '+error.status:''}`:'UNEXPECTED_TEST_ERROR';}
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
function privateInventory(entry){
 const path=process.env.VAULT_TEST_PRIVATE_INVENTORY||'';const full=resolve(path);const temp=relative(tmpdir(),full),repo=relative(process.cwd(),full);
 check(isAbsolute(path)&&temp.length>0&&!temp.startsWith('..')&&!isAbsolute(temp)&&(repo.startsWith('..')||isAbsolute(repo)),'HOLD_PRIVATE_INVENTORY_PATH');
 let fd;
 try{fd=openSync(full,constants.O_WRONLY|constants.O_CREAT|constants.O_APPEND|constants.O_NOFOLLOW,0o600);const st=fstatSync(fd);check(st.isFile()&&(st.mode&0o077)===0&&st.uid===process.getuid(),'HOLD_PRIVATE_INVENTORY_PERMISSIONS');if(entry)writeSync(fd,JSON.stringify({...entry,at:new Date().toISOString()})+'\n');}
 catch(e){if(e instanceof SafeTestError)throw e;throw new SafeTestError('HOLD_PRIVATE_INVENTORY_IO');}finally{if(fd!==undefined)closeSync(fd);}
}
let verifiedConfig;
export function config(){
 check(process.env.AG_VAULT_REAL_TEST_APPROVED_ONCE==='yes'&&process.env.VAULT_TEST_URL===URL&&/^sb_publishable_[a-zA-Z0-9_-]{12,}$/.test(process.env.VAULT_TEST_PUBLISHABLE_KEY||'')&&process.env.VAULT_TEST_PUBLISHABLE_KEY!=='sb_publishable_fictitious','HOLD_EXPLICIT_TEST_PROVIDER');
 const roster={A:process.env.VAULT_TEST_A_UID,B:process.env.VAULT_TEST_B_UID,C:process.env.VAULT_TEST_C_UID};check(Object.values(roster).every(uuid)&&new Set(Object.values(roster)).size===3,'HOLD_PRIVATE_UID_ROSTER');privateInventory();verifiedConfig={key:process.env.VAULT_TEST_PUBLISHABLE_KEY,roster};return verifiedConfig;
}
async function request(path,method='GET',token,body,profile){
 // Use in-memory verified provider for cleanup even if the private inventory subsequently becomes unavailable.
 const {key}=verifiedConfig??config();const target=new globalThis.URL(URL+path);
 check(target.origin===URL&&['/auth/v1/token','/auth/v1/user','/auth/v1/logout','/rest/v1/rpc/read_parcels_v1','/rest/v1/parcels','/rest/v1/memberships'].includes(target.pathname),'HOLD_TRANSPORT_PATH');
 check(method==='GET'||(method==='POST'&&((target.pathname==='/auth/v1/token'&&target.search==='?grant_type=password')||(target.pathname==='/auth/v1/logout'&&target.search==='?scope=local'))),'HOLD_TRANSPORT_METHOD');
 const headers={apikey:key, ...(token?{Authorization:`Bearer ${token}`}:{}) , ...(body?{'Content-Type':'application/json'}:{}) , ...(profile?{'Accept-Profile':profile}:{})};
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{return await fetch(target,{method,headers,body:body?JSON.stringify(body):undefined,signal:controller.signal,redirect:'error',cache:'no-store',credentials:'omit'});}catch{throw new SafeTestError('HOLD_TEST_HTTP_TRANSPORT');}finally{clearTimeout(timer);}
}
const sessionMeta=new WeakMap();
export async function login(letter){
 check(['A','B','C'].includes(letter),'HOLD_ACCOUNT_LABEL');const {roster}=config();const expected=roster[letter];
 const email=process.env[`VAULT_TEST_${letter}_EMAIL`],password=process.env[`VAULT_TEST_${letter}_PASSWORD`];
 check(email&&new RegExp(`^vault-${letter.toLowerCase()}-[a-z0-9-]+@example\\.invalid$`).test(email)&&password,'HOLD_DESIGNATED_NEW_FICTIVE_CREDENTIAL');
 let s,claims;const meta={label:letter,expectedUid:expected,actualUid:null,sessionId:null};
 try{
  const r=await request('/auth/v1/token?grant_type=password','POST',undefined,{email,password});check(r.ok,'HOLD_AUTH_TOKEN_RESPONSE',r.status);
  s=await r.json();if(uuid(s?.user?.id))meta.actualUid=s.user.id;
  if(typeof s?.access_token==='string'){try{claims=JSON.parse(Buffer.from(s.access_token.split('.')[1],'base64url').toString('utf8'));if(uuid(claims.session_id))meta.sessionId=claims.session_id;}catch{}}
  privateInventory({...meta,state:'issued_or_response_partial'});
  check(typeof s?.access_token==='string'&&typeof s.refresh_token==='string'&&s.user?.id===expected,'HOLD_AUTH_SESSION_ROSTER_MISMATCH');
  check(claims&&claims.iss===URL+'/auth/v1'&&claims.sub===expected&&claims.role==='authenticated'&&claims.aud==='authenticated'&&uuid(claims.session_id)&&Number.isSafeInteger(claims.exp)&&claims.exp*1000>Date.now(),'HOLD_JWT_CLAIMS');
  const user=await request('/auth/v1/user','GET',s.access_token);check(user.ok,'HOLD_ACTUAL_AUTH_USER_RESPONSE',user.status);check((await user.json()).id===expected,'HOLD_ACTUAL_AUTH_ROSTER_MISMATCH');
  const session={...s,expires_at:claims.exp};sessionMeta.set(session,meta);return session;
 }catch(e){
  if(s?.access_token){try{const logout=await request('/auth/v1/logout?scope=local','POST',s.access_token);privateInventory({...meta,state:logout.ok?'partial_session_logout_confirmed':'partial_session_logout_failed'});if(!logout.ok)throw new SafeTestError('HOLD_PARTIAL_SESSION_CLEANUP',logout.status);}catch{try{privateInventory({...meta,state:'partial_session_logout_unconfirmed'});}catch{}throw new SafeTestError('HOLD_PARTIAL_SESSION_CLEANUP');}}
  else {try{privateInventory({...meta,state:'auth_result_unconfirmed_no_token'});}catch{} }
  throw e instanceof SafeTestError?e:new SafeTestError('HOLD_AUTH_VERIFY');
 }
}
export async function logoutLocal(s){if(!s?.access_token)return;const meta=sessionMeta.get(s);try{const r=await request('/auth/v1/logout?scope=local','POST',s.access_token);privateInventory({...meta,state:r.ok?'logout_confirmed':'logout_failed'});check(r.ok,'HOLD_FIXTURE_SESSION_CLEANUP',r.status);}catch(e){try{privateInventory({...meta,state:'logout_unconfirmed'});}catch{}throw e instanceof SafeTestError?e:new SafeTestError('HOLD_FIXTURE_SESSION_CLEANUP');}}
export async function snapshot(s,farm,role){check([FARM_A,FARM_B].includes(farm)&&['admin','ingenieur','executant'].includes(role),'HOLD_REQUESTED_SCOPE');const q=new URLSearchParams({p_farm:farm,p_role:role});return request('/rest/v1/rpc/read_parcels_v1?'+q,'GET',s?.access_token,undefined,'vault_test');}
export async function assertDeny(s,farm,role){const r=await snapshot(s,farm,role);check([401,403].includes(r.status),'HOLD_DENIAL_EXPECTED',r.status);}
export async function assertAllow(s,farm,role,names){const r=await snapshot(s,farm,role);check(r.status===200,'HOLD_PROJECTION_HTTP',r.status);const d=await r.json();check(d&&Object.keys(d).sort().join('|')===['contract','project','uid','farm_id','role','captured_at','valid_until','parcels'].sort().join('|'),'HOLD_PROJECTION_SHAPE');check(d.contract===1&&d.project==='ewdofzdydqrweqxycyre'&&d.uid===s.user.id&&d.farm_id===farm&&d.role===role,'HOLD_PROJECTION_AUDIENCE');check(Array.isArray(d.parcels)&&JSON.stringify(d.parcels.map(p=>p.name).sort())===JSON.stringify([...names].sort()),'HOLD_PROJECTED_PARCELS');for(const row of d.parcels)check(Object.keys(row).sort().join('|')===['id','name','type','status','rows_count','trees_per_row'].sort().join('|'),'HOLD_PROJECTED_FIELDS');check(Date.parse(d.valid_until)>Date.parse(d.captured_at)&&Date.parse(d.valid_until)-Date.parse(d.captured_at)<=86400000,'HOLD_PROJECTED_VALIDITY');return d;}
export async function assertTablesDenied(s){for(const name of ['parcels','memberships']){const r=await request('/rest/v1/'+name+'?select='+(name==='memberships'?'user_id':'id')+'&limit=1','GET',s?.access_token,undefined,'vault_test');check([401,403,404].includes(r.status),'HOLD_DIRECT_TABLE_ACL',r.status);}}
