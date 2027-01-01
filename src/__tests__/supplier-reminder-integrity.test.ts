import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rows: new Map<string, any>(),
  writes: [] as { method: string; id: string; values?: any }[],
  authCallbacks: [] as ((event: string) => void)[],
  realtimeCallbacks: [] as ((payload: unknown) => void)[],
  insertMarkerAfterMissingRead: false,
  subject:"FICTIVE-A",countOverride:null as number|null,switchOnRead:false,
}));
vi.mock("react", () => ({ useCallback: (fn: unknown) => fn, useState: (fn: any) => [typeof fn === "function" ? fn() : fn, vi.fn()], useEffect: vi.fn() }));
vi.mock("@/lib/notifications-native", () => ({ syncScheduledRemindersToNative: vi.fn() }));
vi.mock("@/lib/stock-alerts", () => ({ matchProductName: (a: string, b: string) => a === b }));
vi.mock("@/data/agrimax-purchases", () => ({ AGRIMAX_PURCHASES: [{
  id: "agrimax-fictitious", supplierName: "Fixture seed", productName: "Fixture product",
  purchaseDate: "2001-03-04", quantity: 1, unit: "kg", pricePerUnit: 1, totalCost: 1, paidAmount: 1, consumed: 0
}]}));
vi.mock("../lib/offline/sync-engine", () => ({ enqueueOp: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { fixture: true, user:{id:state.subject} } } }),
      onAuthStateChange: (callback: any) => { state.authCallbacks.push(callback); }
    },
    channel: () => ({
      on: (_event: unknown, _filter: unknown, callback: any) => { state.realtimeCallbacks.push(callback); return { subscribe: () => ({}) }; },
    }),
    from: (table: string) => {
      if (table !== "supplier_purchases") throw new Error("Unexpected table");
      return {
        select: () => ({
          order: async () => {const data=[...state.rows.values()].map(row=>({...row}));const result={data,error:null,count:state.countOverride??data.length};if(state.switchOnRead)state.subject="FICTIVE-B";return result},
          eq: (_: string, id: string) => ({
            maybeSingle: async () => {
              const row = state.rows.get(id) ?? null;
              if (state.insertMarkerAfterMissingRead && !row && id === markerId) {
                state.rows.set(id, { ...marker });
              }
              return { data: row, error: null };
            }
          }),
        }),
        delete: () => ({ eq: async (_: string, id: string) => {
          state.writes.push({ method: "delete", id }); state.rows.delete(id); return { error: null };
        }}),
        update: (values: any) => ({ eq: async (_: string, id: string) => {
          state.writes.push({ method: "update", id, values });
          if (state.rows.has(id)) state.rows.set(id, { ...state.rows.get(id), ...values });
          return { error: null };
        }}),
        upsert: async (values: any, options: any) => {
          const id = values.id; state.writes.push({ method: "upsert", id, values });
          if (!options?.ignoreDuplicates || !state.rows.has(id)) {
            state.rows.set(id, { ...state.rows.get(id), ...values });
          }
          return { error: null };
        }
      };
    },
  },
}));

const markerId = "__SYSTEM_FARM_REMINDERS__";
const marker = {
  id: markerId, supplier_name: markerId, product_name: JSON.stringify([{ id: "fixture-r", title: "test", time: "12:00", frequency: "daily", active: true, createdAt: 0 }]),
  purchase_date: "2000-01-01T00:00:00Z", created_at: "2000-01-01T00:00:00Z", updated_at: "2000-01-01T00:01:00Z",
  unit: "json", quantity: 0, consumed: 0, total_cost: 0, paid_amount: 0, price_per_unit: 0,
};
const business = {
  id: "agrimax-fictitious", supplier_name: "Fixture seed", product_name: "Fixture product",
  purchase_date: "2002-06-05", created_at: "2002-06-06T00:00:00Z", updated_at: "2002-06-06T01:00:00Z",
  unit: "kg", quantity: 1, consumed: 0, total_cost: 1, paid_amount: 1, price_per_unit: 1,
};
const local = (r: any, date = r.purchase_date) => ({
  id: r.id, supplierName: r.supplier_name, productName: r.product_name, purchaseDate: date,
  unit: r.unit, quantity: r.quantity, consumed: r.consumed, totalCost: r.total_cost,
  paidAmount: r.paid_amount, pricePerUnit: r.price_per_unit,
});
let cache: Map<string, string>;
const settle = async () => { for (let i=0;i<30;i++) await Promise.resolve(); };

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("MODE", "development");
  cache = new Map([["doula-agrimax-seeded-v1", "1"]]);
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: (key: string) => cache.get(key) ?? null, setItem: (key: string, value: string) => cache.set(key, value) });
  state.insertMarkerAfterMissingRead = false;state.subject="FICTIVE-A";state.countOverride=null;state.switchOnRead=false;
  state.rows.clear(); state.writes.length = 0; state.authCallbacks.length = 0; state.realtimeCallbacks.length = 0;
  state.rows.set(markerId, { ...marker }); state.rows.set(business.id, { ...business });
});
afterEach(() => {
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

describe("supplier / reminder storage separation", () => {
  it("never deletes or rewrites the reminder marker from stale local cache or fetch/reload/realtime", async () => {
    cache.set("doula-suppliers", JSON.stringify([local(marker), local(business, "1999-01-01")]));
    for (let reload=0; reload<2; reload++) {
      vi.resetModules();
      const store = await import("../lib/suppliers-store");
      const reminders = await import("../lib/reminders-store");
      await reminders.syncRemindersFromCloud();
      await settle();
      state.authCallbacks.forEach(fn => fn("TOKEN_REFRESHED"));
      state.realtimeCallbacks.forEach(fn => fn({ eventType: "INSERT", new: marker, old: {} }));
      await settle();
      expect(store.getSuppliersSnapshot().map(p => p.id)).toEqual([business.id]);
      expect(store.getSuppliersSnapshot()[0].purchaseDate).toBe(business.purchase_date);
      expect(state.rows.get(markerId)).toEqual(marker);
      expect(state.rows.get(business.id)).toEqual(business);
      expect(state.writes).toEqual([]);
    }
  });

  it("preserves explicit reminder edit and keeps marker hidden from the purchase view", async () => {
    const store = await import("../lib/suppliers-store");
    const reminders = await import("../lib/reminders-store");
    await reminders.syncRemindersFromCloud();
    await settle();
    reminders.useRemindersActions().update("fixture-r", { title: "new fixture title" });
    await settle();
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0].id).toBe(markerId);
    expect(JSON.parse(state.rows.get(markerId).product_name)[0].title).toBe("new fixture title");
    expect(store.getSuppliersSnapshot().map(p => p.id)).toEqual([business.id]);
  });

  it("read and refresh never auto-reconcile declared payment, date or cached rows",async()=>{
    const original={...business,paid_amount:0};
    state.rows.set(business.id,original);
    const cached=JSON.stringify([local(original,"1999-01-01")]);
    cache.set("doula-suppliers",cached);
    const store=await import("../lib/suppliers-store");await settle();
    expect(state.writes).toEqual([]);
    expect(store.getSuppliersSnapshot()[0].paidAmount).toBe(0);
    expect(store.getSuppliersSnapshot()[0].purchaseDate).toBe(business.purchase_date);
    expect(state.rows.get(business.id)).toEqual(original);
    expect(state.rows.get(markerId)).toEqual(marker);
    expect(cache.get("doula-suppliers")).toBe(cached);
    state.authCallbacks.forEach(fn=>fn("SIGNED_IN"));await settle();
    expect(state.writes).toEqual([]);expect(cache.get("doula-suppliers")).toBe(cached);
  });

  it("explicit legacy realignment is still explicit only, with mock payment and unchanged date",async()=>{
    state.rows.set(business.id,{...business,paid_amount:0});
    const store=await import("../lib/suppliers-store");await settle();
    expect(state.writes).toEqual([]);
    store.useSupplierActions().realignPurchases();await settle();
    expect(state.writes).toEqual([{method:"update",id:business.id,values:{paid_amount:1}}]);
    expect(state.rows.get(business.id).purchase_date).toBe(business.purchase_date);
    expect(state.rows.get(markerId)).toEqual(marker);
  });

  it("empty or incomplete GET does not erase local cache or inject seeds",async()=>{
    const cached=JSON.stringify([local(business)]);
    cache.set("doula-suppliers",cached);state.rows.clear();
    const store=await import("../lib/suppliers-store");await settle();
    expect(store.getSuppliersSnapshot().map(p=>p.id)).toEqual([business.id]);
    expect(cache.get("doula-suppliers")).toBe(cached);expect(state.writes).toEqual([]);
    state.rows.set(business.id,{...business});state.countOverride=2;
    await store.fetchOnline();expect(store.useSupplierReadNotice()).toBe("incomplete");
    expect(cache.get("doula-suppliers")).toBe(cached);expect(state.writes).toEqual([]);
  });

  it("empty new store has no auto seed or cache write",async()=>{
    state.rows.clear();const store=await import("../lib/suppliers-store");await settle();
    expect(store.getSuppliersSnapshot()).toEqual([]);
    expect(cache.has("doula-suppliers")).toBe(false);expect(state.writes).toEqual([]);
  });

  it("late response after actor change cannot overwrite active raw cache",async()=>{
    const cached=JSON.stringify([local({...business,paid_amount:0})]);
    cache.set("doula-suppliers",cached);state.switchOnRead=true;
    const store=await import("../lib/suppliers-store");await settle();
    expect(store.getSuppliersSnapshot()[0].paidAmount).toBe(0);
    expect(cache.get("doula-suppliers")).toBe(cached);expect(state.writes).toEqual([]);
    expect(store.useSupplierReadNotice()).toBe("incomplete");
  });

  it("does not overwrite a marker initialized concurrently by another device", async () => {
    state.rows.delete(markerId);
    state.insertMarkerAfterMissingRead = true;
    cache.set("doula-reminders", JSON.stringify([{ id: "stale-local", title: "Stale", time: "12:01", frequency: "daily", active: true, createdAt: 0 }]));
    const reminders = await import("../lib/reminders-store");
    await reminders.syncRemindersFromCloud();
    await settle();
    expect(state.rows.get(markerId)).toEqual(marker);
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0].method).toBe("upsert");
  });

  it("explicit non-date edit does not overwrite a concurrently changed server date", async () => {
    const store = await import("../lib/suppliers-store");
    await settle();
    state.rows.set(business.id, { ...business, purchase_date: "2004-02-02" });
    store.useSupplierActions().updatePurchase(business.id, { paidAmount: 0.5 });
    await settle();
    expect(state.writes).toEqual([{ method: "update", id: business.id, values: { paid_amount: 0.5 } }]);
    expect(state.rows.get(business.id).purchase_date).toBe("2004-02-02");
  });

  it("explicit purchase date edit is still possible", async () => {
    const store = await import("../lib/suppliers-store");
    await settle();
    store.useSupplierActions().updatePurchase(business.id, { purchaseDate: "2003-02-01" });
    await settle();
    expect(state.rows.get(business.id).purchase_date).toBe("2003-02-01");
    expect(state.rows.get(markerId)).toEqual(marker);
  });
});
