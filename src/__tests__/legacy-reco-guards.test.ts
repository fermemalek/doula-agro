import {describe,it,expect,vi} from "vitest";
import ts from "typescript";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../lib/reco-validation.ts",import.meta.url),"utf8");
function extract(name:string,bindings:Record<string,unknown>):any {
 const ast=ts.createSourceFile("reco-validation.ts",source,ts.ScriptTarget.Latest,true);
 const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);
 if(!fn)throw Error("Missing function");
 const js=ts.transpileModule(fn.getText(ast),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const m={exports:{}};new Function("exports","module",...Object.keys(bindings),js)(m.exports,m,...Object.values(bindings));return (m.exports as any)[name];
}
describe("exact legacy guard declarations with fictive I/O",()=>{
 it("only fully covered explicit historical target is replaced, never partial/unknown scope",async()=>{
  const past=[{id:"shared",parcel_ids:["P1","P2"],payload:{program:{date:"2020-01-01"}}},{id:"full",parcel_ids:["P1"],payload:{program:{date:"2020-01-01"}}},{id:"unknown",parcel_ids:[],payload:{program:{date:"2020-01-01"}}}];const update=vi.fn(),purchase=vi.fn(),record=vi.fn();
  const run=extract("replaceOlderHistoricalRecosForSpecies",{supabase:{from:()=>({select:()=>({neq:async()=>({data:past,error:null})}),update:()=>({eq:async(_:string,id:string)=>update(id)})})},deletePurchasesForReco:purchase,removeModuleRecordsByRecoId:record});
  expect(await run({targetParcels:[{id:"P1"}],recoDate:"2020-02-01",currentRecoId:"new"})).toEqual(["full"]);
  expect(update.mock.calls).toEqual([["full"]]);expect(purchase.mock.calls).toEqual([["full"]]);expect(record.mock.calls).toEqual([["full"]]);
 });
 it("never mutates old recommendations with creation-only, invalid or contradictory program dates",async()=>{
  const rows=[
    {id:"creationOnly",parcel_ids:["P1"],created_at:"2020-01-01",payload:{}},
    {id:"malformed",parcel_ids:["P1"],created_at:"2020-01-01",payload:{program:{date:"2020-02-31"}}},
    {id:"conflict",parcel_ids:["P1"],payload:{program:{date:"2020-01-03"},date:"2020-01-02"}},
    {id:"future",parcel_ids:["P1"],payload:{program:{date:"2020-03-01"}}},
    {id:"documented",parcel_ids:["P1"],payload:{program:{date:"2020-01-04"}}},
    {id:"legacyDate",parcel_ids:["P1"],payload:{date:"2020-01-05"}},
    {id:"shared",parcel_ids:["P1","P2"],payload:{date:"2020-01-06"}},
  ];
  const update=vi.fn(),purchase=vi.fn(),record=vi.fn(),read=vi.fn();
  const run=extract("replaceOlderHistoricalRecosForSpecies",{supabase:{from:()=>({select:()=>({neq:async()=>{read();return {data:rows,error:null}}}),update:()=>({eq:async(_:string,id:string)=>update(id)})})},deletePurchasesForReco:purchase,removeModuleRecordsByRecoId:record});
  expect(await run({targetParcels:[{id:"P1"}],recoDate:"2020-02-31",currentRecoId:"new"})).toEqual([]);expect(read).not.toHaveBeenCalled();
  expect(await run({targetParcels:[{id:"P1"}],recoDate:"2020-02-01",currentRecoId:"new"})).toEqual(["documented","legacyDate"]);
  expect(update.mock.calls).toEqual([["documented"],["legacyDate"]]);expect(purchase.mock.calls).toEqual([["documented"],["legacyDate"]]);expect(record.mock.calls).toEqual([["documented"],["legacyDate"]]);
 });
 it("blocking DAR cannot be overridden and future simulated execution rejects before any business write",async()=>{
  const target=[{id:"P1"}],write=vi.fn();
  const run=extract("validateRecommendationAndPurchases",{getTargetParcelsForReco:()=>target,addDaysDate:(d:string,n:number)=>new Date(Date.parse(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10),avoidFriday:(d:string)=>d,isFridayDate:()=>false,checkDARCompliance:()=>({isCompliant:false,blockingErrors:["FICTIVE"],warnings:[]}),deletePurchasesForReco:write,removeModuleRecordsByRecoId:write});
  const future=new Date(Date.now()+86400000*4).toISOString().slice(0,10);
  const invoke=(options:any)=>run({reco:{id:"F",kind:"phytosanitaire",created_at:future,payload:{program:{date:future}}},parcels:target,suppliers:[],addPurchase:write,acceptReco:write,addModuleRecord:write,options});
  await expect(invoke({forceBypassDAR:true})).rejects.toThrow(/DAR/);
  await expect(invoke({markAsExecutedIfPast:true})).rejects.toThrow(/dates passées/);
  expect(write).not.toHaveBeenCalled();
 });
 it("requires declared program date, not creation date or today; rejects conflicting date and historical fertigation before DML",async()=>{
  const write=vi.fn(),target=[{id:"P1"}],date="2020-01-10";
  const run=extract("validateRecommendationAndPurchases",{getTargetParcelsForReco:()=>target,addDaysDate:(d:string,n:number)=>new Date(Date.parse(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10),deletePurchasesForReco:write,removeModuleRecordsByRecoId:write});
  const invoke=(kind:string,payload:any,options:any={})=>run({reco:{id:"F",kind,created_at:"2020-01-01",payload},parcels:target,suppliers:[],addPurchase:write,acceptReco:write,addModuleRecord:write,options});
  await expect(invoke("phytosanitaire",{program:{}})).rejects.toThrow(/Date du programme absente/);
  await expect(invoke("phytosanitaire",{date,program:{date:"2020-01-11"}})).rejects.toThrow(/contradictoire/);
  await expect(invoke("phytosanitaire",{program:{date:"2020-02-31"}})).rejects.toThrow(/invalide/);
  await expect(invoke("fertilisation",{method:"irrigation",program:{date}},{markAsExecutedIfPast:true,scheduledDates:["2099-01-01"]})).rejects.toThrow(/créneaux complets non qualifiés/);
  expect(write).not.toHaveBeenCalled();
 });
 it("explicit documented water date accepted without purchase; legacy payload date only accepted as explicit source",async()=>{
  const create=vi.fn(),accept=vi.fn(),purchase=vi.fn(),target=[{id:"P1"}],date=new Date(Date.now()+86400000*2).toISOString().slice(0,10);
  const add=(d:string,n:number)=>new Date(Date.parse(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
  const run=extract("validateRecommendationAndPurchases",{getTargetParcelsForReco:()=>target,addDaysDate:add,parseDurationToMinutes:()=>60,getAllModuleRecordsSnapshot:()=>[]});
  for(const payload of [{program:{date,pureIrrigationTime:"1h",pureIrrigationFrequency:1}},{date,program:{pureIrrigationTime:"1h",pureIrrigationFrequency:1}}]){
    const result=await run({reco:{id:"F",kind:"irrigation",parcel_ids:["P1"],created_at:"2000-01-01",payload},parcels:target,suppliers:[],addPurchase:purchase,acceptReco:accept,addModuleRecord:create,options:{}});
    expect(result.createdPurchasesCount).toBe(0);expect(result.clonedCount).toBe(1);
  }
  expect(create.mock.calls.map(c=>[c[0],c[1],c[2].date,c[2].status])).toEqual([["P1","irrigation",add(date,1),"planifie"],["P1","irrigation",add(date,1),"planifie"]]);
  expect(accept).toHaveBeenCalledTimes(2);expect(purchase).not.toHaveBeenCalled();
 });
});
