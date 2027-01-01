import {describe,it,expect} from "vitest";
import {isPlanDraftCurrent,storedTreeFingerprint,PlanDraftConflictError} from "@/lib/plan-draft-guard";
describe("plan stale draft guards",()=>{
 it("refuses unknown or changed actor without authorizing alert/local write",()=>{expect(isPlanDraftCurrent(null,null,"a","a")).toBe(false);expect(isPlanDraftCurrent("A","B","a","a")).toBe(false);expect(isPlanDraftCurrent("A",null,"a","a")).toBe(false)});
 it("refuses a same-position row changed since opening, accepts exact same known actor/value",()=>{expect(isPlanDraftCurrent("A","A","old","new")).toBe(false);expect(isPlanDraftCurrent("A","A","old","old")).toBe(true)});
 it("absence differs from a recorded tree with default field values",()=>{expect(storedTreeFingerprint(undefined)).not.toBe(storedTreeFingerprint({vitality:"sain",problem:"aucun"}));expect(storedTreeFingerprint(undefined)).toBe("absent")});
});

import ts from "typescript";
import {readFileSync} from "node:fs";
function astFind(file:string,predicate:(n:ts.Node)=>boolean){
 const sf=ts.createSourceFile(file,readFileSync(new URL(file,import.meta.url),"utf8"),ts.ScriptTarget.Latest,true);
 let found:ts.Node|undefined;function visit(n:ts.Node){if(found)return;if(predicate(n))found=n;else ts.forEachChild(n,visit)}
 visit(sf);if(!found)throw Error("Missing declaration");return (found as ts.Node).getText(sf);
}
const compile=(source:string)=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture(){
 const fn=astFind("../components/modules/PlanParcelleModule.tsx",n=>ts.isFunctionDeclaration(n)&&n.name?.text==="commitTree");
 const state={reads:0,alerts:0,local:0,authSubject:"A" as string|null,current:{vitality:"sain",notes:""},changeOnAlert:false};
 const src=`const canEdit=true,savingRef={current:false},treeKey=(l,p)=>"L"+l+"P"+p,trees={L1P1:state.current},actorRef={current:"A"},getTree=()=>state.current,getStoredTree=()=>state.current,parcelId="P1",confirmedGrid=true,defaultL=2,defaultP=2,toast={error:()=>{},info:()=>{},success:()=>{}},setSaving=()=>{},supabase={auth:{getSession:async()=>{state.reads++;return{data:{session:state.authSubject?{user:{id:state.authSubject}}:null}}}}},alertOutcome="none",createCloudAlert={mutateAsync:async()=>{state.alerts++;if(state.changeOnAlert){actorRef.current="B"}}},setAlertOutcome=()=>{},update=()=>state.local++,setOpenCell=()=>{};
 ${fn}
 export {commitTree};`;
 const m={exports:{}};new Function("exports","module","state","isPlanDraftCurrent","storedTreeFingerprint","PlanDraftConflictError",compile(src))(m.exports,m,state,isPlanDraftCurrent,storedTreeFingerprint,PlanDraftConflictError);
 return {state,commit:(m.exports as any).commitTree};
}
describe("exact plan commit and alert actor boundary, mocks only",()=>{
 it("unknown and stale draft do not query auth or write; actor mismatch after auth does not write",async()=>{
  const f=fixture(),fp=storedTreeFingerprint(f.state.current);await f.commit(1,1,{notes:"new"},null,null,fp);await f.commit(1,1,{notes:"new"},"fuite","A","stale");expect([f.state.reads,f.state.alerts,f.state.local]).toEqual([0,0,0]);
  f.state.authSubject="B";await f.commit(1,1,{notes:"new"},"fuite","A",fp);expect([f.state.reads,f.state.alerts,f.state.local]).toEqual([1,0,0]);
 });
 it("same known actor local only positive, actor change after alert prevents local save",async()=>{
  const f=fixture(),fp=storedTreeFingerprint(f.state.current);await f.commit(1,1,{notes:"new"},null,"A",fp);expect([f.state.reads,f.state.alerts,f.state.local]).toEqual([1,0,1]);
  f.state.changeOnAlert=true;await f.commit(1,1,{notes:"new"},"fuite","A",fp);expect([f.state.alerts,f.state.local]).toEqual([1,1]);
 });
 it("alert mutation rechecks expected subject before optimistic insert or enqueue",async()=>{
  const prop=astFind("../lib/cloud/alerts.ts",n=>ts.isPropertyAssignment(n)&&n.name.getText()==="mutationFn"&&n.initializer.getText().includes("expected_actor_id"));
  const fn=prop.slice(prop.indexOf(":")+1),m={exports:{}};let optimistic=0,enqueued=0;
  new Function("exports","module","supabase","qc","require","PlanDraftConflictError",compile("export const run="+fn))(m.exports,m,{auth:{getSession:async()=>({data:{session:{user:{id:"B"}}}})}},{setQueryData:()=>optimistic++},()=>({enqueueOp:async()=>{enqueued++}}),PlanDraftConflictError);
  await expect((m.exports as any).run({parcel_id:"P1",type:"fuite",expected_actor_id:"A"})).rejects.toThrow(/Compte ou fiche modifié/);expect(optimistic).toBe(0);expect(enqueued).toBe(0);
 });
 it("tree appears with default values during deferred alert auth; no optimistic or outbox write",async()=>{
  const prop=astFind("../lib/cloud/alerts.ts",n=>ts.isPropertyAssignment(n)&&n.name.getText()==="mutationFn"&&n.initializer.getText().includes("expected_actor_id"));
  const fn=prop.slice(prop.indexOf(":")+1),m={exports:{}};let optimistic=0,enqueued=0,stored:unknown=undefined,release:(value:any)=>void=()=>{};
  let authEntered:()=>void=()=>{};const entered=new Promise<void>(r=>{authEntered=r});
  const deferred=new Promise<any>(r=>{release=r});
  new Function("exports","module","supabase","qc","require","PlanDraftConflictError",compile("export const run="+fn))(m.exports,m,{auth:{getSession:()=>{authEntered();return deferred}}},{setQueryData:()=>optimistic++},()=>({enqueueOp:async()=>{enqueued++}}),PlanDraftConflictError);
  const fp=storedTreeFingerprint(stored),call=(m.exports as any).run({parcel_id:"P1",type:"fuite",expected_actor_id:"A",validate_before_enqueue:()=>isPlanDraftCurrent("A","A",fp,storedTreeFingerprint(stored))});
  await entered;stored={vitality:"sain",problem:"aucun"};release({data:{session:{user:{id:"A"}}}});
  await expect(call).rejects.toThrow(/Compte ou fiche modifié/);expect(optimistic).toBe(0);expect(enqueued).toBe(0);
 });

});
