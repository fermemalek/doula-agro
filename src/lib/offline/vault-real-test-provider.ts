import { isVaultRealTestEnabled, requireVaultProvider, vaultReadOnlyFetch, REAL_TEST_URL, REAL_TEST_PROJECT } from './vault-mode';
import type { LocalIdentity, CopyRow } from './consultation-copy';
const exact=(x:unknown,keys:string[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const count=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=100000;
export const REAL_TEST_FARM_A='91000000-0000-4000-8000-000000000001';
export const REAL_TEST_FARM_B='91000000-0000-4000-8000-000000000002';
/** Actual TEST RPC projection, fixed provider; no token persisted or returned. */
export async function readRealTestVaultSnapshot(identity:LocalIdentity){
 if(!isVaultRealTestEnabled())return null;
 const url=import.meta.env.VITE_SUPABASE_URL||'',key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||'';
 requireVaultProvider(url,key);if(url!==REAL_TEST_URL||!uuid(identity.uid)||!identity.token)return null;
 const params=new URLSearchParams({p_farm:REAL_TEST_FARM_A,p_role:identity.role});const fetcher=vaultReadOnlyFetch(url,key);
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await fetcher(`${url}/rest/v1/rpc/read_parcels_v1?${params}`,{method:'GET',headers:{apikey:key,Authorization:`Bearer ${identity.token}`,'Accept-Profile':'vault_test'},signal:controller.signal,cache:'no-store',redirect:'error',credentials:'omit'});
  if(!response.ok)return null;
  const result=await response.json();
  if(!exact(result,['contract','project','uid','farm_id','role','captured_at','valid_until','parcels'])||result.contract!==1||result.project!==REAL_TEST_PROJECT||result.uid!==identity.uid||result.farm_id!==REAL_TEST_FARM_A||result.role!==identity.role||!Array.isArray(result.parcels)||result.parcels.length>500)return null;
  const serverCapturedAt=Date.parse(result.captured_at),serverValidUntil=Date.parse(result.valid_until),local=Date.now();
  if(!Number.isFinite(serverCapturedAt)||!Number.isFinite(serverValidUntil)||Math.abs(serverCapturedAt-local)>120000||serverValidUntil<=local||serverValidUntil<=serverCapturedAt||serverValidUntil-serverCapturedAt>86400000)return null;
  const seen=new Set<string>();const rows:CopyRow[]=[];
  for(const row of result.parcels){if(!exact(row,['id','name','type','status','rows_count','trees_per_row'])||!uuid(row.id)||seen.has(row.id)||typeof row.name!=='string'||!row.name.startsWith('FICTIVE ')||!['olivier','pommier','nectarinier','reserve'].includes(row.type)||!['sain','reserve','observation'].includes(row.status)||!count(row.rows_count)||!count(row.trees_per_row))return null;seen.add(row.id);rows.push({...row,farm_id:REAL_TEST_FARM_A});}
  return {uid:result.uid,roles:[result.role],parcels:rows,serverCapturedAt,serverValidUntil};
 }catch{return null;}finally{clearTimeout(timer);}
}
