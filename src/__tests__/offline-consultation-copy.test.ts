import { beforeEach, describe, expect, it } from "vitest";
import { captureConsultationCopy, clearConsultationCopy, clearCopyForDifferentUser, readConsultationCopy, OFFLINE_COPY_KEY, OFFLINE_FARM_ID, type LocalIdentity } from "@/lib/offline/consultation-copy";

const authKey = "sb-fake-auth-token";
const now = () => 10000;
const valid = { uid:"account-a", token:"synthetic-token-a", expiresAt:60000 };
const parcel = { id:"p1", farm_id:OFFLINE_FARM_ID, name:"P1", type:"olive", status:"active", rows_count:10, trees_per_row:12 };
const verified = { uid:valid.uid, roles:["executant"], parcels:[parcel] };
let data: Map<string,string>;
const storage = {
  getItem: (k:string) => data.get(k) ?? null,
  setItem: (k:string,v:string) => { data.set(k,v); },
  removeItem: (k:string) => { data.delete(k); },
};
const useIdentity = (i:LocalIdentity = valid) => storage.setItem(authKey, JSON.stringify({user:{id:i.uid}, access_token:i.token, expires_at:i.expiresAt/1000}));
const capture = (r=verified) => captureConsultationCopy(authKey, valid, async () => r, storage, now);
const read = (t=now) => readConsultationCopy(authKey, storage, t);

beforeEach(() => { data = new Map(); clearConsultationCopy(storage); useIdentity(); });
describe("offline consultation, no fabricated authorization", () => {
  it("only stores server-confirmed projected rows; no bearer or legacy cache", async () => {
    storage.setItem("doula-parcels", JSON.stringify([{name:"private legacy"}]));
    await capture();
    expect(await read()).toMatchObject({uid:valid.uid, roles:["executant"], parcels:[parcel], savedAt:10000,validUntil:60000});
    expect(storage.getItem(OFFLINE_COPY_KEY)).not.toContain(valid.token);
    expect(storage.getItem(OFFLINE_COPY_KEY)).not.toContain("private legacy");
  });
  it("refuses an unknown account and refuses same owner different token", async () => {
    await capture();
    useIdentity({...valid, uid:"account-b"});
    expect(await read()).toBeNull();
    expect(storage.getItem(OFFLINE_COPY_KEY)).toBeNull();
    useIdentity();
    await capture();
    useIdentity({...valid, token:"changed-token"});
    expect(await read()).toBeNull();
  });
  it("refuses absent or malformed SDK identity", async () => {
    await capture();
    storage.removeItem(authKey);
    expect(await read()).toBeNull();
    storage.setItem(authKey, "{");
    expect(await read()).toBeNull();
  });
  it("refuses expiry, including exact instant, and clock backwards", async () => {
    await capture();
    expect(await read(() => 9999)).toBeNull();
    expect(await read(() => 60000)).toBeNull();
    expect(await read()).toBeNull();
  });
  it("refuses owner mismatch, no DB roles, unknown role, another farm, duplicate records", async () => {
    for (const bad of [{...verified, uid:"account-b"}, {...verified,roles:[]},
      {...verified,roles:["superadmin"]}, {...verified,parcels:[{...parcel,farm_id:"farm-b"}]},
      {...verified,parcels:[parcel,parcel]}]) {
      await capture();
      await capture(bad);
      expect(await read()).toBeNull();
    }
  });
  it("clears on explicit logout and user switch", async () => {
    await capture();
    clearCopyForDifferentUser(valid.uid,storage);
    expect(await read()).not.toBeNull();
    clearCopyForDifferentUser("account-b",storage);
    expect(await read()).toBeNull();
    await capture();
    clearConsultationCopy(storage);
    expect(await read()).toBeNull();
  });
  it("rejects in-flight capture after logout or account replacement", async () => {
    let resolve!: (value:typeof verified) => void;
    const result = new Promise<typeof verified>(r=> {resolve=r;});
    const pending = captureConsultationCopy(authKey,valid,()=>result,storage,now);
    clearConsultationCopy(storage);
    resolve(verified);
    await pending;
    expect(await read()).toBeNull();
    const pending2 = captureConsultationCopy(authKey,valid,async () => {
      useIdentity({...valid,uid:"account-b"});
      return verified;
    },storage,now);
    await pending2;
    expect(storage.getItem(OFFLINE_COPY_KEY)).toBeNull();
  });
  it("network failure does not create a snapshot or overwrite valid matching copy", async () => {
    const failure = () => captureConsultationCopy(authKey,valid,async () => {throw new Error("network");},storage,now);
    await failure();
    expect(await read()).toBeNull();
    await capture();
    await failure();
    expect(await read()).not.toBeNull();
  });
  it("refuses a corrupted snapshot", async () => {
    await capture();
    const copy = JSON.parse(storage.getItem(OFFLINE_COPY_KEY)!);
    storage.setItem(OFFLINE_COPY_KEY,JSON.stringify({...copy, digest:"bad"}));
    expect(await read()).toBeNull();
  });
  it("fails closed on unavailable storage", async () => {
    const denied = { ...storage, getItem: () => { throw new Error("denied"); } };
    expect(await readConsultationCopy(authKey,denied,now)).toBeNull();
  });
});
