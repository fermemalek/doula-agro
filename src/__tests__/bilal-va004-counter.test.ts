import { describe,expect,it } from "vitest";
import { acquisitionReview, convertElementMass, externalReferenceOnly, grossWaterKgHa, knownParcel, PARCEL_CONTEXT, phaseNeedsFromCumulative, soilStockKgHa, validAssimilableInterval } from "../lib/va-besoins-004";
import { buildNeedsView, campaignBounds } from "../lib/needs-view";
import { computePhaseAndAnnualBooks } from "../lib/needs-phase-ledger";
import { editPhaseObservation, observationScopeKey, qualificationKey, phaseProvenanceValid, type ProofScope, type PhaseObservation, type PhaseNeedProvenance } from "../lib/va-phase-evidence";
import { draftKey,foreignObservationProofs,loadNeedsDraft,saveNeedsDraft,type ParcelNeedsDraft,type DraftBookBContribution } from "../lib/needs-draft-store";
const scope:ProofScope={parcelId:"p1",sectorId:"S1",campaignYear:2027,cropType:"olivier",cultivar:"FICTIF",rootstock:"FICTIF",areaHa:2,liveTrees:282,targetYield:5,unitSource:"SYNTH",contextValidated:true,acquisitionQualified:true,acquisitionEvidenceKey:"SYNTH-ACQ",element:"K",annualRef:"REF-LOCAL-FICTIVE-v1",annualNeed:100};
const obs=(phaseCode:string,date:string,proofRef:string):PhaseObservation=>({phaseCode,date,proofRef,bbch:"",scopeKey:observationScopeKey(scope),revision:1});
const observations={OL1:obs("OL1","2027-01-01","OBS-1"),OL2:obs("OL2","2027-03-01","OBS-2")};
const prov=(phaseCode:keyof typeof observations,phaseNeedKgPerHa:number):PhaseNeedProvenance=>({sourceRef:"SOURCE-"+phaseCode,referenceId:scope.annualRef,observedStageValidated:true,phaseCode,qualificationKey:qualificationKey(scope),observationRevision:1,observationDate:observations[phaseCode].date,observationProofRef:observations[phaseCode].proofRef,phaseNeedKgPerHa});
const contribution=(p:string,t:DraftBookBContribution["sourceType"],low:number,high:number):DraftBookBContribution=>({key:p+t,phaseCode:p,sourceType:t,label:t,unit:"kg élément/ha",grossValue:high,low,high,qualified:true,proofRef:"PR-"+p+t,dateOrLot:"LOT-"+p+t,physicalFluxId:"FLUX-"+p+t,unitScopeKey:observationScopeKey(scope),element:"K",executionStatus:low===0&&high===0?"ABSENCE_ATTESTEE":t==="fertilisant"||t==="organique"?"EXECUTE_VERIFIE":"MESURE_VERIFIEE",zeroJustification:low===0&&high===0?"absence mesurée (fictif)":undefined});
const base={annualNeedKgPerHa:100,annualNeedReferenceId:scope.annualRef,proofScope:scope,phaseNeeds:{OL1:40,OL2:60,OL3:0,OL4:0,OL5:0},phaseNeedProvenance:{OL1:prov("OL1",40),OL2:prov("OL2",60)},phaseObservations:observations,expectedPhaseCodes:["OL1","OL2","OL3","OL4","OL5"],blockedByConflict:false,requiredSources:["eau","sol","fertilisant","organique"],justifiedZeroPhaseNeeds:Object.fromEntries(["OL3","OL4","OL5"].map(p=>[p,{phaseCode:p,justification:"zéro fictif documenté",sourceRef:"SRC-"+p,qualificationKey:qualificationKey(scope),zeroOfferRef:"OFFER-ABS-"+p}])),entries:[contribution("OL1","eau",2,4),contribution("OL1","sol",3,6),contribution("OL1","fertilisant",5,10),contribution("OL1","organique",0,0),contribution("OL2","eau",10,12),contribution("OL2","sol",10,13),contribution("OL2","fertilisant",20,25),contribution("OL2","organique",0,0)]};

describe("Contre-recette Bilal indépendante",()=>{
 it("preuve OL1 jointe à OL2 doit être refusée",()=>{
  expect(computePhaseAndAnnualBooks({...base,phaseNeedProvenance:{...base.phaseNeedProvenance,OL2:base.phaseNeedProvenance.OL1}}).provenanceQualified).toBe(false);
 });
 it("retrait puis restauration du texte invalide ancienne révision",()=>{
  const changed=editPhaseObservation(editPhaseObservation(observations,"OL1",{proofRef:""},scope),"OL1",{proofRef:"OBS-1"},scope);
  expect(computePhaseAndAnnualBooks({...base,phaseObservations:changed}).provenanceQualified).toBe(false);
 });
 it("une contribution zéro d'une autre parcelle ne doit pas être qualifiée",()=>{
  const x={...contribution("OL3","eau",0,0),unitScopeKey:observationScopeKey({...scope,parcelId:"p2"})};
  const out=computePhaseAndAnnualBooks({...base,entries:[...base.entries,x]});
  console.log("ZERO_WRONG_SCOPE",out.status,out.provenanceQualified,out.phaseResults.OL3);
  expect(out.provenanceQualified).toBe(false);
 });
 it("appel moteur avec calendrier volontairement incomplet ne doit pas qualifier une année",()=>{
  const out=computePhaseAndAnnualBooks({...base,expectedPhaseCodes:["OL1","OL2"],phaseNeeds:{OL1:40,OL2:60},justifiedZeroPhaseNeeds:{}});
  console.log("TRUNCATED_CALENDAR",out.status,out.provenanceQualified);
  expect(out.provenanceQualified).toBe(false);
 });
 it("sans source organique explicite le moteur ne doit pas qualifier même si les sources par défaut sont utilisées",()=>{
  const {requiredSources,...args}=base;
  const out=computePhaseAndAnnualBooks({...args,entries:base.entries.filter(e=>e.sourceType!=="organique")});
  console.log("DEFAULT_WITHOUT_ORGANIC",out.status,out.provenanceQualified);
  expect(out.provenanceQualified).toBe(false);
 });
});
