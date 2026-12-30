import { auditGeometry, strictNonnegative } from "./agro-qualification.ts";

export const ELEMENTS=["N","P","K","Ca","Mg","S"] as const;
export type Element=typeof ELEMENTS[number];
const CONTRIBS=["FERTILISANT","EAU","SOL","ORGANIQUE","RESERVE"] as const;
type Category=typeof CONTRIBS[number];
export type Bounds={low:number,high:number};
type EvidenceValue={value:number,unit:string,status:"VALIDE"|"INDICATIF"|"A_VERIFIER",sourceId:string};
type ReferenceNeed=EvidenceValue & {element:Element,basis:"ABSORPTION"|"EXPORTATION"|"ACCUMULATION_NETTE"|"BESOIN_ESTIME",referenceId:string};
type PhaseFraction={element:Element,start:number,end:number,sourceId:string,status:"VALIDE"|"A_VERIFIER",referenceId:string};
type PhaseContribution={element:Element,category:Category,low:number,high:number,status:"VALIDE"|"A_VERIFIER",sourceId:string,physicalFluxKey:string, coverage:"COMPLETE"|"PARTIELLE"};
type VerifiedPhase={code:string,observedStart:string,observedEnd:string,status:"OBSERVE_VALIDE"|"A_VERIFIER",sourceId:string,fractions:PhaseFraction[],contributions:PhaseContribution[]};
export type QualifiedNeedsData={
  parcelId:string,campaignYear:number,targetYield?:EvidenceValue,
  annualNeeds?:ReferenceNeed[], phases?:VerifiedPhase[],
  contextStatus?:"VALIDE"|"A_VERIFIER",contextSourceId?:string
};
/** Provider contract for an additive future Supabase repository; no live adapter used in P0. */
const phaseTemplates:Record<string,Array<[string,string]>>={
  olivier:[["OL1","Repos relatif / après récolte"],["OL2","Reprise — floraison"],["OL3","Nouaison — durcissement du noyau"],["OL4","Grossissement — accumulation d’huile / maturation"],["OL5","Récolte — post-récolte"]],
  pommier:[["PO1","Dormance / débourrement"],["PO2","Débourrement — floraison"],["PO3","Floraison — fin de croissance des pousses"],["PO4","Grossissement — maturation"],["PO5","Récolte"],["PO6","Post-récolte — dormance"]],
  nectarine:[["NE1","Dormance"],["NE2","Gonflement bourgeons / floraison"],["NE3","Nouaison / croissance I"],["NE4","Durcissement du noyau"],["NE5","Grossissement II/III — maturité"],["NE6","Récolte — post-récolte"]]
};
/** Unique calendrier canonique métier, partagé entre la vue et le moteur.
 * Ne jamais laisser un appelant réduire une campagne en omettant des phases.
 */
export function canonicalPhaseCodes(crop:string):readonly string[] {
  return Object.prototype.hasOwnProperty.call(phaseTemplates,crop) ? phaseTemplates[crop].map(([code])=>code) : [];
}
export type ParcelShape={id:string;name:string;type:string;info:Record<string,unknown>};
export function campaignBounds(crop:string,year:number) {
  if (!Number.isInteger(year) || year<1900 || year>2100) return null;
  if (crop==="olivier") return {start:`${year-1}-12-01`,end:`${year}-11-30`};
  if (crop==="nectarine"||crop==="pommier") return {start:`${year-1}-11-01`,end:`${year}-10-31`};
  return null;
}
function dateIso(value:unknown):string|null {
  if(typeof value!=="string")return null;
  let s=value.trim().slice(0,10);
  const fr=s.match(/^(\d\d)\/(\d\d)\/(\d{4})$/); if(fr)s=fr[3]+"-"+fr[2]+"-"+fr[1];
  if(!/^\d{4}-\d\d-\d\d$/.test(s))return null;
  const d=new Date(s+"T00:00:00Z");
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s?s:null;
}
export function archiveCount(records:readonly Record<string,unknown>[], bounds:{start:string,end:string}|null){
  if(!bounds)return {count:null,undated:records.length,status:"NON_APPLICABLE"};
  let count=0,undated=0;
  for(const r of records){const d=dateIso(r.date);
    if(!d){undated++;continue;}
    if(d>=bounds.start&&d<=bounds.end)count++;
  }
  // count is documents, never an estimate of quantity actually administered.
  return {count,undated,status:count?"DOCUMENTAIRE":"AUCUN_ENREGISTREMENT_VISIBLE"};
}
export function predictionCoverage(records:readonly {estimatedQty:unknown; status?:string; evidenceId?:string}[], surveyComplete:boolean) {
  if(!surveyComplete||records.length===0||records.some(r=>r.status!=="MESURE_VERIFIEE"||!r.evidenceId||strictNonnegative(r.estimatedQty)===null))
    return {qualifiedTotal:null,status:"A_COMPLETER"};
  return {qualifiedTotal:records.reduce((sum,r)=>sum+strictNonnegative(r.estimatedQty)!,0),status:"MESURE_QUALIFIEE"};
}
function value(v:EvidenceValue|undefined,unit:string) {
 return v?.status==="VALIDE"&&v.unit===unit&&!!v.sourceId&&strictNonnegative(v.value)!==null?v.value:null;
}
function amount(c:PhaseContribution):Bounds|null{
 if(c.status!=="VALIDE"||!c.sourceId||!c.physicalFluxKey||c.coverage!=="COMPLETE"||strictNonnegative(c.low)===null||strictNonnegative(c.high)===null||c.low>c.high)return null;
 return {low:c.low,high:c.high};
}
export function buildNeedsView(parcel:ParcelShape,year:number,element:Element,data?:QualifiedNeedsData) {
 const bounds=campaignBounds(parcel.type,year);
 const validData=!!data&&data.parcelId===parcel.id&&data.campaignYear===year&&bounds!==null;
 const d=validData?data:undefined;
 const contextOK=d?.contextStatus==="VALIDE"&&!!d.contextSourceId;
 const target=value(d?.targetYield,"t/ha");
 const matching=(d?.annualNeeds??[]).filter(n=>n.element===element&&n.basis==="ABSORPTION");
 const reference=matching.length===1?matching[0]:undefined;
 // A valid physiological reference alone is not site qualified.
 const need=target!==null&&target>0&&contextOK?value(reference,"kg élément/ha"):null;
 const rows=(phaseTemplates[parcel.type]??[]).map(([code,label])=>{
    const match=(d?.phases??[]).filter(p=>p.code===code);
    const p=match.length===1?match[0]:undefined;
    const start=dateIso(p?.observedStart),end=dateIso(p?.observedEnd);
    const observed=!!p&&p.status==="OBSERVE_VALIDE"&&!!p.sourceId&&!!start&&!!end&&start<=end&&!!bounds&&start>=bounds.start&&end<=bounds.end;
    const fractions=p?.fractions?.filter(f=>f.element===element)??[];
    const fr=fractions.length===1?fractions[0]:undefined;
    const phaseNeed=need!==null&&observed&&fr?.status==="VALIDE"&&!!fr.sourceId&&fr.referenceId===reference?.referenceId&&Number.isFinite(fr.start)&&Number.isFinite(fr.end)&&fr.start>=0&&fr.end>=fr.start&&fr.end<=1?need*(fr.end-fr.start):null;
    const contrib=Object.fromEntries(CONTRIBS.map(cat=>{
      const list=(p?.contributions??[]).filter(c=>c.category===cat&&c.element===element);
      return [cat,observed&&contextOK&&list.length===1?amount(list[0]):null];
    })) as Record<Category,Bounds|null>;
    const keys=(p?.contributions??[]).filter(c=>c.element===element).map(c=>c.physicalFluxKey);
    // P0 consumption/credits are deliberately conservative: different validated source keys per phase;
    // cross-phase allocation checks must be performed on the persistence layer before final approval.
    const noDuplicate=new Set(keys).size===keys.length;
    const allValues=CONTRIBS.map(cat=>contrib[cat]);
    const remaining=phaseNeed!==null&&contextOK&&noDuplicate&&allValues.every(v=>v!==null)?
       {low:Math.max(0,phaseNeed-allValues.reduce((s,v)=>s+v!.high,0)),high:Math.max(0,phaseNeed-allValues.reduce((s,v)=>s+v!.low,0))}:null;
    const surplus=phaseNeed!==null&&contextOK&&noDuplicate&&allValues.every(v=>v!==null)?
       {low:Math.max(0,allValues.reduce((s,v)=>s+v!.low,0)-phaseNeed),high:Math.max(0,allValues.reduce((s,v)=>s+v!.high,0)-phaseNeed)}:null;
    return {code,label,observedDates:observed?{start,end}:null,phaseNeed,fractionRange:fr?{start:fr.start,end:fr.end}:null,contrib,remaining,surplus,sourceIds:observed?[p!.sourceId,fr?.sourceId,...(p?.contributions??[]).map(c=>c.sourceId)].filter(Boolean):[],status:remaining===null?"PROVISOIRE_BLOQUE":"BILAN_CONDITIONNEL"};
 });
 // Duplicate physical source among phases invalidates display net globally till explicit allocation is reviewed.
 const keys=(d?.phases??[]).flatMap(p=>p.contributions.filter(c=>c.element===element).map(c=>c.physicalFluxKey));
 const crossPhaseUnsafe=new Set(keys).size!==keys.length;
 const observedRows=rows.filter(r=>r.observedDates);
 const phaseOverlap=observedRows.some((a,i)=>observedRows.slice(i+1).some(b=>a.observedDates!.start!<=b.observedDates!.end!&&b.observedDates!.start!<=a.observedDates!.end!));
 const validFractions=rows.map(r=>r.fractionRange).filter((f):f is {start:number,end:number}=>f!==null);
 const sortedFr=[...validFractions].sort((a,b)=>a.start-b.start||a.end-b.end);
 const fractionOverlap=sortedFr.some((f,i)=>i>0&&f.start<sortedFr[i-1].end-1e-9);
 const fractionSumOverflow=validFractions.reduce((s,f)=>s+(f.end-f.start),0)>1+1e-9;
 if(crossPhaseUnsafe||phaseOverlap||fractionOverlap||fractionSumOverflow){
   rows.forEach(row=>{row.remaining=null;row.surplus=null;if(fractionOverlap||fractionSumOverflow)row.phaseNeed=null;row.status="PROVISOIRE_BLOQUE"});
 }
 return {parcelId:parcel.id,year,element,bounds,eligible:bounds!==null,targetYield:target,annualNeed:need,annualSourceId:need===null?null:reference?.sourceId??null,
   geometry:auditGeometry(parcel.info,{irregularPlanting:parcel.type==="olivier"}), rows,
   status:bounds===null?"NON_APPLICABLE":rows.length>0&&rows.every(r=>r.remaining!==null)?"BILAN_CONDITIONNEL_A_VALIDER":"PROVISOIRE_BLOQUE",
   recommendation:null,
   reasons:[...(!bounds?["PARCELLE_NON_CULTIVEE_OU_CULTURE_NON_QUALIFIEE"]:[]),...(!target||!contextOK?["RENDEMENT_OU_CONTEXTE_NON_VALIDE"]:[]),
     ...(need===null?["REFERENCE_LOCALE_ABSORPTION_NON_VALIDEE"]:[]),...(crossPhaseUnsafe?["ALLOCATION_INTERPHASE_A_VALIDER"]:[]),...(phaseOverlap?["PHASES_CHEVAUCHEMENT"]:[]),
     ...(fractionOverlap||fractionSumOverflow?["FRACTIONS_PHASES_CHEVAUCHEMENT_OU_DEPASSEMENT"]:[])]};
}
