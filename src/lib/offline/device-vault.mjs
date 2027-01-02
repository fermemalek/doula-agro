/** Synthetic device-local, read-only snapshot POC. Not a server session. */
export const POLICY = Object.freeze({ version: 1, iterations: 600_000, maxAgeMs: 24 * 60 * 60 * 1000, maxRows: 4096 });
const S = 'DOULA-READONLY-DEVICE-VAULT';
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });
const role = r => ['admin', 'ingenieur', 'executant'].includes(r);
const id = x => typeof x === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(x);
const txt = x => typeof x === 'string' && x.length > 0 && x.length <= 200;
const count = x => Number.isSafeInteger(x) && x >= 0;
const safeTime = x => Number.isSafeInteger(x) && x >= 0;
const exact = (x, keys) => x !== null && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).sort().join('|') === [...keys].sort().join('|');
function audience(a) {
  if (!exact(a,['uid','farm','role']) || !id(a.uid) || !id(a.farm) || !role(a.role)) throw Error('audience');
  return { uid:a.uid, farm:a.farm, role:a.role };
}
function equal(a,b) { return a.uid===b.uid && a.farm===b.farm && a.role===b.role; }
function projection(rows) {
  if (!Array.isArray(rows) || rows.length>POLICY.maxRows || !rows.every(x => exact(x,['id','name','type','status','rows_count','trees_per_row']) && id(x.id) && txt(x.name) && txt(x.type) && txt(x.status) && count(x.rows_count) && count(x.trees_per_row)) || new Set(rows.map(r=>r.id)).size!==rows.length) throw Error('projection');
  return rows.map(({id,name,type,status,rows_count,trees_per_row})=>({id,name,type,status,rows_count,trees_per_row}));
}
function passphrase(p) {
  if (typeof p!=='string' || p.length<14 || p.length>1024 || !p.trim()) throw Error('passphrase');
  return enc.encode(p);
}
function b64(bytes) { let s=''; for(const b of bytes) s+=String.fromCharCode(b); return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,''); }
function un64(s,max) {
  if(typeof s!=='string'||s.length>max*1.4+4||!(/^[A-Za-z0-9_-]+$/.test(s))) throw Error('bytes');
  const b=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  if(b.length>max||b64(b)!==s) throw Error('bytes'); return b;
}
function aad(a) { return enc.encode(JSON.stringify({scope:S,version:POLICY.version,kdf:'PBKDF2-SHA256',iterations:POLICY.iterations,algorithm:'AES-256-GCM',audience:audience(a)})); }
async function enrollmentTag(a,salt) {
  // Enrollment identifier is set once on the verified online projection. It is
  // salted, opaque metadata, never a substitute for authenticated ciphertext.
  return b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify({scope:S,salt:b64(salt),audience:audience(a)})))));
}
async function key(p,salt) {
  const bytes=passphrase(p);
  try {
    const material=await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveKey']);
    return await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:POLICY.iterations},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  } finally {bytes.fill(0);}
}
function snapshot(s,a,now) {
  if(!exact(s,['scope','version','audience','savedAt','validUntil','rows']) || s.scope!==S || s.version!==POLICY.version || !equal(audience(s.audience),a) || !safeTime(s.savedAt)||!safeTime(s.validUntil)||!safeTime(now)||now<s.savedAt||now>=s.validUntil||s.validUntil<=s.savedAt||s.validUntil-s.savedAt>POLICY.maxAgeMs) throw Error('validity');
  return {scope:S,version:POLICY.version,audience:a,savedAt:s.savedAt,validUntil:s.validUntil,rows:projection(s.rows)};
}
/** Enrollment boundary: only call after actual server verification of UID, farm,
 * role and read-only RLS projection. The POC deliberately has no server client.
 * Caller must not treat this function as verification of its input. */
export async function sealVerifiedProjection(input, p, now = Date.now()) {
  if(!exact(input,['audience','rows','validUntil'])) throw Error('projection');
  const a=audience(input.audience);
  const val=snapshot({scope:S,version:POLICY.version,audience:a,savedAt:now,validUntil:input.validUntil,rows:input.rows},a,now);
  const salt=crypto.getRandomValues(new Uint8Array(16)), iv=crypto.getRandomValues(new Uint8Array(12));
  const k=await key(p,salt);
  const bytes=enc.encode(JSON.stringify(val));
  try {
    if(bytes.length > 1_000_000) throw Error('projection too large');
    const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(a),tagLength:128},k,bytes);
    return JSON.stringify({version:POLICY.version,enrollment:await enrollmentTag(a,salt),salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(encrypted))});
  } finally {bytes.fill(0);}
}
async function decrypt(envelope,p,expected,now) {
  let bytes;
  try {
    const a=audience(expected);
    if(typeof envelope!=='string'||envelope.length>1_400_100) throw Error('envelope');
    const e=JSON.parse(envelope);
    if(!exact(e,['version','enrollment','salt','iv','ciphertext']) || e.version!==POLICY.version) throw Error('envelope');
    const salt=un64(e.salt,16),iv=un64(e.iv,12),data=un64(e.ciphertext,1_000_016);
    if(salt.length!==16||iv.length!==12||data.length<16||e.enrollment!==await enrollmentTag(a,salt)) throw Error('envelope');
    bytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(a),tagLength:128},await key(p,salt),data));
    const parsed=JSON.parse(dec.decode(bytes));
    // Authenticate/validate capture metadata before deciding whether expiry was
    // actually observed. A wrong passphrase/target never destroys another vault.
    const out=snapshot(parsed,a,parsed.savedAt);
    if(!safeTime(now)||now<out.savedAt)return null;
    if(now>=out.validUntil)return {expired:true,audience:out.audience};
    return {copy:out};
  } catch {return null;} finally {bytes?.fill(0);}
}
/** In-memory lease. Caller maps actual connection/identity change to guard and
 * must lock immediately on foreground reconnect, signout, role/UID switch,
 * app background, or route teardown. No Supabase token/session ever returned. */
export class VaultSession {
  #copy=null; #lastSeen=-1; #epoch=0; #record=null;
  lock(){this.#epoch++;this.#copy=null; this.#lastSeen=-1; this.#record=null;}
  clear(storage,key){this.lock(); try {storage.removeItem(key);return storage.getItem(key)===null;} catch {return false;}}
  async unlock(storage,keyName,p,ctx,now=Date.now()) {
    this.lock(); const epoch=this.#epoch;
    if(ctx?.offline!==true) return false;
    let envelope; try { envelope=storage.getItem(keyName); } catch { return false; }
    const result=await decrypt(envelope,p,ctx.audience,now);
    // A clear/lock or newer unlock during PBKDF2 must win over stale decrypt.
    let current; try { current=storage.getItem(keyName); } catch { return false; }
    try {
      if(!result || this.#epoch!==epoch || envelope!==current || ctx.offline!==true) return false;
      if(result.expired){if(equal(result.audience,audience(ctx.audience)))this.clear(storage,keyName);return false;}
      if(!equal(result.copy.audience,audience(ctx.audience)))return false;
    } catch {return false;}
    this.#copy=result.copy; this.#lastSeen=now; this.#record={storage,keyName,envelope}; return true;
  }
  read(ctx,now=Date.now()) {
    try {
      if(!this.#copy||!this.#record||this.#record.storage.getItem(this.#record.keyName)!==this.#record.envelope||ctx?.offline!==true||!equal(audience(ctx.audience),this.#copy.audience)||!safeTime(now)||now<this.#lastSeen) {this.lock(); return null;}
      if(now>=this.#copy.validUntil){const {storage,keyName}=this.#record;this.clear(storage,keyName);return null;}
      this.#lastSeen=now;
      // Rows are fresh read-only clones, never query an operational store.
      return Object.freeze({savedAt:this.#copy.savedAt,validUntil:this.#copy.validUntil,rows:Object.freeze(this.#copy.rows.map(row=>Object.freeze({...row}))) });
    } catch {this.lock();return null;}
  }
}

/** Separately encrypted selector header: local store never persists raw UID,
 * farm or role. Namespace is the explicitly selected fixture project's auth key. */
async function selectorAAD(namespace,envelope){if(typeof namespace!=='string'||namespace.length>160||!/^sb-[a-z0-9-]+-auth-token$/.test(namespace))throw Error('namespace');const digest=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(envelope))));return enc.encode(JSON.stringify({scope:S,kind:'selector',version:1,namespace,digest}));}
async function selectorTag(namespace,salt,uid){return b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify({namespace,salt:b64(salt),uid})))));}
export async function sealSelector(a,p,namespace,envelope){const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));const bytes=enc.encode(JSON.stringify(audience(a)));try{const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:await selectorAAD(namespace,envelope),tagLength:128},await key(p,salt),bytes);return {salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(encrypted)),uidTag:await selectorTag(namespace,salt,a.uid),roleTag:await selectorTag(namespace,salt,'role:'+a.role)};}finally{bytes.fill(0);}}
export async function selectorMatchesUid(header,namespace,uid){try{if(!id(uid)||!header||typeof header.uidTag!=='string')return false;return header.uidTag===await selectorTag(namespace,un64(header.salt,16),uid);}catch{return false;}}
export async function openSelector(header,p,namespace,envelope){let bytes;try{if(!exact(header,['salt','iv','ciphertext','uidTag','roleTag']))return null;const salt=un64(header.salt,16),iv=un64(header.iv,12),data=un64(header.ciphertext,4096);if(salt.length!==16||iv.length!==12||data.length<16)return null;bytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:await selectorAAD(namespace,envelope),tagLength:128},await key(p,salt),data));const a=audience(JSON.parse(dec.decode(bytes)));if(!await selectorMatchesUid(header,namespace,a.uid)||!await selectorMatchesRole(header,namespace,a.role))return null;return a;}catch{return null;}finally{bytes?.fill(0);}}

export async function selectorMatchesRole(header,namespace,r){try{return role(r)&&header.roleTag===await selectorTag(namespace,un64(header.salt,16),'role:'+r);}catch{return false;}}
