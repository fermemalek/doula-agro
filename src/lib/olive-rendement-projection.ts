import {qualifyOliveStock,isOliveStockRowQualified,validOilDate,oliveAlgeriaToday,type OliveStockRow} from "@/lib/olive-stock-qualification";
import {oliveHarvestCharges,olivePackagingCharges,oliveRawRevenue,oliveSaleRevenue} from "@/lib/olive-cost-provenance";
import {explicitCostNumber} from "@/lib/parcel-costs";

type Row=OliveStockRow & Record<string,unknown>;
const owners=["p1","p2","p3","p4"];
const owner=(x:unknown)=>owners.includes(String(x??"").toLowerCase());
const oliveAlias=(x:unknown)=>owner(x)||String(x??"").toLowerCase().includes("oliv");
const candidate=(r:Row)=>r.recordMode==="olivier"||["olive_harvest","olive_packaging","olive_sale"].includes(String(r.recordType))||oliveAlias(r.parcelId)||
  [r.parcelIds,r.selectedParcelIds].some(v=>Array.isArray(v)&&v.some(oliveAlias));
const exactOwner=(r:Row)=>owner(r.parcelId)&&[r.parcelIds,r.selectedParcelIds].every(a=>a===undefined||
  Array.isArray(a)&&a.length===1&&String(a[0]).toLowerCase()===String(r.parcelId).toLowerCase());
export function oliveAgriculturalCampaign(d:unknown):string|null{
  if(!validOilDate(d))return null;
  return String(Number(d.slice(0,4))+(d.slice(5,7)==="12"?1:0));
}
type Projection={
  productionKg:number|null;oilProducedL:number|null;cuveL:number|null;packagedL:number|null;
  rawSalesDA:number;oilSalesDA:number;harvestChargesDA:number;recordCount:number;
  scopeUnqualified:boolean;
};
export function projectOliveRendement(rawRows:readonly Row[],campaign:string,today=oliveAlgeriaToday()):Projection{
  const rows=rawRows.filter(candidate);
  const bounds=campaign==="all"?null:{start:`${Number(campaign)-1}-12-01`,end:`${campaign}-11-30`};
  const validCampaign=campaign==="all"||/^\d{4}$/.test(campaign)&&!!bounds&&validOilDate(bounds.start)&&validOilDate(bounds.end);
  const cutoff=bounds&&bounds.end<today?bounds.end:today;
  const inPeriod=(d:unknown)=>validOilDate(d)&&d<=cutoff&&(!bounds||d>=bounds.start);
  const result:Projection={productionKg:null,oilProducedL:null,cuveL:null,packagedL:null,rawSalesDA:0,oilSalesDA:0,harvestChargesDA:0,recordCount:rows.filter(r=>inPeriod(r.date)).length,scopeUnqualified:true};
  if(!validCampaign||!validOilDate(today)||bounds&&bounds.start>today)return result;
  const ids=new Set<string>();
  // No first-ID-wins on oil: duplicate or conflicting owners are not proof of stock.
  for(const r of rows){if(!exactOwner(r)||typeof r.id!=="string"||!r.id||ids.has(r.id)||!validOilDate(r.date))return result;ids.add(r.id);}
  const effective=(r:Row)=>r.recordType==="olive_harvest"&&r.destination!=="vente_brut"?r.triturationDate:r.date;
  const relevant=rows.filter(r=>r.date!<=cutoff);
  // Monetary evidence is separate from physical stock. Include only documented
  // subtotals in the chosen period, even when carry prevents physical qualification.
  for(const r of relevant){
    if(!inPeriod(r.date))continue;
    if(r.recordType==="olive_harvest"){
      result.rawSalesDA+=oliveRawRevenue(r)??0;
      result.harvestChargesDA+=oliveHarvestCharges(r).known;
    }else if(r.recordType==="olive_sale"){
      result.oilSalesDA+=oliveSaleRevenue(r).revenue??0;
    }else if(r.recordType==="olive_packaging")result.harvestChargesDA+=olivePackagingCharges(r).known;
  }
  if(![result.rawSalesDA,result.oilSalesDA,result.harvestChargesDA].every(Number.isFinite))return {...result,rawSalesDA:0,oilSalesDA:0,harvestChargesDA:0};
  // A closed season may have a known later milling event; it must not count as oil
  // at closing. Every relevant record still needs present-day source qualification.
  if(relevant.some(r=>!isOliveStockRowQualified(r,today)))return result;
  if(rows.some(r=>r.date!>today&&(!bounds||r.date!<=bounds.end)))return result;
  const closingRows=relevant.filter(r=>validOilDate(effective(r))&&(effective(r) as string)<=cutoff);
  const stock=qualifyOliveStock(closingRows,cutoff.slice(0,4),cutoff);
  if(!stock)return result;
  let production=0,oil=0;
  for(const r of relevant){
    if(r.recordType==="olive_harvest"){
      if(inPeriod(r.date))production+=r.weightKg!;
      if(inPeriod(effective(r)))oil+=r.netOilRecoveredL!;
    }
  }
  if(![production,oil,result.rawSalesDA,result.oilSalesDA,result.harvestChargesDA].every(Number.isFinite))return {...result,rawSalesDA:0,oilSalesDA:0,harvestChargesDA:0};
  return {...result,productionKg:production,oilProducedL:oil,cuveL:stock.cuve,packagedL:stock.bidons*5+stock.bouteilles,scopeUnqualified:false};
}
export function oliveLandDenominators(parcels:readonly {id:string;type?:unknown;info?:{surface?:unknown;nbArbres?:unknown;nbArbresParcelle?:unknown}}[]){
 const exact=owners.map(id=>parcels.filter(p=>p.id.toLowerCase()===id));
 if(exact.some(p=>p.length!==1||p[0].type!=="olivier"))return {surfaceHa:null,treeCount:null};
 const surface=exact.map(p=>explicitCostNumber(p[0].info?.surface));
 const trees=exact.map(p=>explicitCostNumber(p[0].info?.nbArbres??p[0].info?.nbArbresParcelle));
 return {surfaceHa:surface.every(x=>x!==null&&x>0)?surface.reduce<number>((s,x)=>s+x!,0):null,
   treeCount:trees.every(x=>x!==null&&x>0&&Number.isSafeInteger(x))?trees.reduce<number>((s,x)=>s+x!,0):null};
}
