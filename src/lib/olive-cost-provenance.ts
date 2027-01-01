// Read-only provenance for legacy monetary records. Saved summaries are not proof of
// allocation or a complete cost of production. Never obtain historic prices from today.
import { explicitCostNumber } from "@/lib/parcel-costs";
const n=explicitCostNumber;
const exact=(a:number,b:number)=>Math.abs(a-b)<=0.01;
export type PartialMoney={known:number;complete:boolean};
type RecordLike=Record<string,unknown>;
const money=(values:unknown[]):PartialMoney=>{
  const nums=values.map(n);const sum=nums.reduce<number>((s,x)=>s+(x??0),0);
  return {known:Number.isFinite(sum)?sum:0,complete:nums.length>0&&nums.every(v=>v!==null)&&Number.isFinite(sum)};
};
// Two historical representations may coexist. Missing alias is not zero; an
// explicitly invalid or conflicting alias cannot be silently prioritized.
export function recordedMoneyAliases(r:RecordLike,a:string,b:string):{value:number|null;conflict:boolean;present:boolean}{
 const present=(v:unknown)=>v!==undefined&&v!==null&&!(typeof v==="string"&&v.trim()==="");
 const hasA=present(r[a]),hasB=present(r[b]);
 const vA=n(r[a]),vB=n(r[b]);
 if((hasA&&vA===null)||(hasB&&vB===null)||(vA!==null&&vB!==null&&vA!==vB))return {value:null,conflict:true,present:true};
 return {value:vA??vB,conflict:false,present:hasA||hasB};
}
export function oliveHarvestCharges(r:RecordLike):PartialMoney{
  const packaging=n(r.packagingCostDA);
  const mill=r.destination==="vente_brut"?0: n(r.millFeeDA);
  const millVal=n(r.millFeeValue),triturated=n(r.olivesTrituredKg);
  const expectedMill=r.destination==="vente_brut"?0:
   r.millFeeType==="nature_liters"||r.millFeeType==="nature_percent"?0:
   millVal!==null&&r.millFeeType==="da_forfait"?millVal:
   millVal!==null&&triturated!==null&&r.millFeeType==="da_quintal"?triturated/100*millVal:null;
  const millConfirmed=mill!==null&&expectedMill!==null&&exact(mill,expectedMill);
  const parts=money([r.mainOeuvre,r.transport,r.sacsCaisses,r.autres,mill,packaging]);
  const saved=recordedMoneyAliases(r,"totalCharges","total");
  // Retain original stored summary on read, but disagreement or missing fields is not complete.
  return {known:saved.conflict?0:saved.value??parts.known,complete:!saved.conflict&&parts.complete&&millConfirmed&&(saved.value===null||exact(saved.value,parts.known))};
}
export function olivePackagingCharges(r:RecordLike):PartialMoney{
  const known=n(r.packagingCostDA),saved=recordedMoneyAliases(r,"totalCharges","total");
  return {known:saved.conflict?0:saved.value??known??0,complete:!saved.conflict&&known!==null&&(saved.value===null||exact(saved.value,known))};
}
export function oliveSaleRevenue(r:RecordLike):{revenue:number|null;paid:number|null;liters:number|null}{
  const q=n(r.saleQty),p=n(r.unitPriceDA),l=n(r.saleLiters),saved=n(r.totalVente);
  if(q===null||q<=0||p===null||l===null||l<=0||saved===null||!exact(q*p,saved))return {revenue:null,paid:null,liters:null};
  let paid:number|null=null;
  const storedPaid=n(r.paidAmountDA);
  if(r.paymentStatus==="paye"&&(r.paidAmountDA===undefined||storedPaid!==null&&exact(storedPaid,saved)))paid=saved;
  if(r.paymentStatus==="en_attente"&&(r.paidAmountDA===undefined||storedPaid===0))paid=0;
  if(r.paymentStatus==="partiel"){const v=n(r.paidAmountDA);if(v!==null&&v>0&&v<saved)paid=v;}
  return {revenue:saved,paid,liters:l};
}
export function oliveRawRevenue(r:RecordLike):number|null{
  const sold=n(r.rawOliveSoldKg),saved=recordedMoneyAliases(r,"rawOliveRevenue","totalVente");
  if(sold===null||saved.conflict)return null;if(sold===0)return saved.value===null||saved.value===0?0:null;
  const unit=n(r.rawOlivePricePerKg);
  return unit!==null&&saved.value!==null&&exact(unit*sold,saved.value)?saved.value:null;
}
// Old persisted yearly totals may exist, but a v1 amount has no year at all.
export type ManualOliveCharge={taille?:string;engrais?:string;engineer?:string};
export type ManualOliveYearly=Record<string,ManualOliveCharge>;
const fields=["taille","engrais","engineer"] as const;
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
export const MANUAL_V2="doula_olive_campaign_charges_by_year_v2";
export const MANUAL_UNSCOPED="doula_olive_campaign_charges_v1";
export const MANUAL_LEGACY_ENGINEER="doula_olive_engineer_fees_v1";
export type ManualRead={byYear:ManualOliveYearly;needsRecovery:boolean;unscoped:boolean;raw:[string|null,string|null,string|null]};
export function readOliveManualCharges(storage:Pick<Storage,"getItem">):ManualRead{
 const result:ManualRead={byYear:{},needsRecovery:false,unscoped:false,raw:[null,null,null]};
 try{
  const raw=result.raw=[storage.getItem(MANUAL_V2),storage.getItem(MANUAL_UNSCOPED),storage.getItem(MANUAL_LEGACY_ENGINEER)];
  result.unscoped=raw[1]!==null; // not mapped to any campaign, never modified here
  if(raw[0]!==null){
   const p:unknown=JSON.parse(raw[0]);
   if(!obj(p)||!Object.entries(p).every(([yr,v])=>/^\d{4}$/.test(yr)&&obj(v)&&fields.every(k=>v[k]===undefined||typeof v[k]==="string")))throw Error("shape");
   result.byYear=p as ManualOliveYearly;
  }
  if(raw[2]!==null){
   const p:unknown=JSON.parse(raw[2]);
   if(!obj(p)||!Object.entries(p).every(([yr,v])=>/^\d{4}$/.test(yr)&&n(v)!==null))throw Error("shape");
   for(const [yr,v] of Object.entries(p)){
    // Preserve explicit legacy year + amount only; V2 value takes precedence, not a sum.
    if(result.byYear[yr]?.engineer===undefined)result.byYear={...result.byYear,[yr]:{...result.byYear[yr],engineer:String(v)}};
   }
  }
 }catch{result.byYear={};result.needsRecovery=true;}
 return result;
}
export function commitOliveManualCharge(storage:Pick<Storage,"getItem"|"setItem">,prev:ManualRead,year:string,field:keyof ManualOliveCharge,value:string):ManualRead|null{
 if(prev.needsRecovery||!/^\d{4}$/.test(year)||!fields.includes(field)||n(value)===null)return null;
 try{
  if([storage.getItem(MANUAL_V2),storage.getItem(MANUAL_UNSCOPED),storage.getItem(MANUAL_LEGACY_ENGINEER)].some((x,i)=>x!==prev.raw[i]))return null;
  // Write only entered field to V2, no copying or reallocation of legacy records.
  const rawV2=prev.raw[0]===null?{}:JSON.parse(prev.raw[0]);
  const next={...rawV2,[year]:{...(rawV2[year]||{}),[field]:value}};
  storage.setItem(MANUAL_V2,JSON.stringify(next));return readOliveManualCharges(storage);
 }catch{return null;}
}
export function knownManualCharges(charges:ManualOliveCharge):PartialMoney{return money(fields.map(k=>charges[k]));}
