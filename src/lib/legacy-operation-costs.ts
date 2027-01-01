import { explicitCostNumber, validLegacyCostDate } from "@/lib/parcel-costs";

export function localCostToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Algiers",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  return ["year","month","day"].map(k=>parts.find(p=>p.type===k)?.value??"").join("-");
}
export function validCompletedCostDate(value: unknown, today=localCostToday()): value is string {
  return typeof value==="string" && validLegacyCostDate(value) && validLegacyCostDate(today) && value<=today;
}
// The accepted amount is explicit; no blanks, suffixes or implicit zero.
export function declaredAmount(value: unknown, decimals=2): number|null {
  const v=explicitCostNumber(value);
  if(v===null)return null;
  const scaled=Math.round(v*10**decimals);
  return Number.isSafeInteger(scaled)&&scaled/10**decimals===v?v:null;
}
export const amountText=(value: unknown): string => value==null?"Non renseigné":String(value);
const sumMoney = (values:number[]):number|null => {
  const cents=values.reduce((n,v)=>n+Math.round(v*100),0);
  return Number.isSafeInteger(cents)?cents/100:null;
};
export function tailleDraft(mainOeuvre:unknown,equipements:unknown): number|null {
  const a=declaredAmount(mainOeuvre),b=declaredAmount(equipements);
  return a===null||b===null?null:sumMoney([a,b]);
}
export const AMENDMENT_UNITS=["Tonnes","Kg","Camion / شاحنة"] as const;
export function amendmentLine(item:any,unit:unknown) {
  const q=declaredAmount(item?.qty,3),p=declaredAmount(item?.price);
  if(!AMENDMENT_UNITS.includes(unit as any)||q===null||q<=0||p===null||
    (unit==="Camion / شاحنة"&&!Number.isInteger(q))||typeof item?.typeCompost!=="string"||!item.typeCompost.trim())return null;
  // Price per declared unit, no kg/tonne/truck conversion. Monetary cost rounded once per line to centimes.
  const cost=Number((q*p).toFixed(2));
  return declaredAmount(cost)===null?null:{quantity:q,price:p,cost};
}
export function amendmentDraft(items: unknown,unit:unknown):{quantity:number,total:number}|null {
  if(!Array.isArray(items)||!items.length)return null;
  const lines=items.map(i=>amendmentLine(i,unit));
  if(lines.some(r=>r===null))return null;
  const units=lines.reduce((s,r)=>s+Math.round(r!.quantity*1000),0);
  const total=sumMoney(lines.map(r=>r!.cost));
  return Number.isSafeInteger(units)&&total!==null?{quantity:units/1000,total}:null;
}
const AMOUNT_ALIASES=["total","totalCost","total_cost"] as const;
export type HistoricalCharge = {
  amount:number|null;incomplete:boolean;scopeQualified:boolean;
  aliases:{key:typeof AMOUNT_ALIASES[number];raw:unknown;value:number|null}[];
};
function archivedCharge(record:any,details:number|null,today:string):HistoricalCharge {
  const aliases=AMOUNT_ALIASES.filter(key=>record!=null&&Object.hasOwn(record,key))
    .map(key=>({key,raw:record[key],value:declaredAmount(record[key])}));
  const values=aliases.map(a=>a.value);
  // One valid alias, or several agreeing aliases, identify a single recorded amount.
  // An invalid or conflicting alias prevents adding any of them; raw evidence is still shown.
  const amount=values.length&&values.every(v=>v!==null&&v===values[0])?values[0]:null;
  const scopeQualified=validCompletedCostDate(record?.date,today);
  return {amount,scopeQualified,aliases,incomplete:amount===null||amount===0||details!==amount||!scopeQualified};
}
export function historicalAliasText(row:HistoricalCharge):string {
  return row.aliases.map(a=>a.key+" = "+(a.raw===undefined?"undefined":JSON.stringify(a.raw))+" DA").join(" · ");
}
export function archivedTailleCharge(record:any,today=localCostToday()):HistoricalCharge {
  return archivedCharge(record,tailleDraft(record?.mainOeuvre,record?.equipements),today);
}
export function archivedAmendmentCharge(record:any,today=localCostToday()):HistoricalCharge {
  const items=Array.isArray(record?.compostItems)&&record.compostItems.length?record.compostItems:
    [{qty:record?.qty,price:record?.price,typeCompost:record?.typeCompost}];
  const details=amendmentDraft(items,record?.unit);
  const qty=declaredAmount(record?.qty,3);
  return archivedCharge(record,details?.quantity===qty?details?.total??null:null,today);
}
export function historicalChargeSummary(rows:HistoricalCharge[]):{total:number|null,incomplete:boolean}{
  const known=rows.filter(r=>r.scopeQualified&&r.amount!==null).map(r=>r.amount!);
  const total=known.length?sumMoney(known):null;
  return {total,incomplete:!rows.length||total===null||rows.some(r=>r.incomplete)};
}
export function historicalCostYear(date:unknown,today=localCostToday()):string {
  return validCompletedCostDate(date,today)?date.slice(0,4):"Date non qualifiée";
}
