import {describe,it,expect} from "vitest";
import {projectOliveRendement,oliveLandDenominators,oliveAgriculturalCampaign} from "@/lib/olive-rendement-projection";
const h={id:"h",parcelId:"p1",createdAt:1,date:"2026-11-20",triturationDate:"2026-11-20",recordType:"olive_harvest",recordMode:"olivier",destination:"mixte",weightKg:100,rawOliveSoldKg:20,rawOlivePricePerKg:2,rawOliveRevenue:40,totalVente:40,olivesTrituredKg:80,oilObtainedL:15,millFeeLiters:1,millFeeType:"nature_liters",millFeeValue:1,netOilRecoveredL:14,cuveInoxL:8,bidons5LCount:1,bouteilles1LCount:1,totalCharges:12};
const p={id:"p",parcelId:"p1",createdAt:2,date:"2026-11-21",recordType:"olive_packaging",transferFromCuveL:5,addedBidons5L:1,addedBouteilles1L:0,total:3,packagingCostDA:3};
const s={id:"s",parcelId:"p1",createdAt:3,date:"2026-11-22",recordType:"olive_sale",oilFormat:"bidon_5l",saleQty:1,saleLiters:5,unitPriceDA:25,totalVente:25,paymentStatus:"paye"};
const now="2027-02-01";
describe("Rendement olive projection from shared ledger",()=>{
 it("closed Nov season measured harvest and mill, exact cuve/pack separate, mixed sales and partial fees",()=>{
  expect(projectOliveRendement([h,p,s],"2026",now)).toMatchObject({productionKg:100,oilProducedL:14,cuveL:3,packagedL:6,rawSalesDA:40,oilSalesDA:25,harvestChargesDA:15,scopeUnqualified:false});
 });
 it("December later sale is not included in previous crop campaign/closing snapshot",()=>{
  expect(projectOliveRendement([h,p,s,{...s,id:"s2",date:"2026-12-02",createdAt:4}],"2026",now)).toMatchObject({cuveL:3,packagedL:6,oilSalesDA:25});
  expect(oliveAgriculturalCampaign("2026-12-02")).toBe("2027");
 });
 it("known later milling after November closing not included in oil, harvest weight remains measured",()=>{
  expect(projectOliveRendement([{...h,triturationDate:"2026-12-01"}],"2026",now)).toMatchObject({productionKg:100,oilProducedL:0,cuveL:0,packagedL:0,scopeUnqualified:false});
 });
 it("unknown carry blocks 2027 physical projection even if documented raw sales amount remains",()=>{
  const h2={...h,id:"h2",date:"2027-01-01",triturationDate:"2027-01-01"};
  expect(projectOliveRendement([h,h2],"2027",now)).toMatchObject({productionKg:null,oilProducedL:null,cuveL:null,packagedL:null,rawSalesDA:40,scopeUnqualified:true});
 });
 it("future actual record, duplicate ID, unknown gross/net, foreign parcel and conflicting summary never qualify stock",()=>{
  for(const rows of [[h,{...s,date:"2027-02-02"}],[h,h],[{...h,netOilRecoveredL:undefined}],[{...h,parcelId:"p5"}],[{...h,selectedParcelIds:["p1","p2"]}]]){
    const y=rows.some(r=>r.date==="2027-02-02")?"2027":"2026";
    expect(projectOliveRendement(rows,y,now)).toMatchObject({productionKg:null,oilProducedL:null,scopeUnqualified:true});
  }
  expect(projectOliveRendement([{...h,total:1000}], "2026",now)).toMatchObject({harvestChargesDA:0,productionKg:100});
 });
 it("oil stock does not use guessed land or tree total and strict complete explicit denominators accepted",()=>{
  expect(oliveLandDenominators([{id:"p1",type:"olivier",info:{surface:"2",nbArbres:"10"}}])).toEqual({surfaceHa:null,treeCount:null});
  const parcels=["p1","p2","p3","p4"].map(id=>({id,type:"olivier",info:{surface:"2",nbArbres:"10"}}));
  expect(oliveLandDenominators(parcels)).toEqual({surfaceHa:8,treeCount:40});
  expect(oliveLandDenominators(parcels.map(p=>p.id==="p1"?{...p,type:"pommier"}:p))).toEqual({surfaceHa:null,treeCount:null});
  expect(oliveLandDenominators(parcels.map(p=>p.id==="p1"?{...p,info:{surface:"2",nbArbres:"10/3"}}:p))).toEqual({surfaceHa:8,treeCount:null});
 });
});
