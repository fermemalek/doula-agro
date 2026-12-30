/** Contrat scientifique VA-BESOINS-004 — indépendant du stockage et de Supabase.
 * Utiliser uniquement des observations locales contextualisées, jamais de dose
 * automatique. Références pédagogiques : C8 conception I, C9 conception II,
 * C10 06:49–07:18 et CH1-C13 51:01–54:01.
 */
import type { Element } from "./needs-view";
import { EXTERNAL_NEEDS_LIBRARY } from "./needs-references";
import type { Interval } from "./va-strategy-engine";

export const PARCEL_CONTEXT = [
  ["P1","p1","olivier","Chemlel"],["P2","p2","olivier","Chemlel / Ferkani"],
  ["P3","p3","olivier","Chemlel"],["P4","p4","olivier","Chemlel / Ferkani"],
  ["P5","nablara","nectarine","Nablara / GF677"],["P6","redix25","nectarine","Redix25 / Garnem"],
  ["P7","pommier1","pommier","Gala One / M9 + pollinisateurs"],["P8","pommier2","pommier","Gala One / M9 + pollinisateurs"],
  ["P9","p9","vide","Réservée"],["P10","p10","vide","Réservée"],["P11","p11","vide","Réservée"],["P12","p12","vide","Réservée"],
] as const;
export function knownParcel(id:string,crop:string):boolean {
  return PARCEL_CONTEXT.some(p=>p[1]===id&&p[2]===crop&&crop!=="vide");
}
export function externalReferenceOnly(refId:string):boolean {
  const normalized=refId.trim().toLowerCase();
  return EXTERNAL_NEEDS_LIBRARY.some(x=>[x.id,x.sourceId,x.url].some(v=>v.trim().toLowerCase()===normalized));
}
export type Form = Element | "P2O5" | "K2O" | "CaO" | "MgO" | "NO3" | "NH4" | "SO4";
const factor:Record<Form,{element:Element;multiplier:number}>={
  N:{element:"N",multiplier:1},P:{element:"P",multiplier:1},K:{element:"K",multiplier:1},
  Ca:{element:"Ca",multiplier:1},Mg:{element:"Mg",multiplier:1},S:{element:"S",multiplier:1},
  P2O5:{element:"P",multiplier:1/2.291},K2O:{element:"K",multiplier:1/1.205},
  CaO:{element:"Ca",multiplier:1/1.399},MgO:{element:"Mg",multiplier:1/1.658},
  NO3:{element:"N",multiplier:14.01/62},NH4:{element:"N",multiplier:14.01/18.04},
  SO4:{element:"S",multiplier:32.06/96.06},
};
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const nonnegative=(v:unknown):v is number=>finite(v)&&v>=0;
const positive=(v:unknown):v is number=>finite(v)&&v>0;
const info=(value:number|null,element:Element|null,reason:string)=>({value,element,reason,creditAdmissible:false as const});
export function convertElementMass(value:unknown,form:Form,element:Element) {
  const f=factor[form];
  if(!f||f.element!==element||!nonnegative(value))return info(null,element,"FORME_OU_MASSE_INCOMPATIBLE");
  return info(value*f.multiplier,element,"MASSE_BRUTE_ELEMENTAIRE");
}
/** Volume réel sur secteur/phase; convertir mg/L en kg total puis /ha.
 * NO3-N et SO4-S doivent être transmis comme N et S, pas comme ions. */
export function grossWaterKgHa(args:{concentrationMgL:number|null;volumeM3:number|null;surfaceHa:number|null;form:Form;element:Element;sampleRef:string;meterRef:string;waterUntreated:boolean}) {
  if(!args.sampleRef?.trim()||!args.meterRef?.trim()||!args.waterUntreated||
    !nonnegative(args.volumeM3)||!positive(args.surfaceHa)||!nonnegative(args.concentrationMgL))
    return info(null,args.element,"EAU_SOURCE_VOLUME_OU_BASE_INCONNUE");
  return convertElementMass(args.concentrationMgL*args.volumeM3/1000/args.surfaceHa,args.form,args.element);
}
/** Stock théorique de la couche, jamais assimilable par simple soustraction. */
export function soilStockKgHa(args:{mgKg:number|null;bulkDensityTM3:number|null;depthM:number|null;methodRef:string;form:Form;element:Element}){
  if(!nonnegative(args.mgKg)||!positive(args.bulkDensityTM3)||!positive(args.depthM)||!args.methodRef?.trim())
    return info(null,args.element,"MASSE_SOL_OU_METHODE_INCONNUE");
  const converted=convertElementMass(args.mgKg*10_000*args.depthM*args.bulkDensityTM3*1000/1_000_000,args.form,args.element);
  return {...converted,reason:converted.value===null?converted.reason:"STOCK_ANALYTIQUE_NON_ASSIMILABLE_PAR_DEFAUT"};
}
export type Fraction = {code:string;start:number;end:number;sourceRef:string;denominator:"ABSORPTION_EXTERNE_ARBRE"|"FRUIT"|"EXPORT"|"APPORT"};
/** Differentiation cumulative : calendrier complet, contigu, même flux.
 * Une série incomplète reste inconnue plutôt que normalisée. */
export function phaseNeedsFromCumulative(annual:unknown,expected:readonly string[],fractions:readonly Fraction[]) {
  if(!positive(annual)||!expected.length||new Set(expected).size!==expected.length||fractions.length!==expected.length)
    return {needs:null,reason:"CALENDRIER_OU_BESOIN_INCOMPLET"};
  const needs:Record<string,number>={};
  let prev=0;
  for(let i=0;i<expected.length;i++){
    const f=fractions[i];
    if(!f||f.code!==expected[i]||!f.sourceRef?.trim()||f.denominator!=="ABSORPTION_EXTERNE_ARBRE"||
      !nonnegative(f.start)||!nonnegative(f.end)||Math.abs(f.start-prev)>1e-9||f.end<f.start||f.end>1)
      return {needs:null,reason:"FRACTION_HORS_FLUX_OU_NON_CONTIGUE"};
    needs[f.code]=annual*(f.end-f.start);
    prev=f.end;
  }
  return Math.abs(prev-1)<=1e-9?{needs,reason:"VENTILATION_DOCUMENTEE"}:{needs:null,reason:"FIN_CAMPAGNE_INCOMPLETE"};
}
/** La capacité à acquérir est un diagnostic distinct des kg apportés ;
 * jamais transformer pH / observation foliaire seuls en dose. */
export function acquisitionReview(args:{rootObservationRef?:string;waterObservationRef?:string;labRef?:string;climateRef?:string;leafRef?:string;stressObserved?:boolean}){
  const missing=[["racines",args.rootObservationRef],["humidité/irrigation",args.waterObservationRef],["sol/labo",args.labRef],["climat",args.climateRef],["feuille",args.leafRef]].filter(([,v])=>!v?.trim()).map(([k])=>k);
  return {status:missing.length?"INCONNU":args.stressObserved?"STRESS_A_EXAMINER":"DONNEES_A_INTERPRETER",missing,
    acquisitionCoefficient:null,prescription:null};
}
export function validAssimilableInterval(gross:unknown,range:Interval|null):boolean {
  return nonnegative(gross)&&Boolean(range&&nonnegative(range.low)&&nonnegative(range.high)&&range.low<=range.high&&range.high<=gross);
}
