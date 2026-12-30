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
describe("VA-BESOINS-004 preuves et contrat scientifique",()=>{
 it("12 parcelles, 8 actives, 17 phases distinctes, réservées sans besoin",()=>{
   expect(PARCEL_CONTEXT.length).toBe(12);
   expect(PARCEL_CONTEXT.filter(p=>knownParcel(p[1],p[2])).length).toBe(8);
   const phases=["olivier","nectarine","pommier"].flatMap(c=>buildNeedsView({id:"SYNTH",name:"SYNTH",type:c,info:{}},2027,"N").rows.map(r=>r.code));
   expect(phases.length).toBe(17);expect(new Set(phases).size).toBe(17);
   for(const p of PARCEL_CONTEXT.slice(8)){const v=buildNeedsView({id:p[1],name:p[0],type:p[2],info:{}},2027,"K");expect(v.eligible).toBe(false);expect(v.annualNeed).toBeNull();expect(v.rows).toHaveLength(0);}
   expect(campaignBounds("olivier",2027)).toEqual({start:"2026-12-01",end:"2027-11-30"});
 });
 it("bilan positif fictif A 100 B 50..70 reste 30..50, sources explicites",()=>{
   const r=computePhaseAndAnnualBooks(base);
   expect(r.status).toBe("BILAN_QUALIFIE");expect(r.remainingInterval).toEqual({low:30,high:50});
 });
 it("V2 : calendrier canonique dérivé si l’appelant omet le calendrier et les sources",()=>{
   const {expectedPhaseCodes,requiredSources,...args}=base;
   const out=computePhaseAndAnnualBooks(args);
   expect(out.status).toBe("BILAN_QUALIFIE");
   expect(Object.keys(out.phaseResults)).toEqual(["OL1","OL2","OL3","OL4","OL5"]);
   expect(out.remainingInterval).toEqual({low:30,high:50});
 });
 it("V2 listes explicites vides, réduites, réordonnées, dupliquées et omission de phase bloquent",()=>{
   for(const codes of [[],["OL1","OL2"],["OL1","OL2","OL2","OL4","OL5"],["OL2","OL1","OL3","OL4","OL5"]]){
     const out=computePhaseAndAnnualBooks({...base,expectedPhaseCodes:codes});
     expect(out.status).toBe("INCONNU_BLOQUE");
     expect(out.diagnostic).toBe("CALENDRIER_CANONIQUE_NON_RESPECTE");
   }
   const {expectedPhaseCodes,...args}=base;
   expect(computePhaseAndAnnualBooks({...args,phaseNeeds:{OL1:40,OL2:60}}).remainingInterval).toBeNull();
 });
 it("V2 aucune réduction de couverture organique, même sans ou avec une liste vide",()=>{
   const entries=base.entries.filter(e=>e.sourceType!=="organique");
   for(const requiredSources of [undefined,[],["eau","sol","fertilisant"],["fertilisant"]]){
     const out=computePhaseAndAnnualBooks({...base,entries,requiredSources});
     expect(out.status).toBe("INCONNU_BLOQUE");expect(out.remainingInterval).toBeNull();
   }
 });
 it("V2 une source zéro liée à un autre secteur/élément bloque toute la campagne",()=>{
   const z=contribution("OL3","eau",0,0);
   for(const entry of [{...z,unitScopeKey:observationScopeKey({...scope,parcelId:"p2"})},{...z,element:"N" as const}]){
     const o=computePhaseAndAnnualBooks({...base,entries:[...base.entries,entry]});
     expect(o.diagnostic).toBe("SOURCE_HORS_CONTEXTE_UNITE_ELEMENT");expect(o.provenanceQualified).toBe(false);
   }
 });
 it("V2 zéro sans portée ou statut ne peut être qualifié ; zéro avec preuve correcte reste admissible",()=>{
   const z=contribution("OL3","eau",0,0);
   for(const entry of [{...z,unitScopeKey:undefined},{...z,executionStatus:undefined},{...z,physicalFluxId:undefined}]){
     expect(computePhaseAndAnnualBooks({...base,entries:[...base.entries,entry]}).provenanceQualified).toBe(false);
   }
   expect(computePhaseAndAnnualBooks({...base,entries:[...base.entries,z]}).status).toBe("BILAN_QUALIFIE");
 });
 it("V2 zéro brut attesté seulement si absence réelle, non pas masse positive / preuve inadaptée",()=>{
   const z=contribution("OL3","eau",0,0);
   for(const entry of [{...z,executionStatus:"MESURE_VERIFIEE" as const},{...z,grossValue:1},{...z,executionStatus:"PRESCRIT" as const},{...z,isInternalRemobilization:true}]){
     expect(computePhaseAndAnnualBooks({...base,entries:[...base.entries,entry]}).provenanceQualified).toBe(false);
   }
 });
 it("une preuve OL1 ne peut qualifier OL2",()=>{
   const r=computePhaseAndAnnualBooks({...base,phaseNeedProvenance:{...base.phaseNeedProvenance,OL2:base.phaseNeedProvenance.OL1}});
   expect(r.status).toBe("SIMULATION_MANUELLE");expect(r.phaseResults.OL2.provenanceQualified).toBe(false);
 });
 it("référence d'observation dupliquée dans deux phases, même date ou différente : invalide",()=>{
   const r=computePhaseAndAnnualBooks({...base,phaseObservations:{...observations,OL2:{...observations.OL2,proofRef:" obs-1 "}}});
   expect(r.provenanceQualified).toBe(false);
 });
 it("retrait, modification, puis texte remis : révision invalide jusqu'à nouvelle attestation",()=>{
   let changed=editPhaseObservation(observations,"OL1",{proofRef:""},scope);
   expect(computePhaseAndAnnualBooks({...base,phaseObservations:changed}).status).toBe("SIMULATION_MANUELLE");
   changed=editPhaseObservation(changed,"OL1",{proofRef:"OBS-1"},scope);
   expect(changed.OL1.revision).toBe(3);expect(phaseProvenanceValid(base.phaseNeedProvenance.OL1,"OL1",scope,changed,40)).toBe(false);
 });
 it.each([{parcelId:"p2"},{sectorId:"S2"},{campaignYear:2028},{element:"N" as const},{annualRef:"REF-v2"},{areaHa:3},{targetYield:7}])("copie dans un autre contexte invalide (%j)",patch=>{
   expect(computePhaseAndAnnualBooks({...base,proofScope:{...scope,...patch}}).provenanceQualified).toBe(false);
 });
 it("phase need changed while annual total unchanged invalidates proof",()=>{
   expect(computePhaseAndAnnualBooks({...base,phaseNeeds:{...base.phaseNeeds,OL1:35,OL2:65}}).provenanceQualified).toBe(false);
 });
 it("date hors campagne ou impossible invalide",()=>{
   for(const date of ["2028-01-01","2027-02-30"]){const v={...observations,OL1:{...observations.OL1,date}};expect(computePhaseAndAnnualBooks({...base,phaseObservations:v}).provenanceQualified).toBe(false);}
 });
 it("doublon de preuve dans autre brouillon interdit, même saisi manuellement",()=>{
   expect(computePhaseAndAnnualBooks({...base,foreignProofRefs:["OBS-1"]}).provenanceQualified).toBe(false);
   const store=new Map<string,string>();
   const storage={getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v),get length(){return store.size},key:(i:number)=>[...store.keys()][i]??null};
   const draft={parcelId:"p1",campaignYear:2027,sectorId:"S1",updatedAt:"2027-01-01T00:00:00Z",validatedAreaHa:null,liveTreesCount:null,targetYieldTHa:null,annualNeedKgElementPerHa:{},contextNote:"",contextValidated:false,sourceRef:"",phaseObservations:observations} as ParcelNeedsDraft;
   saveNeedsDraft(draft,storage);
   expect(foreignObservationProofs("p2",2027,"S1",storage).refs).toContain("obs-1");
   expect(foreignObservationProofs("p1",2027,"S1",storage).refs).toEqual([]);
   storage.setItem(draftKey("p2",2027,"S2"),JSON.stringify(draft));
   expect(loadNeedsDraft("p2",2027,storage,"S2")).toBeNull();
 });
 it("source manquante organique, besoin inconnu et preuve historique prescrite restent bloqués",()=>{
   expect(computePhaseAndAnnualBooks({...base,entries:base.entries.filter(e=>e.sourceType!=="organique")}).remainingInterval).toBeNull();
   expect(computePhaseAndAnnualBooks({...base,annualNeedKgPerHa:null}).remainingInterval).toBeNull();
   expect(computePhaseAndAnnualBooks({...base,entries:base.entries.map(e=>e.sourceType==="fertilisant"?{...e,executionStatus:"PRESCRIT" as const}:e)}).remainingInterval).toBeNull();
 });
 it("zéro besoin sans preuve d’absence de toute offre n’est pas un bilan qualifié",()=>{
   const j={...base.justifiedZeroPhaseNeeds,OL3:{...base.justifiedZeroPhaseNeeds.OL3,zeroOfferRef:""}};
   expect(computePhaseAndAnnualBooks({...base,justifiedZeroPhaseNeeds:j}).provenanceQualified).toBe(false);
 });
 it("flux physique déjà attribué à un autre contexte bloque",()=>{
   expect(computePhaseAndAnnualBooks({...base,foreignFluxIds:[base.entries[0].physicalFluxId!]}).remainingInterval).toBeNull();
 });
 it("acquisition inconnue ou stress : nécessité d'un diagnostic, pas de qualification",()=>{
   expect(computePhaseAndAnnualBooks({...base,proofScope:{...scope,acquisitionQualified:false}}).provenanceQualified).toBe(false);
 });
 it("doublon physique même avec preuves/labels différents bloque",()=>{
   const x={...base.entries[0],key:"NEW",proofRef:"NEW",dateOrLot:"NEW"};
   expect(computePhaseAndAnnualBooks({...base,entries:[...base.entries,x]}).diagnostic).toBe("DOUBLON_CONTRIBUTION_PHYSIQUE");
 });
 it("remobilisation interne non déduite deux fois",()=>{
   expect(computePhaseAndAnnualBooks({...base,entries:base.entries.map((e,i)=>i===0?{...e,isInternalRemobilization:true}:e)}).remainingInterval).toBeNull();
 });
 it("aucune promotion d'une référence Haifa brute en absorption locale",()=>{
   expect(externalReferenceOnly("HL-P1")).toBe(true);
   expect(computePhaseAndAnnualBooks({...base,annualNeedReferenceId:"HL-P1",proofScope:{...scope,annualRef:"HL-P1"}}).provenanceQualified).toBe(false);
 });
 it("calculs C8/C9 : fractions, élément/oxyde, eau et stock brut sans crédit",()=>{
   expect(convertElementMass(120.5,"K2O","K").value).toBeCloseTo(100);
   expect(convertElementMass(62,"NO3","N").value).toBeCloseTo(14.01);
   expect(convertElementMass(62,"NO3","K").value).toBeNull();
   const water={concentrationMgL:80,volumeM3:1000,surfaceHa:2,form:"Ca" as const,element:"Ca" as const,sampleRef:"LAB-SYNTH",meterRef:"METER-SYNTH",waterUntreated:true};
   expect(grossWaterKgHa(water).value).toBe(40);expect(grossWaterKgHa({...water,volumeM3:null}).value).toBeNull();expect(grossWaterKgHa({...water,waterUntreated:false}).value).toBeNull();
   const stock=soilStockKgHa({mgKg:180,bulkDensityTM3:1.4,depthM:.30,methodRef:"SYNTH-METHODE",form:"K",element:"K"});
   expect(stock.value).toBeCloseTo(756);expect(stock.creditAdmissible).toBe(false);
   const f=[{code:"OL1",start:0,end:.6,sourceRef:"CURVE-SYNTH",denominator:"ABSORPTION_EXTERNE_ARBRE" as const},{code:"OL2",start:.6,end:1,sourceRef:"CURVE-SYNTH",denominator:"ABSORPTION_EXTERNE_ARBRE" as const}];
   expect(phaseNeedsFromCumulative(100,["OL1","OL2"],f).needs).toEqual({OL1:60,OL2:40});
   expect(phaseNeedsFromCumulative(100,["OL1","OL2"],[{...f[0],denominator:"FRUIT"},f[1]]).needs).toBeNull();
   expect(phaseNeedsFromCumulative(100,["OL1","OL2"],[f[0],{...f[1],start:0}]).needs).toBeNull();
   expect(validAssimilableInterval(10,{low:3,high:12})).toBe(false);
 });
 it("capacité d'acquisition est séparée, aucune règle de dosage",()=>{
  const d=acquisitionReview({rootObservationRef:"RACINES-SYNTH"});expect(d.status).toBe("INCONNU");expect(d.acquisitionCoefficient).toBeNull();expect(d.prescription).toBeNull();
 });
});
