// @vitest-environment jsdom
import React from "react";
import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import {act,cleanup,renderHook,waitFor} from "@testing-library/react";
const m=vi.hoisted(()=>({getSession:vi.fn(),select:vi.fn(),from:vi.fn(),order:vi.fn(),enqueue:vi.fn(),authCb:undefined as any,realtimeCb:undefined as any,unsubscribe:vi.fn(),removeChannel:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({IS_ISOLATED_TEST_MODE:false,supabase:{
 auth:{getSession:m.getSession,onAuthStateChange:(cb:any)=>{m.authCb=cb;return {data:{subscription:{unsubscribe:m.unsubscribe}}}}},
 from:m.from,channel:()=>({on:(_a:any,_b:any,cb:any)=>{m.realtimeCb=cb;return{subscribe:()=>({})}}}),removeChannel:m.removeChannel
}}));
vi.mock("@/lib/offline/sync-engine",()=>({enqueueOp:m.enqueue}));
const key="doula-predictions";
const remote={id:"qa-1-1",parcel_id:"qa",line_number:1,tree_number:1,is_fruiting:true,estimated_qty:99,tree_type:"gala"};
const local={id:"qa-1-1",parcelId:"qa",lineNumber:1,treeNumber:1,isFruiting:true,estimatedQty:11,treeType:"golden",historicalExtension:"preserve"};
const session=(id="fake-a")=>({data:{session:{user:{id},access_token:"fictive-"+id}},error:null});
const response=(rows:any[],count=rows.length)=>({data:rows,count,error:null});
beforeEach(()=>{vi.restoreAllMocks();vi.resetModules();localStorage.clear();m.getSession.mockReset().mockResolvedValue(session());m.order.mockReset().mockResolvedValue(response([remote]));m.select.mockReset().mockReturnValue({order:m.order});m.from.mockReset().mockReturnValue({select:m.select});m.enqueue.mockReset().mockResolvedValue("fictive-op");m.authCb=undefined;m.realtimeCb=undefined});
afterEach(()=>{cleanup();vi.restoreAllMocks()});
async function load(){
 const s=await import("@/lib/predictions-store");
 const hook=renderHook(()=>({view:s.usePredictionSnapshot("qa"),actions:s.usePredictionActions()}));
 return {...hook,s};
}
describe("Emergency read preservation (same legacy local editing path)",()=>{
 it("full, empty, partial GET and realtime delete never replace raw or local view; distinct remote read",async()=>{
  const raw=JSON.stringify([local]);localStorage.setItem(key,raw);const spy=vi.spyOn(Storage.prototype,"setItem"),del=vi.spyOn(Storage.prototype,"removeItem");
  const {result,s}=await load();await waitFor(()=>expect(result.current.view.remoteStatus).toBe("complete"));
  expect(result.current.view.status).toBe("local-history");expect(result.current.view.editable).toBe(true);
  expect(result.current.view.rows).toEqual([local]);expect(result.current.view.remoteRows?.[0].estimatedQty).toBe(99);
  m.order.mockResolvedValue(response([]));await act(()=>s.fetchPredictionSnapshot());expect(result.current.view.rows).toEqual([local]);expect(result.current.view.remoteRows).toEqual([]);
  m.order.mockResolvedValue(response([remote],2));await act(()=>s.fetchPredictionSnapshot());expect(result.current.view.remoteStatus).toBe("partial");
  m.order.mockResolvedValue(response([]));await act(async()=>{m.realtimeCb({eventType:"DELETE",old:{id:local.id}});await new Promise(r=>setTimeout(r,0));});
  expect(result.current.view.rows).toEqual([local]);expect(localStorage.getItem(key)).toBe(raw);expect(spy).not.toHaveBeenCalled();expect(del).not.toHaveBeenCalled();expect(m.enqueue).not.toHaveBeenCalled();
 });
 it("explicit legitimate legacy edit remains possible after actual module reload; extensions and unrelated row preserved",async()=>{
  const other={...local,id:"qa-1-2",treeNumber:2,estimatedQty:42};
  localStorage.setItem(key,JSON.stringify([local,other]));
  let current=await load();let ok=false;
  await act(async()=>{ok=await current.result.current.actions.upsertPrediction({...local,estimatedQty:12})});expect(ok).toBe(true);expect(m.enqueue).toHaveBeenCalledTimes(1);
  current.unmount();vi.resetModules();current=await load();expect(current.result.current.view.status).toBe("local-history");expect(current.result.current.view.editable).toBe(true);
  await act(async()=>{ok=await current.result.current.actions.upsertPrediction({...local,estimatedQty:13})});expect(ok).toBe(true);
  const saved=JSON.parse(localStorage.getItem(key)!);expect(saved[0]).toMatchObject({estimatedQty:13,historicalExtension:"preserve"});expect(saved[1]).toEqual(other);expect(m.enqueue).toHaveBeenCalledTimes(2);
 });
 it.each(["{broken:",JSON.stringify([{id:"invalid"}])])("invalid raw preserved and explicit save refused %s",async raw=>{
  localStorage.setItem(key,raw);const spy=vi.spyOn(Storage.prototype,"setItem");const {result}=await load();
  expect(result.current.view.status).toBe("invalid-cache");expect(result.current.view.editable).toBe(false);
  expect(await result.current.actions.upsertPrediction(local)).toBe(false);expect(m.enqueue).not.toHaveBeenCalled();expect(spy).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBe(raw);
 });
 it("empty and partial response cannot erase clean earlier server observation or persist any server rows",async()=>{
  const spy=vi.spyOn(Storage.prototype,"setItem");const {result,s}=await load();await waitFor(()=>expect(result.current.view.status).toBe("server-records"));
  expect(result.current.view.rows[0].estimatedQty).toBe(99);expect(localStorage.getItem(key)).toBeNull();
  m.order.mockResolvedValue(response([]));await act(()=>s.fetchPredictionSnapshot());expect(result.current.view.status).toBe("partial-server");expect(result.current.view.rows[0].estimatedQty).toBe(99);
  m.order.mockResolvedValue(response([remote],2));await act(()=>s.fetchPredictionSnapshot());expect(result.current.view.status).toBe("partial-server");expect(result.current.view.editable).toBe(false);expect(spy).not.toHaveBeenCalled();
 });
 it("stale server response after session switch does not introduce old-account ephemeral rows",async()=>{
  const {result,s}=await load();await waitFor(()=>expect(result.current.view.status).toBe("server-records"));
  let resolve:any,old:any;m.order.mockImplementationOnce(()=>new Promise(r=>{resolve=r}));
  await act(async()=>{old=s.fetchPredictionSnapshot();await new Promise(r=>setTimeout(r,0))});
  m.getSession.mockResolvedValue(session("fake-b"));m.order.mockResolvedValue(response([]));
  await act(async()=>{m.authCb("SIGNED_IN",session("fake-b").data.session);await new Promise(r=>setTimeout(r,5))});
  await act(async()=>{resolve(response([remote]));await old});
  expect(result.current.view.rows).toEqual([]);expect(result.current.view.status).toBe("empty-server");expect(localStorage.getItem(key)).toBeNull();
 });
 it("explicit save from clean verified server view persists only intended row, retains other server rows ephemeral and reload edit",async()=>{
  const other={...remote,id:"other-1-1",parcel_id:"other",estimated_qty:123};
  m.order.mockResolvedValue(response([remote,other]));
  const {result,unmount}=await load();await waitFor(()=>expect(result.current.view.status).toBe("server-records"));let ok=false;
  await act(async()=>{ok=await result.current.actions.upsertPrediction(local)});expect(ok).toBe(true);expect(result.current.view.status).toBe("local-history");
  expect(JSON.parse(localStorage.getItem(key)!)).toHaveLength(1);
  expect(localStorage.getItem(key)).not.toContain("other-1-1");
  expect(m.enqueue).toHaveBeenCalledTimes(1);
  unmount();vi.resetModules();const next=await load();expect(next.result.current.view.editable).toBe(true);expect(next.result.current.view.rows[0].estimatedQty).toBe(11);
 });

 it("missing variety stays undefined in explicit local draft after reload and server payload is null, no implicit Gala",async()=>{
  const {result,unmount}=await load();await waitFor(()=>expect(result.current.view.status).toBe("server-records"));
  let ok=false;await act(async()=>{ok=await result.current.actions.upsertPrediction({...local,id:undefined,treeType:undefined} as any)});expect(ok).toBe(true);
  expect(JSON.parse(localStorage.getItem(key)!)[0].treeType).toBeUndefined();
  expect(m.enqueue.mock.calls[0][0].payload.tree_type).toBeNull();
  unmount();vi.resetModules();const next=await load();expect(next.result.current.view.editable).toBe(true);expect(next.result.current.view.rows[0].treeType).toBeUndefined();
 });
});
