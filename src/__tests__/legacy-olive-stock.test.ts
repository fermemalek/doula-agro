import {describe,it,expect} from "vitest";
import {qualifyOliveStock,prospectiveOliveStock,explicitNonnegative,countOrZero,oliveAlgeriaToday,type OliveStockRow} from "@/lib/olive-stock-qualification";
const year="2026", parcelId="p1", date="2026-10-01";
const harvest:OliveStockRow={id:"h",createdAt:1,parcelId,date,triturationDate:date,recordType:"olive_harvest",destination:"mixte",weightKg:100,rawOliveSoldKg:20,olivesTrituredKg:80,oilObtainedL:15,millFeeLiters:1,millFeeType:"nature_liters",millFeeValue:1,netOilRecoveredL:14,cuveInoxL:8,bidons5LCount:1,bouteilles1LCount:1};
const pack:OliveStockRow={id:"p",createdAt:2,parcelId,date,recordType:"olive_packaging",transferFromCuveL:5,addedBidons5L:1,addedBouteilles1L:0};
const sale:OliveStockRow={id:"s",createdAt:3,parcelId,date,recordType:"olive_sale",oilFormat:"bidon_5l",saleQty:1,saleLiters:5};
describe("Legacy olive stock qualification",()=>{
 it("mass balance: multiple harvest allocations + trituration in nature + transfer + sale",()=>{
   expect(qualifyOliveStock([sale,pack,harvest],year)).toMatchObject({cuve:3,bidons:1,bouteilles:1,totalRemainingOilL:9,gross:15,net:14,triturated:80,sold:5});
 });
 it.each([{rawOliveSoldKg:21},{olivesTrituredKg:undefined},{millFeeLiters:16},{millFeeType:"da_quintal"},{millFeeValue:undefined},{millFeeValue:2},{netOilRecoveredL:15},{cuveInoxL:9},{bidons5LCount:1.5},{bouteilles1LCount:-1},{oilObtainedL:-1},{weightKg:undefined},{triturationDate:undefined},{triturationDate:"2025-12-31"}])("invalid harvest is HOLD, no raw reconstruction %j",patch=>{
   expect(qualifyOliveStock([{...harvest,...patch}],year)).toBeNull();
 });
 it.each([{transferFromCuveL:6},{addedBidons5L:0.5},{transferFromCuveL:10,addedBidons5L:2},{transferFromCuveL:-1}])("invalid packaging cannot overdraw/convert guessed format %j",p=>{
   expect(qualifyOliveStock([harvest,{...pack,...p}],year)).toBeNull();
 });
 it.each([{saleQty:0.5,saleLiters:2.5},{saleLiters:6},{saleQty:3,saleLiters:15},{oilFormat:undefined},{oilFormat:"vrac",saleQty:8.001,saleLiters:8.001}])("invalid sales no hidden clamp %j",p=>{
   expect(qualifyOliveStock([harvest,{...sale,...p}],year)).toBeNull();
 });
 it("no transaction before oil produced, including backdated/initial harvest later mill",()=>{
   expect(qualifyOliveStock([harvest,{...pack,date:"2026-09-30"}],year)).toBeNull();
   expect(qualifyOliveStock([{...harvest,triturationDate:"2026-10-02"},pack],year)).toBeNull();
 });
 it("overdraw even if later harvest restores positive final balance",()=>{
   expect(qualifyOliveStock([{...sale,createdAt:0},harvest,pack],year)).toBeNull();
 });
 it("capacity violation at intermediate prefix blocked, not repaired by later sale",()=>{
   const big={...harvest,weightKg:30000,rawOliveSoldKg:0,olivesTrituredKg:30000,oilObtainedL:5100,millFeeLiters:0,millFeeType:"da_forfait",millFeeValue:0,netOilRecoveredL:5100,cuveInoxL:5094};
   expect(qualifyOliveStock([big,{...sale,oilFormat:"vrac",saleQty:100,saleLiters:100}],year)).toBeNull();
 });
 it("editing replaces old movement before checking, no double count; deleting source or transfer that supplied already-sold packages fails",()=>{
   const rows=[harvest,pack,{...sale,saleQty:2,saleLiters:10}];
   expect(prospectiveOliveStock(rows,year,parcelId,"p",{...pack})).toMatchObject({bidons:0,cuve:3});
   expect(prospectiveOliveStock(rows,year,parcelId,"s",{...sale,saleQty:1,saleLiters:5})).toMatchObject({bidons:1,cuve:3});
   expect(prospectiveOliveStock(rows,year,parcelId,"p")).toBeNull();
   expect(prospectiveOliveStock(rows,year,parcelId,"h")).toBeNull();
   expect(prospectiveOliveStock(rows,year,"p2","s",{...sale})).toBeNull();
 });
 it("history unknown / multi year / duplicate identity do not invent opening stock",()=>{
   expect(qualifyOliveStock([{...harvest,date:"invalid"}],year)).toBeNull();
   expect(qualifyOliveStock([harvest,harvest],year)).toBeNull();
   expect(qualifyOliveStock([{...harvest,parcelId:"p5"}],year)).toBeNull();
   expect(qualifyOliveStock([harvest,{...sale,date:"2027-01-01"}],"2027")).toBeNull();
   expect(prospectiveOliveStock([harvest],"all",parcelId,null,sale)).toBeNull();
   expect(prospectiveOliveStock([harvest],year,parcelId,null,{...sale,date:"2027-01-01"})).toBeNull();
 });
 it("strict form numerics and explicit zero",()=>{
   for(const v of ["","1x","1e3","-1","2.5.6","Infinity"])expect(explicitNonnegative(v)).toBeNull();
   expect(explicitNonnegative("1,5")).toBe(1.5);expect(countOrZero("1.5")).toBeNull();expect(countOrZero("")).toBe(0);expect(countOrZero("0")).toBe(0);
 });
});

describe("V2 physical opening and future events",()=>{
 const now="2027-02-01",y2="2027", d2="2027-01-01";
 const h2={...harvest,id:"h2",date:d2,triturationDate:d2,createdAt:10};
 it("prior 4000L plus next 4000L cannot both claim same empty 5000L physical cuve",()=>{
  const big={...harvest,weightKg:30000,rawOliveSoldKg:0,olivesTrituredKg:30000,oilObtainedL:4000,millFeeType:"da_forfait",millFeeValue:0,millFeeLiters:0,netOilRecoveredL:4000,cuveInoxL:4000,bidons5LCount:0,bouteilles1LCount:0};
  expect(qualifyOliveStock([big],y2,now)).toBeNull();
  expect(prospectiveOliveStock([big],y2,"p1",null,{...big,id:"h2",date:d2,triturationDate:d2},now)).toBeNull();
  expect(qualifyOliveStock([big,{...big,id:"h2",date:d2,triturationDate:d2}],y2,now)).toBeNull();
  expect(qualifyOliveStock([big],"2026",now)).toMatchObject({cuve:4000});
 });
 it("prior unknown opening also blocks later year; no raw erasure",()=>{
  const rows=[{...harvest,netOilRecoveredL:undefined},h2];const raw=JSON.stringify(rows);
  expect(qualifyOliveStock(rows,y2,now)).toBeNull();expect(prospectiveOliveStock(rows,y2,"p1",null,h2,now)).toBeNull();expect(JSON.stringify(rows)).toBe(raw);
 });
 it("explicit documented zero prior end in every format permits next year's fresh ledger",()=>{
  const exits=[
   {...sale,id:"s1",createdAt:2,oilFormat:"vrac",saleQty:8,saleLiters:8},
   {...sale,id:"s2",createdAt:3,saleQty:1,saleLiters:5},
   {...sale,id:"s3",createdAt:4,oilFormat:"bouteille_1l",saleQty:1,saleLiters:1}
  ];
  const prior=[harvest,...exits];expect(qualifyOliveStock(prior,"2026",now)).toMatchObject({totalRemainingOilL:0});
  expect(qualifyOliveStock([...prior,h2],y2,now)).toMatchObject({cuve:8,bidons:1,bouteilles:1,net:14});
  // Cannot erase previously sold movement from old year if doing so invalidates later opening.
  expect(prospectiveOliveStock([...prior,h2],"2026","p1","s1",undefined,now)).toBeNull();
  expect(qualifyOliveStock([harvest,...exits.slice(0,2),h2],y2,now)).toBeNull();
 });
 it.each([
  {...h2,date:"2027-02-02",triturationDate:"2027-02-02"},
  {...h2,triturationDate:"2027-02-02"},
  {...sale,date:"2027-02-02",id:"future-sale"},
  {...pack,date:"2027-02-02",id:"future-pack"},
 ])("future actual timestamp cannot authorize/appear available %j",row=>{
  expect(prospectiveOliveStock([],y2,"p1",null,row,now)).toBeNull();
  expect(qualifyOliveStock([row],y2,now)).toBeNull();
 });
});
it("Algeria civil date advances at 23h UTC in winter",()=>{
 expect(oliveAlgeriaToday(new Date("2026-12-31T22:59:59Z"))).toBe("2026-12-31");
 expect(oliveAlgeriaToday(new Date("2026-12-31T23:00:00Z"))).toBe("2027-01-01");
});
