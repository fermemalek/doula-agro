import {expect,it,describe} from "vitest";
import {oliveHarvestCharges,olivePackagingCharges,oliveSaleRevenue,oliveRawRevenue,readOliveManualCharges,commitOliveManualCharge,knownManualCharges,MANUAL_V2,MANUAL_UNSCOPED,MANUAL_LEGACY_ENGINEER} from "@/lib/olive-cost-provenance";
const harvest={destination:"mixte",mainOeuvre:"10",transport:"20",sacsCaisses:"0",autres:"5",packagingCostDA:3,millFeeDA:2,millFeeType:"da_forfait",millFeeValue:2};
const sale={saleQty:2,unitPriceDA:10,saleLiters:10,totalVente:20,paymentStatus:"paye"};
const fakeStorage=(seed:Record<string,string>)=>{
 let s={...seed};let writes=0;
 return{getItem:(k:string)=>s[k]??null,setItem:(k:string,v:string)=>{s={...s,[k]:v};writes++},get writes(){return writes},get values(){return s}};
};
describe("Olive financial provenance",()=>{
 it("explicit documented lot subtotal exact, contradicting or missing cost detail remains partial and historical total conserved",()=>{
  expect(oliveHarvestCharges({...harvest,totalCharges:40})).toEqual({known:40,complete:true});
  expect(oliveHarvestCharges({...harvest,transport:"",totalCharges:85})).toEqual({known:85,complete:false});
  expect(oliveHarvestCharges({...harvest,millFeeDA:3,totalCharges:41})).toEqual({known:41,complete:false});
  expect(oliveHarvestCharges({...harvest,mainOeuvre:""})).toEqual({known:30,complete:false});
 });
 it("nature charge no invented price, cash and volume are different",()=>{
  expect(oliveHarvestCharges({...harvest,millFeeType:"nature_liters",millFeeValue:2,millFeeDA:0,totalCharges:38})).toEqual({known:38,complete:true});
  expect(oliveHarvestCharges({...harvest,millFeeType:"nature_percent",millFeeDA:2,totalCharges:40})).toEqual({known:40,complete:false});
 });
 it("packaging absent vs explicit zero, preserve mismatch without repair",()=>{
  expect(olivePackagingCharges({})).toEqual({known:0,complete:false});
  expect(olivePackagingCharges({packagingCostDA:0})).toEqual({known:0,complete:true});
  expect(olivePackagingCharges({packagingCostDA:2,totalCharges:3})).toEqual({known:3,complete:false});
 });
 it("sale confirmed amount and paid status only; partial, missing, contradictory and overpayment not cash guesses",()=>{
  expect(oliveSaleRevenue(sale)).toEqual({revenue:20,paid:20,liters:10});
  expect(oliveSaleRevenue({...sale,totalVente:30})).toEqual({revenue:null,paid:null,liters:null});
  expect(oliveSaleRevenue({...sale,paymentStatus:"partiel",paidAmountDA:5}).paid).toBe(5);
  expect(oliveSaleRevenue({...sale,paymentStatus:"partiel",paidAmountDA:25}).paid).toBeNull();
  expect(oliveSaleRevenue({...sale,paymentStatus:undefined}).paid).toBeNull();
  expect(oliveSaleRevenue({...sale,paymentStatus:"en_attente",paidAmountDA:5}).paid).toBeNull();
  expect(oliveSaleRevenue({...sale,paymentStatus:"paye",paidAmountDA:5}).paid).toBeNull();
  expect(oliveRawRevenue({rawOliveSoldKg:2,rawOlivePricePerKg:3,rawOliveRevenue:6})).toBe(6);
  expect(oliveRawRevenue({rawOliveSoldKg:2,rawOliveRevenue:6})).toBeNull();
 });
 it("unscoped old v1 not assigned any year and untouched; explicit scoped legacy engineer zero preserved",()=>{
  const raw=JSON.stringify({taille:"9",engrais:"8",engineer:"7"}),legacy=JSON.stringify({"2026":0});
  const s=fakeStorage({[MANUAL_UNSCOPED]:raw,[MANUAL_LEGACY_ENGINEER]:legacy});const p=readOliveManualCharges(s);
  expect(p.unscoped).toBe(true);expect(p.byYear).toEqual({"2026":{engineer:"0"}});expect(s.writes).toBe(0);
  expect(knownManualCharges(p.byYear["2026"])).toEqual({known:0,complete:false});
  expect(commitOliveManualCharge(s,p,"all","taille","3")).toBeNull();expect(s.writes).toBe(0);
  const next=commitOliveManualCharge(s,p,"2026","engrais","4");
  expect(next?.byYear).toEqual({"2026":{engineer:"0",engrais:"4"}});
  expect(JSON.parse(s.values[MANUAL_V2])).toEqual({"2026":{engrais:"4"}});
  expect(s.values[MANUAL_UNSCOPED]).toBe(raw);expect(s.values[MANUAL_LEGACY_ENGINEER]).toBe(legacy);
 });
 it("malformed v2 remains byte-exact no recovery write; stale raw guard",()=>{
  const s=fakeStorage({[MANUAL_V2]:"{old:"});const p=readOliveManualCharges(s);
  expect(p.needsRecovery).toBe(true);expect(commitOliveManualCharge(s,p,"2026","taille","1")).toBeNull();expect(s.writes).toBe(0);expect(s.values[MANUAL_V2]).toBe("{old:");
  const t=fakeStorage({[MANUAL_V2]:"{}"});const prev=readOliveManualCharges(t);t.setItem(MANUAL_V2,'{"2026":{"taille":"4"}}');
  expect(commitOliveManualCharge(t,prev,"2026","taille","8")).toBeNull();expect(t.writes).toBe(1);
 });
});
describe("V2 legacy aliases: no implicit priority, no conflicting rewrite",()=>{
 it("total-only legacy historical cost retained, detail incomplete remains incomplete; explicit zero valid",()=>{
  expect(oliveHarvestCharges({...harvest,total:40})).toEqual({known:40,complete:true});
  expect(oliveHarvestCharges({...harvest,transport:"",total:1000})).toEqual({known:1000,complete:false});
  expect(olivePackagingCharges({total:0,packagingCostDA:0})).toEqual({known:0,complete:true});
  expect(olivePackagingCharges({total:1000})).toEqual({known:1000,complete:false});
 });
 it("dual alias conflict or malformed explicit alias never contributes invented selected cost",()=>{
  expect(oliveHarvestCharges({...harvest,totalCharges:40,total:1000})).toEqual({known:0,complete:false});
  expect(oliveHarvestCharges({...harvest,totalCharges:40,total:"legacy"})).toEqual({known:0,complete:false});
  expect(olivePackagingCharges({packagingCostDA:10,totalCharges:10,total:1000})).toEqual({known:0,complete:false});
  expect(olivePackagingCharges({packagingCostDA:10,totalCharges:10,total:10})).toEqual({known:10,complete:true});
  expect(olivePackagingCharges({packagingCostDA:10,totalCharges:10,total:10.01})).toEqual({known:0,complete:false});
 });
 it("both raw sale amount aliases must agree with each other and measured price/quantity",()=>{
  const x={rawOliveSoldKg:2,rawOlivePricePerKg:5};
  expect(oliveRawRevenue({...x,totalVente:10})).toBe(10);
  expect(oliveRawRevenue({...x,rawOliveRevenue:10,totalVente:10})).toBe(10);
  expect(oliveRawRevenue({...x,rawOliveRevenue:10,totalVente:1000})).toBeNull();
  expect(oliveRawRevenue({...x,totalVente:1000})).toBeNull();
  expect(oliveRawRevenue({...x,rawOliveRevenue:10,totalVente:"damaged"})).toBeNull();
  expect(oliveRawRevenue({rawOliveSoldKg:0,totalVente:0})).toBe(0);
 });
});
