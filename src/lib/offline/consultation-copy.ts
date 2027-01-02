/** Snapshot de consultation, distinct des caches métier historiques. */
export const OFFLINE_COPY_KEY = "doula-offline-consultation-v1";
export const OFFLINE_COPY_EVENT = "doula:offline-consultation-change";
export const OFFLINE_FARM_ID = "00000000-0000-0000-0000-000000000001";
export type LocalIdentity = { uid: string; token: string; expiresAt: number };
export type CopyRow = { id: string; farm_id: string; name: string; type: string; status: string; rows_count: number; trees_per_row: number };
type Copy = { version: 1; uid: string; authKey: string; digest: string; roles: string[]; savedAt: number; validUntil: number; parcels: CopyRow[] };
type CopyReader = (identity: LocalIdentity) => Promise<{ uid: string; roles: string[]; parcels: CopyRow[] } | null>;
type StorageAccess = Pick<Storage, "getItem" | "setItem" | "removeItem">;
let generation = 0;
const isRole = (v: unknown) => v === "admin" || v === "ingenieur" || v === "executant";
const isCount = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
function identity(storage: StorageAccess, authKey: string): LocalIdentity | null {
  try {
    const s = JSON.parse(storage.getItem(authKey) || "null");
    if (!s || typeof s.user?.id !== "string" || !s.user.id || typeof s.access_token !== "string" ||
      !s.access_token || !Number.isSafeInteger(s.expires_at) || s.expires_at <= 0) return null;
    return { uid: s.user.id, token: s.access_token, expiresAt: s.expires_at * 1000 };
  } catch { return null; }
}
function sameIdentity(a: LocalIdentity | null, b: LocalIdentity): boolean {
  return !!a && a.uid === b.uid && a.token === b.token && a.expiresAt === b.expiresAt;
}
function validRows(rows: unknown): rows is CopyRow[] {
  return Array.isArray(rows) && rows.every(r => r && typeof r.id === "string" && !!r.id &&
    r.farm_id === OFFLINE_FARM_ID && typeof r.name === "string" && typeof r.type === "string" &&
    typeof r.status === "string" && isCount(r.rows_count) && isCount(r.trees_per_row)) &&
    new Set(rows.map(r => r.id)).size === rows.length;
}
function validRoles(roles: unknown): roles is string[] {
  return Array.isArray(roles) && roles.length > 0 && roles.every(isRole);
}
function projection(rows: CopyRow[]): CopyRow[] {
  return rows.map(({id, farm_id, name, type, status, rows_count, trees_per_row}) =>
    ({id, farm_id, name, type, status, rows_count, trees_per_row}));
}
async function fingerprint(token: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))),
    b => b.toString(16).padStart(2, "0")).join("");
}
function notify() { if (typeof window !== "undefined") window.dispatchEvent(new Event(OFFLINE_COPY_EVENT)); }
export function clearConsultationCopy(storage?: StorageAccess) {
  generation++;
  try { (storage ?? localStorage).removeItem(OFFLINE_COPY_KEY); } catch {}
  notify();
}
export function clearCopyForDifferentUser(uid: string, storage?: StorageAccess) {
  try {
    const target = storage ?? localStorage;
    const raw = target.getItem(OFFLINE_COPY_KEY);
    if (raw !== null && JSON.parse(raw)?.uid !== uid) clearConsultationCopy(target);
  } catch { clearConsultationCopy(storage); }
}
export async function captureConsultationCopy(
  authKey: string, requested: LocalIdentity, read: CopyReader,
  storage: StorageAccess | undefined = undefined, now = () => Date.now(),
) {
  const seq = ++generation;
  try {
    storage = storage ?? localStorage;
    if (!sameIdentity(identity(storage, authKey), requested) || now() >= requested.expiresAt) return;
    const result = await read(requested);
    if (seq !== generation || !sameIdentity(identity(storage, authKey), requested)) return;
    if (!result || result.uid !== requested.uid || !validRoles(result.roles) || !validRows(result.parcels)) {
      clearConsultationCopy(storage);
      return;
    }
    const digest = await fingerprint(requested.token);
    const savedAt = now();
    if (seq !== generation || !sameIdentity(identity(storage, authKey), requested) || savedAt >= requested.expiresAt) return;
    const copy: Copy = { version:1, uid:requested.uid, authKey, digest, roles:[...new Set(result.roles)],
      savedAt, validUntil:requested.expiresAt, parcels:projection(result.parcels) };
    storage.setItem(OFFLINE_COPY_KEY, JSON.stringify(copy));
    notify();
  } catch { /* Network / storage / digest failure: never generate authority. */ }
}
export async function readConsultationCopy(authKey: string, storage: StorageAccess | undefined = undefined, now = () => Date.now()): Promise<Copy | null> {
  try {
    storage = storage ?? localStorage;
    const seq = generation;
    const who = identity(storage, authKey);
    const raw = storage.getItem(OFFLINE_COPY_KEY);
    if (!who || !raw) return null;
    const copy = JSON.parse(raw) as Copy;
    // A copy whose expiry was observed cannot revive on clock correction.
    if (copy && (copy.uid !== who.uid || (typeof copy.validUntil === "number" && copy.validUntil <= now()))) {
      clearConsultationCopy(storage);
      return null;
    }
    if (!copy || copy.version !== 1 || copy.uid !== who.uid || copy.authKey !== authKey ||
        !Number.isFinite(copy.savedAt) || copy.savedAt > now() || copy.validUntil !== who.expiresAt ||
        copy.validUntil <= now() || copy.savedAt >= copy.validUntil ||
        !validRoles(copy.roles) || !validRows(copy.parcels) || copy.digest !== await fingerprint(who.token)) return null;
    if (seq !== generation || !sameIdentity(identity(storage, authKey), who) ||
        storage.getItem(OFFLINE_COPY_KEY) !== raw || now() >= copy.validUntil) return null;
    return copy;
  } catch { return null; }
}
