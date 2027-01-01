// Legacy oil ledger qualification, no reconstruction, no rounding of measured stock.
export type OliveStockRow = {
  id?: string; parcelId?:string; createdAt?:number; date?:string; recordType?:string; destination?:string;
  weightKg?:number; rawOliveSoldKg?:number; olivesTrituredKg?:number; triturationDate?:string;
  oilObtainedL?:number; millFeeLiters?:number; netOilRecoveredL?:number; millFeeType?:string; millFeeValue?:number;
  cuveInoxL?:number; bidons5LCount?:number; bouteilles1LCount?:number;
  transferFromCuveL?:number; addedBidons5L?:number; addedBouteilles1L?:number;
  oilFormat?:string; saleQty?:number; saleLiters?:number;
};
export const OIL_CUVE_CAPACITY_L=5000;
export function oliveAlgeriaToday(now:Date=new Date()):string{
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Algiers",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const val=(type:string)=>parts.find(p=>p.type===type)?.value??"";
  return `${val("year")}-${val("month")}-${val("day")}`;
}
export function explicitNonnegative(value:unknown):number|null {
  if(typeof value==="string"){
    const v=value.trim();
    if(!/^\d+(?:[.,]\d+)?$/.test(v))return null;
    value=Number(v.replace(",","."));
  }
  return typeof value==="number"&&Number.isFinite(value)&&value>=0?value:null;
}
export function optionalNonnegative(value:unknown):number|null{
  return typeof value==="string"&&value.trim()===""?0:explicitNonnegative(value);
}
export function countOrZero(value:unknown):number|null{
  const n=optionalNonnegative(value);
  return n!==null&&Number.isSafeInteger(n)?n:null;
}
export function validOilDate(value:unknown):value is string{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const d=new Date(value+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
const number=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value)&&value>=0;
const count=(value:unknown):value is number=>number(value)&&Number.isSafeInteger(value);
const EQ=(a:number,b:number)=>Math.abs(a-b)<=1e-9;
const exceeds=(a:number,b:number)=>a>b&&!EQ(a,b);
type Event={date:string; createdAt:number; cuve:number; bidons:number; bouteilles:number; gross:number; net:number; triturated:number; sold:number;};
export type OliveStock = {cuve:number;bidons:number;bouteilles:number;totalRemainingOilL:number;gross:number;net:number;triturated:number;sold:number;};
function eventFor(r:OliveStockRow):Event|null{
  if(!validOilDate(r.date)||!number(r.createdAt))return null;
  const e:Event={date:r.date,createdAt:r.createdAt,cuve:0,bidons:0,bouteilles:0,gross:0,net:0,triturated:0,sold:0};
  if(r.recordType==="olive_harvest"){
    const {weightKg:w,rawOliveSoldKg:s,olivesTrituredKg:t,oilObtainedL:g,millFeeLiters:f,netOilRecoveredL:n,cuveInoxL:c,bidons5LCount:b,bouteilles1LCount:o}=r;
    if(!number(w)||w<=0||!number(s)||!number(t)||exceeds(s+t,w)||!number(g)||!number(f)||!number(n)||!number(c)||!count(b)||!count(o))return null;
    if((t===0&&g!==0)||exceeds(f,g)||!EQ(n,g-f)||!EQ(c+5*b+o,n))return null;
    if(r.destination==="vente_brut"){
      if(!EQ(s,w)||t!==0||g!==0)return null;
    }else if(r.destination==="trituration"||r.destination==="mixte"){
      if(r.destination==="trituration"&&s!==0)return null;
      if(!number(r.millFeeValue))return null;
      const v=r.millFeeValue;
      if(r.millFeeType==="da_forfait"||r.millFeeType==="da_quintal"){if(f!==0)return null;}
      else if(r.millFeeType==="nature_liters"){if(!EQ(v,f))return null;}
      else if(r.millFeeType==="nature_percent"){if(v>100||!EQ(g*v/100,f))return null;}
      else return null;
      if(t<=0||!validOilDate(r.triturationDate)||r.triturationDate<r.date||r.triturationDate.slice(0,4)!==r.date.slice(0,4))return null;
      e.date=r.triturationDate;
    }else return null;
    return {...e,cuve:c,bidons:b,bouteilles:o,gross:g,net:n,triturated:t};
  }
  if(r.recordType==="olive_packaging"){
    const {transferFromCuveL:l,addedBidons5L:b,addedBouteilles1L:o}=r;
    if(!number(l)||l<=0||!count(b)||!count(o)||!EQ(l,5*b+o))return null;
    return {...e,cuve:-l,bidons:b,bouteilles:o};
  }
  if(r.recordType==="olive_sale"){
    const {saleQty:q,saleLiters:l,oilFormat:f}=r;
    if(!number(q)||q<=0||!number(l)||l<=0)return null;
    if(f==="vrac"&&EQ(q,l))return {...e,cuve:-l,sold:l};
    if(f==="bidon_5l"&&count(q)&&EQ(q*5,l))return {...e,bidons:-q,sold:l};
    if(f==="bouteille_1l"&&count(q)&&EQ(q,l))return {...e,bouteilles:-q,sold:l};
  }
  return null;
}
export const isOliveStockRowQualified=(r:OliveStockRow,asOf=oliveAlgeriaToday())=>{const e=eventFor(r);return e!==null&&r.date!<=asOf&&e.date<=asOf;};
export function qualifyOliveStock(rows:readonly OliveStockRow[],year:string,asOf:string=oliveAlgeriaToday()):OliveStock|null{
  if(rows.some(r=>!validOilDate(r.date)||!["p1","p2","p3","p4"].includes(String(r.parcelId||"").toLowerCase())))return null;
  if(!validOilDate(asOf)||year!=="all"&&!/^\d{4}$/.test(year))return null;
  if(year!=="all"&&year>asOf.slice(0,4))return null;
  // Prior physical inventory must be demonstrably zero before treating a later year
  // as a new opening. No auto-transfer, no inferred opening balance.
  const filtered=rows.filter(r=>year==="all"||r.date!.slice(0,4)<=year);
  const keys=new Set<string>();
  const years=new Map<string,Event[]>();
  for(const r of filtered){
    if(typeof r.id!=="string"||!r.id||keys.has(r.id))return null;keys.add(r.id);
    const e=eventFor(r);if(!e||r.date!>asOf||e.date>asOf)return null;
    const y=e.date.slice(0,4);const events=years.get(y)||[];events.push(e);years.set(y,events);
  }
  const sum:OliveStock={cuve:0,bidons:0,bouteilles:0,totalRemainingOilL:0,gross:0,net:0,triturated:0,sold:0};
  // Preserve existing calendar-year separation. No inferred carry-over/opening stock.
  for(const [eventYear,events] of [...years.entries()].sort(([a],[b])=>a.localeCompare(b))){
    events.sort((a,b)=>a.date.localeCompare(b.date)||a.createdAt-b.createdAt);
    let c=0,b=0,o=0,prev:Event|undefined;
    for(const e of events){
      if(prev&&prev.date===e.date&&prev.createdAt===e.createdAt)return null;
      prev=e;c+=e.cuve;b+=e.bidons;o+=e.bouteilles;
      if(exceeds(0,c)||b<0||o<0||exceeds(c,OIL_CUVE_CAPACITY_L))return null;
      if(year==="all"||eventYear===year){sum.gross+=e.gross;sum.net+=e.net;sum.triturated+=e.triturated;sum.sold+=e.sold;}
    }
    // Only suppress IEEE754 rounding dust, never a material deficit.
    if(eventYear<year&&year!=="all"){
      if(!EQ(c,0)||b!==0||o!==0)return null;
    }else if(year==="all" && eventYear<asOf.slice(0,4)){
      // All-years is not a proof of physical current stock; even an earlier nonzero end
      // cannot be combined with later inventory without explicit reconciliation.
      if(!EQ(c,0)||b!==0||o!==0)return null;
    }
    if(year==="all"||eventYear===year){sum.cuve+=EQ(c,0)?0:c;sum.bidons+=b;sum.bouteilles+=o;}
  }
  sum.totalRemainingOilL=sum.cuve+sum.bidons*5+sum.bouteilles;
  return Object.values(sum).every(Number.isFinite)?sum:null;
}
export function prospectiveOliveStock(rows:readonly OliveStockRow[],year:string,parcelId:string,editId:string|null,next?:OliveStockRow,asOf:string=oliveAlgeriaToday()):OliveStock|null{
  if(year==="all"||!/^\d{4}$/.test(year)||!["p1","p2","p3","p4"].includes(parcelId.toLowerCase()))return null;
  if(next&&(!validOilDate(next.date)||next.date>asOf||next.date.slice(0,4)!==year))return null;
  const validateCandidate=(candidate:OliveStockRow[])=>{
    const qualified=qualifyOliveStock(candidate,year,asOf);
    if(!qualified)return null;
    // Editing an old year must not invalidate a currently recorded later year's opening.
    const later=new Set(candidate.flatMap(r=>validOilDate(r.date)&&r.date.slice(0,4)>year?[r.date.slice(0,4)]:[]));
    for(const y of later)if(!qualifyOliveStock(candidate,y,asOf))return null;
    return qualified;
  };
  if(editId){
    const matches=rows.filter(r=>r.id===editId);
    if(matches.length!==1||matches[0].parcelId!==parcelId||!validOilDate(matches[0].date)||matches[0].date.slice(0,4)!==year)return null;
    if(!next&&!qualifyOliveStock(rows,year,asOf))return null; // deletion must not erase unknown provenance
    return validateCandidate(rows.flatMap(r=>r.id!==editId?[r]:next?[{...r,...next,id:r.id,createdAt:r.createdAt}]:[]));
  }
  if(!next)return null;
  return validateCandidate([...rows,{...next,id:"__new_olive_candidate__",parcelId,createdAt:Date.now()}]);
}
