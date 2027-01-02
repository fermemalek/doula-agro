import { POLICY, sealVerifiedProjection, VaultSession, sealSelector, openSelector, selectorMatchesUid, selectorMatchesRole, type Audience, type VaultView, type SelectorHeader } from './device-vault.mjs';
export const LEGACY_CONSULTATION_KEY='doula-offline-consultation-v1';
export const OFFLINE_COPY_KEY='doula-offline-encrypted-v2';
export const REVOCATION_KEY='doula-offline-encrypted-v2-revoked';
export const OFFLINE_COPY_EVENT='doula:offline-consultation-change';
import { isVaultRealTestEnabled } from './vault-mode';
export const OFFLINE_FARM_ID=isVaultRealTestEnabled()?'91000000-0000-4000-8000-000000000001':'00000000-0000-0000-0000-000000000001';
export type LocalIdentity={uid:string;token:string;expiresAt:number;role:Audience['role']};
export type CopyRow={id:string;farm_id:string;name:string;type:string;status:string;rows_count:number;trees_per_row:number};
type StorageAccess=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Reader=(identity:LocalIdentity)=>Promise<{uid:string;roles:string[];parcels:CopyRow[];serverCapturedAt?:number;serverValidUntil?:number}|null>;
type Enrollment={version:3;namespace:string;selector:SelectorHeader;envelope:string};
const vault=new VaultSession();let generation=0;let active:Audience|null=null;let activeRaw:string|null=null;let revokedInMemory=false;
const isRole=(x:unknown):x is Audience['role']=>x==='admin'||x==='ingenieur'||x==='executant';
const isId=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9-]{1,100}$/.test(x);
function safeStorage(s?:StorageAccess):StorageAccess|null{try{return s??localStorage;}catch{return null;}}
function notify(){if(typeof window!=='undefined')window.dispatchEvent(new Event(OFFLINE_COPY_EVENT));}
function record(storage:StorageAccess):Enrollment|null {
 try{if(revokedInMemory||storage.getItem(REVOCATION_KEY)!==null)return null;const r=JSON.parse(storage.getItem(OFFLINE_COPY_KEY)||'null');
  if(r?.version!==3||Object.keys(r).length!==4||typeof r.namespace!=='string'||!r.selector||Object.keys(r.selector).length!==5||typeof r.envelope!=='string')return null;
  return r;
 }catch{return null;}
}
function currentIdentity(storage:StorageAccess,authKey:string){
 const raw=storage.getItem(authKey);if(raw===null)return null;
 const s=JSON.parse(raw);
 if(!isId(s?.user?.id)||typeof s.access_token!=='string'||!s.access_token||!Number.isSafeInteger(s.expires_at)||s.expires_at<=0)throw Error('invalid stored identity');
 return {uid:s.user.id,token:s.access_token,expiresAt:s.expires_at*1000};
}
function sameIdentity(storage:StorageAccess,authKey:string,requested:LocalIdentity){
 const found=currentIdentity(storage,authKey);return !!found&&found.uid===requested.uid&&found.token===requested.token&&found.expiresAt===requested.expiresAt&&(!storage.getItem('doula-active-role')||storage.getItem('doula-active-role')===requested.role);
}
/** Only the earlier PR36 TEST snapshot is removed, never business caches/journals. */
export function removeLegacyPlaintextCopy(s?:StorageAccess){try{safeStorage(s)?.removeItem(LEGACY_CONSULTATION_KEY);}catch{}}
function lock(){generation++;vault.lock();active=null;activeRaw=null;}
function revoke(storage:StorageAccess|null){revokedInMemory=true;if(!storage)return false;try{storage.setItem(REVOCATION_KEY,'revoked');}catch{}try{storage.removeItem(OFFLINE_COPY_KEY);return storage.getItem(OFFLINE_COPY_KEY)===null;}catch{return false;}}
export function clearConsultationCopy(s?:StorageAccess){lock();const ok=revoke(safeStorage(s));removeLegacyPlaintextCopy(s);notify();return ok;}
export function lockConsultationCopy(){lock();notify();}
export async function clearCopyForDifferentUser(uid:string,s?:StorageAccess){try{const storage=safeStorage(s);if(!storage)return;const raw=storage.getItem(OFFLINE_COPY_KEY),r=record(storage);if(r&&!await selectorMatchesUid(r.selector,r.namespace,uid)&&storage.getItem(OFFLINE_COPY_KEY)===raw)clearConsultationCopy(storage);}catch{lockConsultationCopy();}}
export function hasEnrolledCopy(s?:StorageAccess){const storage=safeStorage(s);return !!storage&&!!record(storage);}
/** Explicit button only. Reader verifies actual Auth token, RLS roles, and farm-filtered projection. */
export async function captureConsultationCopy(authKey:string,requested:LocalIdentity,passphrase:string,read:Reader,s?:StorageAccess,now=()=>Date.now()){
 lock();const seq=generation;
 try{
  const storage=safeStorage(s);if(!storage||!isRole(requested.role)||!sameIdentity(storage,authKey,requested)||now()>=requested.expiresAt)return false;
  const result=await read(requested);
  if(seq!==generation||!sameIdentity(storage,authKey,requested)||now()>=requested.expiresAt)return false;
  if(!result||result.uid!==requested.uid||!result.roles.includes(requested.role)||!result.roles.every(isRole)||!Array.isArray(result.parcels)||result.parcels.some(p=>p.farm_id!==OFFLINE_FARM_ID)){clearConsultationCopy(storage);return false;}
  const audience={uid:requested.uid,farm:OFFLINE_FARM_ID,role:requested.role};
  const rows=result.parcels.map(({id,name,type,status,rows_count,trees_per_row})=>({id,name,type,status,rows_count,trees_per_row}));
  const time=now();let validUntil=time+POLICY.maxAgeMs;
  if(isVaultRealTestEnabled()){
   const captured=result.serverCapturedAt,until=result.serverValidUntil;
   if(typeof captured!=='number'||typeof until!=='number'||!Number.isSafeInteger(captured)||!Number.isSafeInteger(until)||Math.abs(captured-time)>120000||until<=time||until<=captured||until-captured>POLICY.maxAgeMs)return false;
   validUntil=Math.min(validUntil,until);
  }
  const envelope=await sealVerifiedProjection({audience,rows,validUntil},passphrase,time);const selector=await sealSelector(audience,passphrase,authKey,envelope);
  if(seq!==generation||!sameIdentity(storage,authKey,requested)||now()>=requested.expiresAt)return false;
  storage.setItem(OFFLINE_COPY_KEY,JSON.stringify({version:3,namespace:authKey,selector,envelope}));storage.removeItem(REVOCATION_KEY);if(storage.getItem(REVOCATION_KEY)!==null)return false;revokedInMemory=false;removeLegacyPlaintextCopy(storage);notify();return true;
 }catch{return false;}
}
function checkedAudience(authKey:string,storage:StorageAccess,a:Audience){
 try{const r=record(storage);if(!r||r.namespace!==authKey||a.farm!==OFFLINE_FARM_ID)return false;
  const identity=currentIdentity(storage,authKey),role=storage.getItem('doula-active-role');
  if((identity&&identity.uid!==a.uid)||(role&&role!==a.role)){clearConsultationCopy(storage);return false;}return true;
 }catch{lock();return false;}
}
const adapter=(storage:StorageAccess)=>({getItem:(_k:string)=>record(storage)?.envelope??null,removeItem:(_k:string)=>{revoke(storage);}});
export async function unlockConsultationCopy(authKey:string,offline:boolean,passphrase:string,s?:StorageAccess,now=()=>Date.now()){
 lock();const seq=generation;
 try{const storage=safeStorage(s);if(!storage||!offline)return false;const r=record(storage),raw=storage.getItem(OFFLINE_COPY_KEY);if(!r||r.namespace!==authKey)return false;
  const a=await openSelector(r.selector,passphrase,authKey,r.envelope);if(!a||seq!==generation||raw!==storage.getItem(OFFLINE_COPY_KEY)||!checkedAudience(authKey,storage,a))return false;
  const ok=await vault.unlock(adapter(storage),OFFLINE_COPY_KEY,passphrase,{offline,audience:a},now());
  if(!ok||seq!==generation||raw!==storage.getItem(OFFLINE_COPY_KEY)||!checkedAudience(authKey,storage,a)){lock();return false;}
  active=a;activeRaw=raw;return !!vault.read({offline,audience:a},now());
 }catch{lock();return false;}
}
export function readConsultationCopy(authKey:string,offline:boolean,s?:StorageAccess,now=()=>Date.now()):VaultView|null{
 try{const storage=safeStorage(s);if(!storage||!offline){lock();return null;}if(!active||!activeRaw)return null;if(activeRaw!==storage.getItem(OFFLINE_COPY_KEY)||!checkedAudience(authKey,storage,active)){lock();return null;}return vault.read({offline,audience:active},now());}catch{lock();return null;}
}
/** Cross-tab account changes purge an enrolled copy without decrypting its data. */
export async function invalidateForCurrentAccount(authKey:string,s?:StorageAccess){try{const storage=safeStorage(s);if(!storage)return;const raw=storage.getItem(OFFLINE_COPY_KEY),r=record(storage),identity=currentIdentity(storage,authKey),role=storage.getItem("doula-active-role");if(r&&r.namespace===authKey&&((identity&&!await selectorMatchesUid(r.selector,authKey,identity.uid))||(role&&!await selectorMatchesRole(r.selector,authKey,role)))&&storage.getItem(OFFLINE_COPY_KEY)===raw)clearConsultationCopy(storage);}catch{lockConsultationCopy();}}
/** Opaque ciphertext equality only, never decrypts, then conditionally invalidates. */
export function currentEnrollmentMarker(s?:StorageAccess){try{const storage=safeStorage(s);return storage&&record(storage)?storage.getItem(OFFLINE_COPY_KEY):null;}catch{return null;}}
export function clearSameEnrollment(marker:string,s?:StorageAccess){const storage=safeStorage(s);if(storage&&currentEnrollmentMarker(storage)===marker)return clearConsultationCopy(storage);return false;}
