/** Explicit same gate for UI, SDK transport and legacy replay. No implied MODE=test. */
export function isVaultTestEnabled(){return import.meta.env.VITE_ENABLE_LOCAL_VAULT_POC==='true';}
export const REAL_TEST_PROJECT='ewdofzdydqrweqxycyre';
export const REAL_TEST_URL='https://ewdofzdydqrweqxycyre.supabase.co';
export function isVaultRealTestEnabled(){return isVaultTestEnabled()&&import.meta.env.VITE_VAULT_REAL_TEST_CONTRACT==='true';}
export function requireVaultProvider(url:string,key:string){
 if(!isVaultRealTestEnabled()){requireVaultFixture(url,key);return 'mock';}
 if(url!==REAL_TEST_URL||!/^sb_publishable_[a-zA-Z0-9_-]{12,}$/.test(key)||key==='sb_publishable_fictitious')throw Error('Vault real TEST provider refused; exact isolated URL and publishable key required.');
 return 'real-test';
}
export function requireVaultFixture(url:string,key:string){if(url!=='https://ag-webfix.invalid'||key!=='sb_publishable_fictitious')throw Error('Vault TEST requires the explicit synthetic fixture; production is forbidden.');}
/** Even if legacy code is accidentally invoked inside TEST, only read endpoints can leave the process. */
export function vaultReadOnlyFetch(url:string,key:string,underlying:typeof fetch=fetch):typeof fetch {
 const provider=requireVaultProvider(url,key);
 return async (input,init)=>{
  const request=new Request(input,init), target=new URL(request.url);
  const allowed=provider==='real-test'?['/auth/v1/user','/rest/v1/rpc/read_parcels_v1']:['/auth/v1/user','/rest/v1/user_roles','/rest/v1/parcels'];
  if(request.method!=='GET'||target.origin!==url||!allowed.includes(target.pathname))return new Response('{"error":"VAULT_TEST_READ_ONLY"}',{status:403,headers:{'content-type':'application/json'}});
  const q=target.searchParams;
  if([...new Set(q.keys())].some(k=>q.getAll(k).length!==1))return new Response(null,{status:403});
  if(target.pathname==='/auth/v1/user'&&target.search) return new Response(null,{status:403});
  if(target.pathname==='/rest/v1/rpc/read_parcels_v1'&&(request.headers.get('accept-profile')!=='vault_test'||!/^Bearer [a-zA-Z0-9._-]+$/.test(request.headers.get('authorization')||'')||!['91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002'].includes(q.get('p_farm')||'')||!['admin','ingenieur','executant'].includes(q.get('p_role')||'')||[...q.keys()].some(k=>!['p_farm','p_role'].includes(k))||[...q.keys()].length!==2))return new Response(null,{status:403});
  if(target.pathname==='/rest/v1/user_roles'&&(q.get('select')!=='role'||!/^eq\.[a-zA-Z0-9-]+$/.test(q.get('user_id')||'')||[...q.keys()].some(k=>!['select','user_id'].includes(k))))return new Response(null,{status:403});
  if(target.pathname==='/rest/v1/parcels'&&(q.get('select')!=='id,farm_id,name,type,status,rows_count,trees_per_row'||q.get('farm_id')!=='eq.00000000-0000-0000-0000-000000000001'||q.get('order')!=='position.asc'||[...q.keys()].some(k=>!['select','farm_id','order'].includes(k))))return new Response(null,{status:403});
  return underlying(new Request(request,{redirect:'error',credentials:'omit',cache:'no-store'}));
 };
}
/** Fixture reachability only, no account lookup result used, no bearer or credentials.
 * Any HTTP response, including denial, proves endpoint reachable. Network errors
 * and aborted probes do not. The exact synthetic endpoint is the only target. */
export async function probeVaultFixtureReachability(signal:AbortSignal,underlying:typeof fetch=fetch){
 try{
  const url=import.meta.env.VITE_SUPABASE_URL||'',key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||'';
  if(!isVaultTestEnabled())return false;
  requireVaultProvider(url,key);
  const guarded=vaultReadOnlyFetch(url,key,underlying);
  const response=await guarded(url+'/auth/v1/user',{method:'GET',headers:{apikey:key},signal,redirect:'error',credentials:'omit',cache:'no-store'});
  return response.status>=100&&response.status<=599;
 }catch{return false;}
}
