import { useEffect, useMemo, useState } from "react";
import { useModuleRecords } from "@/lib/modules-store";
import type { Parcel } from "@/data/parcels";
import { buildNeedsView, archiveCount, ELEMENTS, type Element, type Bounds } from "@/lib/needs-view";
import { useTranslation } from "@/lib/i18n";
import { Link } from "@/lib/router-compat";
import { referencesFor } from "@/lib/needs-references";
import {
  buildNeedsOfflineExport,
  foreignObservationProofs,
  draftToQualifiedNeedsData,
  loadNeedsDraft,
  saveNeedsDraft,
  type DraftBookBContribution,
  type ParcelNeedsDraft,
} from "@/lib/needs-draft-store";
import {
  blendWaterSources,
  computeCandidateDensities,
  computeFourBooksBalance,
  computeTargetKgPerTree,
  computeWaterSAR,
  evaluateChemistryAndStress,
  evaluateCompostContribution,
  invalidateApprovalOnUnitChange,
  isValidCalendarDateIso,
  listMissingProofs,
  validateLabSample,
  type UnitDecision,
} from "@/lib/va-strategy-engine";
import {
  classifyUsdaSoilPh,
  evaluateBbchContext,
  evaluateFaoWaterQuality,
  type CropScale,
  type IrrigationMode,
} from "@/lib/va-r001-catalog";
import {
  buildSafePrefillFromExisting,
  extractExistingSoilRecords,
  extractExistingWaterRecords,
  summarizeExistingInputs,
} from "@/lib/needs-existing-records";
import { editPhaseObservation, normalizePhase, observationValid, qualificationKey, observationScopeKey, validScope, type PhaseNeedProvenance, type ZeroPhaseJustification, type PhaseObservation, type ProofScope } from "@/lib/va-phase-evidence";
import { computePhaseAndAnnualBooks, validateBookBEntry } from "@/lib/needs-phase-ledger";
import { acquisitionReview } from "@/lib/va-besoins-004";
import { EAU_DEFAULT, SOL_PAR_PARCELLE } from "@/data/analyses";

type TargetTab = "info" | "plan" | "prevision" | "analyses" | "amendement" | "fertilisation" | "irrigation" | "pulverisation";
type Props = { parcel: Parcel; canEdit: boolean; onNavigate: (tab:TargetTab)=>void };
const labels = {FERTILISANT:"Réalisé qualifié",EAU:"Eau effective",SOL:"Sol accessible",ORGANIQUE:"Organique effectif",RESERVE:"Réserve remobilisée"};
function text(v:unknown){return typeof v==="number"?v.toLocaleString("fr-FR",{maximumFractionDigits:3}):"À compléter";}
function interval(v:Bounds|null){return v===null?"À compléter":v.low===v.high?text(v.low):text(v.low)+" – "+text(v.high);}
function parseNullableNumber(raw:string):number|null{
  const trimmed=raw.trim().replace(",",".");
  if(!trimmed)return null;
  const n=Number(trimmed);
  return Number.isFinite(n)&&n>=0?n:null;
}

export function BesoinsModule({parcel,canEdit,onNavigate}:Props) {
  const {lang}=useTranslation();
  const isAr=lang==="ar";
  const fert=useModuleRecords<Record<string,unknown>>(parcel.id,"fertilisation");
  const pulv=useModuleRecords<Record<string,unknown>>(parcel.id,"pulverisation");
  const water=useModuleRecords<Record<string,unknown>>(parcel.id,"irrigation");
  const soil=useModuleRecords<Record<string,unknown>>(parcel.id,"analyse-sol");
  const waterLab=useModuleRecords<Record<string,unknown>>(parcel.id,"analyse-eau");
  const organic=useModuleRecords<Record<string,unknown>>(parcel.id,"amendement");
  const [year,setYear]=useState(new Date().getFullYear());
  const [element,setElement]=useState<Element>("K");
  const [sectorInput,setSectorInput]=useState<string>("S1");

  const [draft,setDraft]=useState<ParcelNeedsDraft|null>(()=>loadNeedsDraft(parcel.id,new Date().getFullYear(),undefined,"S1"));
  // Étape 1 : Fiche parcelle & secteur
  const [cultivarInput,setCultivarInput]=useState<string>("");
  const [rootstockInput,setRootstockInput]=useState<string>("");
  const [areaInput,setAreaInput]=useState<string>("");
  const [treesInput,setTreesInput]=useState<string>("");
  const [yieldInput,setYieldInput]=useState<string>("");
  const [needInput,setNeedInput]=useState<string>("");
  const [annualNeedRefInput,setAnnualNeedRefInput]=useState<string>("");
  const [sourceInput,setSourceInput]=useState<string>("");
  const [contextValidated,setContextValidated]=useState<boolean>(false);
  // Étape 2 : Observation stade & stress
  const [stageCodeInput,setStageCodeInput]=useState<string>("");
  const [stageDateInput,setStageDateInput]=useState<string>("");
  const [bbchInput,setBbchInput]=useState<string>("");
  const [stageProofInput,setStageProofInput]=useState<string>("");
  const [waterStressObserved,setWaterStressObserved]=useState<boolean>(false);
  const [rootRef,setRootRef]=useState("");
  const [acqWaterRef,setAcqWaterRef]=useState("");
  const [acqLabRef,setAcqLabRef]=useState("");
  const [climateRef,setClimateRef]=useState("");
  const [leafRef,setLeafRef]=useState("");
  const [physiologyNote,setPhysiologyNote]=useState("");
  const [nextControlDate,setNextControlDate]=useState("");
  // Étape 3 & 4 : Preuves eau & sol (aucun mode, méthode ou date inventés)
  const [irrigationMode,setIrrigationMode]=useState<IrrigationMode>("inconnu");
  const [waterVolInput,setWaterVolInput]=useState<string>("");
  const [waterCaInput,setWaterCaInput]=useState<string>("");
  const [waterMgInput,setWaterMgInput]=useState<string>("");
  const [waterNaInput,setWaterNaInput]=useState<string>("");
  const [waterClInput,setWaterClInput]=useState<string>("");
  const [waterEcInput,setWaterEcInput]=useState<string>("");
  const [waterProofInput,setWaterProofInput]=useState<string>("");
  const [soilPhInput,setSoilPhInput]=useState<string>("");
  const [soilPhMethod,setSoilPhMethod]=useState<"inconnue"|"1:1_eau"|"1:5_eau">("inconnue");
  const [soilReceptionInput,setSoilReceptionInput]=useState<string>("");
  const [soilReleaseInput,setSoilReleaseInput]=useState<string>("");
  const [soilProofInput,setSoilProofInput]=useState<string>("");
  const [soilMethodConfirmed,setSoilMethodConfirmed]=useState<boolean>(false);
  const [soilHorizonDocumented,setSoilHorizonDocumented]=useState<boolean>(false);

  const [draftFeedback,setDraftFeedback]=useState<string|null>(null);
  const [exportFeedback,setExportFeedback]=useState<string|null>(null);
  const [showMissingProofs,setShowMissingProofs]=useState<boolean>(false);
  const [showSecondaryRefs,setShowSecondaryRefs]=useState<boolean>(false);

  // Registre interactif Livre B (secteur × phase × élément)
  const [bookBEntries,setBookBEntries]=useState<DraftBookBContribution[]>(()=>draft?.contributionsByElement?.[element]??[]);
  const [phaseNeeds,setPhaseNeeds]=useState<Record<string,number>>(()=>draft?.phaseNeedsByElement?.[element]??{});
  const [phaseNeedProvenance,setPhaseNeedProvenance]=useState<Record<string,PhaseNeedProvenance>>(()=>draft?.phaseNeedProvenanceByElement?.[element]??{});
  const [justifiedZeroPhaseNeeds,setJustifiedZeroPhaseNeeds]=useState<Record<string,ZeroPhaseJustification>>(()=>draft?.justifiedZeroPhaseNeedsByElement?.[element]??{});
  const [phaseObservations,setPhaseObservations]=useState<Record<string,PhaseObservation>>(()=>draft?.phaseObservations??{});
  const [selectedPhaseCode,setSelectedPhaseCode]=useState<string>("ALL");
  const [bPhaseInput,setBPhaseInput]=useState<string>("OL1");
  const [bPhaseNeedInput,setBPhaseNeedInput]=useState<string>("");
  const [bPhaseSourceInput,setBPhaseSourceInput]=useState<string>("");
  const [bPhaseRefIdInput,setBPhaseRefIdInput]=useState<string>("");
  const [bPhaseStageValidated,setBPhaseStageValidated]=useState<boolean>(false);
  const [bSourceType,setBSourceType]=useState<"eau"|"sol"|"fertilisant"|"organique">("fertilisant");
  const [bLabelInput,setBLabelInput]=useState<string>("");
  const [bUnitInput,setBUnitInput]=useState<string>("kg élément/ha");
  const [bGrossInput,setBGrossInput]=useState<string>("");
  const [bLowInput,setBLowInput]=useState<string>("");
  const [bHighInput,setBHighInput]=useState<string>("");
  const [bProofInput,setBProofInput]=useState<string>("");
  const [bDateLotInput,setBDateLotInput]=useState<string>("");
  const [bZeroJustifInput,setBZeroJustifInput]=useState<string>("");
  const [zeroOfferProof,setZeroOfferProof]=useState("");
  const [bSourceConfirmed,setBSourceConfirmed]=useState<boolean>(false);

  const existingSoil=useMemo(()=>extractExistingSoilRecords(parcel.id,soil,SOL_PAR_PARCELLE[parcel.id]??null),[parcel.id,soil]);
  const existingWater=useMemo(()=>extractExistingWaterRecords(waterLab,EAU_DEFAULT),[waterLab]);
  const existingInputs=useMemo(()=>summarizeExistingInputs({fertilisation:fert,irrigation:water,amendement:organic}),[fert,water,organic]);
  const safePrefillResult=useMemo(()=>buildSafePrefillFromExisting({soilRecords:existingSoil,waterRecords:existingWater}),[existingSoil,existingWater]);

  useEffect(()=>{
    const loaded=loadNeedsDraft(parcel.id,year,undefined,sectorInput);
    const pf=safePrefillResult.prefill;
    setDraft(loaded);
    setCultivarInput(loaded?.cultivar??"");
    setRootstockInput(loaded?.rootstock??"");
    setAreaInput(loaded?.validatedAreaHa!=null?String(loaded.validatedAreaHa):"");
    setTreesInput(loaded?.liveTreesCount!=null?String(loaded.liveTreesCount):"");
    setYieldInput(loaded?.targetYieldTHa!=null?String(loaded.targetYieldTHa):"");
    const elVal=loaded?.annualNeedKgElementPerHa?.[element];
    setNeedInput(elVal!=null?String(elVal):"");
    setAnnualNeedRefInput(loaded?.annualNeedReferenceIdByElement?.[element]??"");
    setSourceInput(loaded?.sourceRef??"");
    setContextValidated(Boolean(loaded?.contextValidated));
    setStageCodeInput(loaded?.observedStageCode??"");
    setStageDateInput(loaded?.observedStageDate??"");
    setBbchInput(loaded?.observedBbch??"");
    setStageProofInput(loaded?.observedProofRef??"");
    setWaterStressObserved(Boolean(loaded?.waterStressObserved));
    setRootRef(loaded?.acquisitionRootRef??"");
    setAcqWaterRef(loaded?.acquisitionWaterRef??"");
    setAcqLabRef(loaded?.acquisitionLabRef??"");
    setClimateRef(loaded?.acquisitionClimateRef??"");
    setLeafRef(loaded?.acquisitionLeafRef??"");
    setPhysiologyNote(loaded?.physiologyNote??"");
    setNextControlDate(loaded?.nextControlDate??"");
    setIrrigationMode(loaded?.irrigationMode??"inconnu");
    setWaterVolInput(loaded?.waterVolumeM3!=null?String(loaded.waterVolumeM3):"");
    setWaterCaInput(loaded?.waterCaMgL!=null?String(loaded.waterCaMgL):(pf?.waterCaMgL!=null?String(pf.waterCaMgL):""));
    setWaterMgInput(loaded?.waterMgMgL!=null?String(loaded.waterMgMgL):(pf?.waterMgMgL!=null?String(pf.waterMgMgL):""));
    setWaterNaInput(loaded?.waterNaMgL!=null?String(loaded.waterNaMgL):(pf?.waterNaMgL!=null?String(pf.waterNaMgL):""));
    setWaterClInput(loaded?.waterClMgL!=null?String(loaded.waterClMgL):(pf?.waterClMgL!=null?String(pf.waterClMgL):""));
    setWaterEcInput(loaded?.waterEcDsM!=null?String(loaded.waterEcDsM):(pf?.waterEcDsM!=null?String(pf.waterEcDsM):""));
    setWaterProofInput(loaded?.waterProofRef??pf?.waterProofRef??"");
    setSoilPhInput(loaded?.soilPh!=null?String(loaded.soilPh):(pf?.soilPh!=null?String(pf.soilPh):""));
    setSoilPhMethod(loaded?.soilPhMethod??"inconnue");
    setSoilReceptionInput(loaded?.soilReceptionDate??"");
    setSoilReleaseInput(loaded?.soilReleaseDate??"");
    setSoilProofInput(loaded?.soilLabProofRef??pf?.soilLabProofRef??"");
    setSoilMethodConfirmed(Boolean(loaded?.soilMethodConfirmed));
    setSoilHorizonDocumented(Boolean(loaded?.soilHorizonDocumented));
    setBookBEntries(loaded?.contributionsByElement?.[element]??[]);
    setPhaseNeeds(loaded?.phaseNeedsByElement?.[element]??{});
    setPhaseNeedProvenance(loaded?.phaseNeedProvenanceByElement?.[element]??{});
    setPhaseObservations(loaded?.phaseObservations??{});
    setBPhaseStageValidated(false);
    setBPhaseSourceInput("");
    setBPhaseRefIdInput("");
    setZeroOfferProof("");
    setSelectedPhaseCode("ALL");
    setBPhaseInput(parcel.type==="pommier"?"PO1":parcel.type==="nectarine"?"NE1":"OL1");
    setJustifiedZeroPhaseNeeds(loaded?.justifiedZeroPhaseNeedsByElement?.[element]??{});
    setDraftFeedback(null);
  },[parcel.id,year,element,sectorInput,safePrefillResult.prefill]);

  const qualifiedData=useMemo(()=>draftToQualifiedNeedsData(draft,element),[draft,element]);
  const view=useMemo(()=>buildNeedsView({...parcel,info:{...parcel.info}},year,element,qualifiedData),[parcel,year,element,qualifiedData]);
  const refs=useMemo(()=>referencesFor(parcel.type,element),[parcel.type,element]);
  const archives=[
    ["Fertilisation","fertilisation",fert],["Pulvérisation","pulverisation",pulv],["Irrigation","irrigation",water],
    ["Analyses sol","analyses",soil],["Analyses eau","analyses",waterLab],["Amendement","amendement",organic]
  ] as const;

  // Calculs VA-STRATEGIE-2027-001 raccordés à l'écran
  const candidateDensities=useMemo(()=>{
    const trees=draft?.liveTreesCount??view.geometry.declaredTrees;
    const areas=[draft?.validatedAreaHa,view.geometry.declaredArea,view.geometry.rectangleArea].filter((a):a is number=>typeof a==="number"&&a>0);
    const uniqueAreas=Array.from(new Set(areas));
    return typeof trees==="number"&&trees>0?computeCandidateDensities(trees,uniqueAreas):[];
  },[draft?.liveTreesCount,draft?.validatedAreaHa,view.geometry.declaredTrees,view.geometry.declaredArea,view.geometry.rectangleArea]);

  const targetKgPerTree=useMemo(()=>{
    if(draft?.targetYieldTHa!=null&&draft?.validatedAreaHa!=null&&draft?.liveTreesCount!=null){
      return computeTargetKgPerTree(draft.targetYieldTHa,draft.validatedAreaHa,draft.liveTreesCount);
    }
    return null;
  },[draft?.targetYieldTHa,draft?.validatedAreaHa,draft?.liveTreesCount]);

  const totalParcelNeedKg=view.annualNeed!=null&&draft?.validatedAreaHa!=null
    ? view.annualNeed*draft.validatedAreaHa
    : null;

  const waterSar=useMemo(()=>{
    if(draft?.waterNaMgL!=null&&draft?.waterCaMgL!=null&&draft?.waterMgMgL!=null){
      return computeWaterSAR({naMgL:draft.waterNaMgL,caMgL:draft.waterCaMgL,mgMgL:draft.waterMgMgL});
    }
    return null;
  },[draft?.waterNaMgL,draft?.waterCaMgL,draft?.waterMgMgL]);

  const waterBlendCa=useMemo(()=>{
    if(draft?.waterVolumeM3!=null&&draft?.waterCaMgL!=null){
      return blendWaterSources([{sourceId:draft.waterProofRef||"EAU-LOCALE",volumeM3:draft.waterVolumeM3,concentrationMgL:draft.waterCaMgL}]);
    }
    return null;
  },[draft?.waterVolumeM3,draft?.waterCaMgL,draft?.waterProofRef]);

  const chemistryCheck=useMemo(()=>evaluateChemistryAndStress({
    soilPh:draft?.soilPh??null,
    waterSar:waterSar?.sar??null,
    waterEcDsM:draft?.waterEcDsM??null,
    waterClMgL:draft?.waterClMgL??null,
    waterNaMgL:draft?.waterNaMgL??null,
    waterStressObserved:Boolean(draft?.waterStressObserved),
  }),[draft?.soilPh,waterSar?.sar,draft?.waterEcDsM,draft?.waterClMgL,draft?.waterNaMgL,draft?.waterStressObserved]);

  // Aucun mode d'irrigation supposé : utilise explicitement draft.irrigationMode (défaut "inconnu")
  const faoWater=useMemo(()=>evaluateFaoWaterQuality({
    ecwDsM:draft?.waterEcDsM??null,
    sar:waterSar?.sar??null,
    clMgL:draft?.waterClMgL??null,
    naMgL:draft?.waterNaMgL??null,
    mode:draft?.irrigationMode??"inconnu",
  }),[draft?.waterEcDsM,waterSar?.sar,draft?.waterClMgL,draft?.waterNaMgL,draft?.irrigationMode]);

  const bbchCheck=useMemo(()=>{
    if(!draft?.observedStageCode||!draft?.observedBbch)return null;
    if(parcel.type!=="olivier"&&parcel.type!=="nectarine"&&parcel.type!=="pommier")return null;
    const digits=draft.observedBbch.replace(/\D/g,"").slice(0,2);
    if(digits.length!==2)return null;
    return evaluateBbchContext({crop:parcel.type as CropScale,currentPhaseCode:draft.observedStageCode,bbchCode:digits});
  },[parcel.type,draft?.observedStageCode,draft?.observedBbch]);

  // Aucune méthode pH supposée : utilise explicitement draft.soilPhMethod (défaut "inconnue")
  const phCheck=useMemo(()=>classifyUsdaSoilPh(draft?.soilPh??null,draft?.soilPhMethod??"inconnue"),[draft?.soilPh,draft?.soilPhMethod]);

  // Aucune date labo inventée : utilise explicitement draft.soilReceptionDate & draft.soilReleaseDate
  const labCheck=useMemo(()=>{
    if(!draft?.soilLabProofRef)return null;
    return validateLabSample({
      canonicalParcelId:parcel.id,
      labLabel:draft.soilLabProofRef,
      receptionDateIso:draft.soilReceptionDate??"",
      releaseDateIso:draft.soilReleaseDate??"",
      ecMethodConfirmed:Boolean(draft.soilMethodConfirmed),
      horizonDocumented:Boolean(draft.soilHorizonDocumented),
      unitsConfirmed:Boolean(draft.soilMethodConfirmed),
      proofId:draft.soilLabProofRef,
    });
  },[parcel.id,draft?.soilLabProofRef,draft?.soilReceptionDate,draft?.soilReleaseDate,draft?.soilMethodConfirmed,draft?.soilHorizonDocumented]);

  const compostCheck=useMemo(()=>evaluateCompostContribution({
    state:"prepare",
    dryMatterAnalyzed:false,
    mineralizationDocumented:false,
  }),[]);

  const hasValidObservedStage=Boolean(
    draft?.observedStageCode?.trim()&&
    draft?.observedStageDate&&
    isValidCalendarDateIso(draft.observedStageDate)&&
    draft?.observedProofRef?.trim()
  );
  const hasValidatedWaterVolume=Boolean(
    draft?.waterVolumeM3!=null&&draft.waterVolumeM3>0&&draft?.waterProofRef?.trim()
  );
  const hasValidatedSoilLab=Boolean(
    draft?.soilLabProofRef?.trim()&&draft?.soilMethodConfirmed&&draft?.soilHorizonDocumented
  );

  const missingProofs=useMemo(()=>listMissingProofs({
    hasValidatedArea:draft?.validatedAreaHa!=null&&Boolean(draft?.contextValidated)&&Boolean(draft?.sourceRef?.trim()),
    hasLiveTreeCount:draft?.liveTreesCount!=null&&Boolean(draft?.contextValidated)&&Boolean(draft?.sourceRef?.trim()),
    hasObservedStage:hasValidObservedStage||view.rows.some(r=>r.observedDates!==null),
    hasValidatedWaterVolume,
    hasValidatedSoilLab,
    hasValidatedTargetYield:view.targetYield!==null,
  }),[draft,hasValidObservedStage,hasValidatedWaterVolume,hasValidatedSoilLab,view.rows,view.targetYield]);

  // L'observation et la ventilation sont deux preuves différentes. La portée
  // reprend la donnée en cours d'édition : un changement ne conserve pas le statut.
  const acquisition=acquisitionReview({rootObservationRef:rootRef,waterObservationRef:acqWaterRef,
    labRef:acqLabRef,climateRef,leafRef,stressObserved:waterStressObserved});
  const proofScope:ProofScope = {
    parcelId:parcel.id, sectorId:sectorInput.trim()||"S1", campaignYear:year,
    cropType:parcel.type, cultivar:cultivarInput.trim(), rootstock:rootstockInput.trim(),
    areaHa:parseNullableNumber(areaInput), liveTrees:parseNullableNumber(treesInput),
    targetYield:parseNullableNumber(yieldInput), unitSource:sourceInput.trim(), contextValidated,
    element, annualRef:annualNeedRefInput.trim(), annualNeed:parseNullableNumber(needInput),
    acquisitionQualified:acquisition.status==="DONNEES_A_INTERPRETER"&&Boolean(physiologyNote.trim())&&isValidCalendarDateIso(nextControlDate),
    acquisitionEvidenceKey:JSON.stringify([rootRef.trim(),acqWaterRef.trim(),acqLabRef.trim(),climateRef.trim(),leafRef.trim(),physiologyNote.trim(),nextControlDate]),
  };

  const onStageSelect=(raw:string)=>{
    const code=normalizePhase(raw);
    setStageCodeInput(raw);
    const selected=phaseObservations[code];
    setStageDateInput(selected?.date??"");
    setStageProofInput(selected?.proofRef??"");
    setBbchInput(selected?.bbch??"");
    setBPhaseStageValidated(false);
  };
  const onStageEdit=(field:"date"|"proofRef"|"bbch",value:string)=>{
    if(field==="date") setStageDateInput(value);
    if(field==="proofRef") setStageProofInput(value);
    if(field==="bbch") setBbchInput(value);
    const code=normalizePhase(stageCodeInput);
    if(code && view.rows.some(r=>r.code===code)){
      setPhaseObservations(prev=>editPhaseObservation(prev,code,{[field]:value.trim()},proofScope));
    }
    setBPhaseStageValidated(false);
  };

  const foreignProofs=foreignObservationProofs(parcel.id,year,sectorInput,undefined,element);

  // Vrai registre Livre B par phase et agrégation annuelle cohérente (distinction SIMULATION_MANUELLE vs BILAN_QUALIFIE)
  const phaseLedger=useMemo(()=>computePhaseAndAnnualBooks({
    annualNeedKgPerHa:view.annualNeed,
    annualNeedReferenceId:annualNeedRefInput.trim()||null,
    proofScope, phaseObservations, foreignProofRefs:foreignProofs.refs, foreignFluxIds:foreignProofs.fluxIds,
    phaseNeeds,
    phaseNeedProvenance,
    entries:bookBEntries,
    blockedByConflict:safePrefillResult.blockedByConflict||!foreignProofs.readable,
    expectedPhaseCodes:view.rows.map(r=>r.code),
    justifiedZeroPhaseNeeds,
    requiredSources:["eau","sol","fertilisant","organique"],
  }),[view.annualNeed,annualNeedRefInput,phaseNeeds,phaseNeedProvenance,bookBEntries,safePrefillResult.blockedByConflict,view.rows,justifiedZeroPhaseNeeds,proofScope,phaseObservations,foreignProofs]);

  const activeBookView=useMemo(()=>{
    if(selectedPhaseCode==="ALL"){
      return {
        needKgPerHa:phaseLedger.annualNeedKgPerHa,
        status:phaseLedger.status,
        diagnostic:phaseLedger.diagnostic,
        remainingInterval:phaseLedger.remainingInterval,
        surplusInterval:phaseLedger.surplusInterval,
        validEntriesCount:bookBEntries.length,
        reservesStatus:"INCONNU" as const,
      };
    }
    const p=phaseLedger.phaseResults[selectedPhaseCode];
    if(!p){
      return {
        needKgPerHa:null,
        status:"INCONNU_BLOQUE" as const,
        diagnostic:"BESOIN_PHASE_NON_RENSEIGNE",
        remainingInterval:null,
        surplusInterval:null,
        validEntriesCount:0,
        reservesStatus:"INCONNU" as const,
      };
    }
    return {
      needKgPerHa:p.phaseNeedKgPerHa,
      status:p.status,
      diagnostic:p.diagnostic,
      remainingInterval:p.remainingInterval,
      surplusInterval:p.surplusInterval,
      validEntriesCount:p.validEntriesCount,
      reservesStatus:"INCONNU" as const,
    };
  },[selectedPhaseCode,phaseLedger,bookBEntries.length]);

  const fourBooks=activeBookView;


  const onSetPhaseNeed=()=>{
    if(!canEdit)return;
    const val=parseNullableNumber(bPhaseNeedInput);
    if(val===null||val<0){
      setDraftFeedback("Besoin de phase invalide (doit être >= 0).");
      return;
    }
    if(val===0){
      const justif=bZeroJustifInput.trim();
      const src=sourceInput.trim();
      if(!justif||!src){
        setDraftFeedback("Besoin de phase à 0 refusé : renseignez la justification zéro et la référence/preuve unité.");
        return;
      }
      setJustifiedZeroPhaseNeeds(prev=>({...prev,[bPhaseInput]:{justification:justif,sourceRef:src,phaseCode:bPhaseInput,qualificationKey:qualificationKey(proofScope),zeroOfferRef:zeroOfferProof.trim()}}));
      setPhaseNeedProvenance(prev=>{
        const next={...prev};
        delete next[bPhaseInput];
        return next;
      });
    }else{
      const splitSrc=bPhaseSourceInput.trim();
      const linkedRef=(bPhaseRefIdInput.trim()||annualNeedRefInput.trim());
      const stageCode=normalizePhase(stageCodeInput);
      const nextObs=editPhaseObservation(phaseObservations,stageCode,
        {date:stageDateInput.trim(),proofRef:stageProofInput.trim(),bbch:bbchInput.trim()},proofScope);
      const obs=nextObs[bPhaseInput];
      const stageEvidenceOk=Boolean(bPhaseStageValidated && stageCode===bPhaseInput &&
        validScope(proofScope) && observationValid(obs,bPhaseInput,proofScope,nextObs));
      if(splitSrc&&linkedRef===proofScope.annualRef&&stageEvidenceOk){
        setPhaseObservations(nextObs);
        setPhaseNeedProvenance(prev=>({
          ...prev,
          [bPhaseInput]:{
            sourceRef:splitSrc, referenceId:linkedRef, observedStageValidated:true,
            phaseCode:bPhaseInput, qualificationKey:qualificationKey(proofScope),
            observationRevision:obs.revision, observationDate:obs.date, observationProofRef:obs.proofRef, phaseNeedKgPerHa:val,
          },
        }));
      }else{
        setPhaseNeedProvenance(prev=>{
          const next={...prev};
          delete next[bPhaseInput];
          return next;
        });
      }
    }
    setPhaseNeeds(prev=>({...prev,[bPhaseInput]:val}));
    setBPhaseNeedInput("");
    setBPhaseStageValidated(false);
    setZeroOfferProof("");
    setDraftFeedback(`Besoin de la phase ${bPhaseInput} fixé à ${val} kg/ha. Pensez à enregistrer le brouillon.`);
  };

  const onAddBookBEntry=()=>{
    if(!canEdit)return;
    const low=parseNullableNumber(bLowInput);
    const high=parseNullableNumber(bHighInput);
    const gross=parseNullableNumber(bGrossInput);
    const candidate:DraftBookBContribution={
      key:`${sectorInput.trim()||"S1"}-${bPhaseInput}-${bSourceType}-${Date.now()}-${bookBEntries.length}`,
      phaseCode:bPhaseInput,
      sourceType:bSourceType,
      label:bLabelInput.trim()||`${bSourceType} (${bPhaseInput})`,
      unit:bUnitInput.trim(),
      grossValue:gross,
      low:low??-1,
      high:high??-1,
      qualified:bSourceConfirmed,
      proofRef:bProofInput.trim(),
      dateOrLot:bDateLotInput.trim(),
      physicalFluxId:bProofInput.trim()+"::"+bDateLotInput.trim(),
      unitScopeKey:observationScopeKey(proofScope),element,
      executionStatus:!bSourceConfirmed?"INCONNU": (gross===0&&low===0&&high===0?"ABSENCE_ATTESTEE":bSourceType==="fertilisant"||bSourceType==="organique"?"EXECUTE_VERIFIE":"MESURE_VERIFIEE"),
      zeroJustification:bZeroJustifInput.trim(),
      isInternalRemobilization:false,
    };
    const check=validateBookBEntry(candidate);
    if(!check.valid){
      setDraftFeedback(`Contribution Livre B refusée : ${check.reason}.`);
      return;
    }
    const sig=`${candidate.proofRef.toLowerCase()}::${(candidate.dateOrLot??"").toLowerCase()}`;
    if(bookBEntries.some(e=>`${e.proofRef.trim().toLowerCase()}::${(e.dateOrLot??"").trim().toLowerCase()}`===sig)){
      setDraftFeedback("Contribution Livre B refusée : DOUBLON_PREUVE_LOT détecté.");
      return;
    }
    setBookBEntries(prev=>[...prev,candidate]);
    setBLabelInput("");setBGrossInput("");setBLowInput("");setBHighInput("");setBProofInput("");setBDateLotInput("");setBZeroJustifInput("");setBSourceConfirmed(false);
    setDraftFeedback(`Contribution ${candidate.sourceType} (${candidate.phaseCode}) ajoutée (${candidate.qualified?"qualifiée":"hypothétique non qualifiée"}).`);
  };

  const onSaveDraft=()=>{
    if(!canEdit)return;
    const trimmedDate=stageDateInput.trim();
    if(trimmedDate&&!isValidCalendarDateIso(trimmedDate)){
      setDraftFeedback("Date d'observation phénologique invalide (format ISO AAAA-MM-JJ requis, dates impossibles refusées).");
      return;
    }
    const nextArea=parseNullableNumber(areaInput);
    const nextTrees=parseNullableNumber(treesInput);
    let invalidatedNote="";
    let nextApprovedVersion=draft?.approvedVersion??null;
    if(draft&&draft.validatedAreaHa!=null&&draft.liveTreesCount!=null&&nextArea!=null&&nextTrees!=null&&(parcel.type==="olivier"||parcel.type==="pommier"||parcel.type==="nectarine")){
      const prevUnit:UnitDecision={
        parcelId:parcel.id,sectorId:draft.sectorId||"S1",campaignYear:year,species:parcel.type,
        cultivar:draft.cultivar||"",rootstock:draft.rootstock||null,areaHa:draft.validatedAreaHa,liveTrees:draft.liveTreesCount,
        qualificationStatus:"ESTIMATION_LOCALE_QUALIFIEE",approvedVersion:draft.approvedVersion??1,
      };
      const nextUnit:UnitDecision={
        ...prevUnit,sectorId:sectorInput.trim()||"S1",cultivar:cultivarInput.trim(),rootstock:rootstockInput.trim()||null,
        areaHa:nextArea,liveTrees:nextTrees,
      };
      const inv=invalidateApprovalOnUnitChange(prevUnit,nextUnit);
      if(inv.invalidated){
        nextApprovedVersion=null;
        invalidatedNote=" Approbation précédente invalidée suite au changement d'unité.";
      }
    }
    const nextVersion=(draft?.version??0)+1;
    const nowIso=new Date().toISOString();
    const next:ParcelNeedsDraft={
      parcelId:parcel.id,
      campaignYear:year,
      updatedAt:nowIso,
      version:nextVersion,
      approvedVersion:nextApprovedVersion,
      sectorId:sectorInput.trim()||"S1",
      cultivar:cultivarInput.trim(),
      rootstock:rootstockInput.trim(),
      validatedAreaHa:nextArea,
      liveTreesCount:nextTrees,
      targetYieldTHa:parseNullableNumber(yieldInput),
      annualNeedKgElementPerHa:{
        ...(draft?.annualNeedKgElementPerHa??{}),
        [element]:parseNullableNumber(needInput),
      },
      annualNeedReferenceIdByElement:{
        ...(draft?.annualNeedReferenceIdByElement??{}),
        [element]:annualNeedRefInput.trim(),
      },
      phaseNeedsByElement:{
        ...(draft?.phaseNeedsByElement??{}),
        [element]:phaseNeeds,
      },
      phaseNeedProvenanceByElement:{
        ...(draft?.phaseNeedProvenanceByElement??{}),
        [element]:phaseNeedProvenance,
      },
      justifiedZeroPhaseNeedsByElement:{
        ...(draft?.justifiedZeroPhaseNeedsByElement??{}),
        [element]:justifiedZeroPhaseNeeds,
      },
      contextNote:"",
      contextValidated,
      sourceRef:sourceInput.trim(),
      phaseObservations,
      observedStageCode:normalizePhase(stageCodeInput),
      observedStageDate:trimmedDate,
      observedBbch:bbchInput.trim(),
      observedProofRef:stageProofInput.trim(),
      waterStressObserved,
      acquisitionRootRef:rootRef.trim(),acquisitionWaterRef:acqWaterRef.trim(),acquisitionLabRef:acqLabRef.trim(),
      acquisitionClimateRef:climateRef.trim(),acquisitionLeafRef:leafRef.trim(),physiologyNote:physiologyNote.trim(),nextControlDate,
      irrigationMode,
      waterVolumeM3:parseNullableNumber(waterVolInput),
      waterCaMgL:parseNullableNumber(waterCaInput),
      waterMgMgL:parseNullableNumber(waterMgInput),
      waterNaMgL:parseNullableNumber(waterNaInput),
      waterClMgL:parseNullableNumber(waterClInput),
      waterEcDsM:parseNullableNumber(waterEcInput),
      waterProofRef:waterProofInput.trim(),
      soilPh:parseNullableNumber(soilPhInput),
      soilPhMethod,
      soilReceptionDate:soilReceptionInput.trim(),
      soilReleaseDate:soilReleaseInput.trim(),
      soilLabProofRef:soilProofInput.trim(),
      soilMethodConfirmed,
      soilHorizonDocumented,
      contributionsByElement:{
        ...(draft?.contributionsByElement??{}),
        [element]:bookBEntries,
      },
      revisionHistory:[
        ...(draft?.revisionHistory??[]).slice(-9),
        {version:nextVersion,updatedAt:nowIso,summary:`Secteur ${sectorInput.trim()||"S1"} · ${element} · ${missingProofs.length} preuve(s) manquante(s)`},
      ],
    };
    saveNeedsDraft(next);
    setDraft(next);
    setDraftFeedback(`Brouillon local v${nextVersion} enregistré sur cet appareil (aucune écriture Supabase).${invalidatedNote}`);
  };

  const onExportOffline=async()=>{
    const exp=await buildNeedsOfflineExport({
      parcelId:parcel.id,
      parcelName:parcel.name,
      cropType:parcel.type,
      campaignYear:year,
      element,
      draft:draft?{...draft,phaseObservations,observedStageCode:normalizePhase(stageCodeInput),
        observedStageDate:stageDateInput,observedProofRef:stageProofInput,observedBbch:bbchInput,
        acquisitionRootRef:rootRef,acquisitionWaterRef:acqWaterRef,acquisitionLabRef:acqLabRef,
        acquisitionClimateRef:climateRef,acquisitionLeafRef:leafRef,physiologyNote,nextControlDate,waterStressObserved,
        phaseNeedProvenanceByElement:{...draft.phaseNeedProvenanceByElement,[element]:phaseNeedProvenance},
        phaseNeedsByElement:{...draft.phaseNeedsByElement,[element]:phaseNeeds},
        justifiedZeroPhaseNeedsByElement:{...draft.justifiedZeroPhaseNeedsByElement,[element]:justifiedZeroPhaseNeeds},
        annualNeedReferenceIdByElement:{...draft.annualNeedReferenceIdByElement,[element]:annualNeedRefInput.trim()},
        contributionsByElement:{...draft.contributionsByElement,[element]:bookBEntries},
      }:null,
      viewSummary:{
        evidenceScope:proofScope, proofState:"instantané du formulaire; brouillon local à enregistrer avant remise",
        status:safePrefillResult.blockedByConflict?"BLOQUE_CONFLIT":view.status,
        selectedPhaseCode,
        annualSummary:{
          annualNeedKgPerHa:phaseLedger.annualNeedKgPerHa,
          status:phaseLedger.status,
          diagnostic:phaseLedger.diagnostic,
          remainingInterval:phaseLedger.remainingInterval,
        },
        phaseSummaries:Object.values(phaseLedger.phaseResults).map(p=>({
          phaseCode:p.phaseCode,
          phaseNeedKgPerHa:p.phaseNeedKgPerHa,
          status:p.status,
          diagnostic:p.diagnostic,
          remainingInterval:p.remainingInterval,
        })),
        totalParcelNeedKg,
        targetKgPerTree,
        candidateDensities,
        waterSar:waterSar?.sar??null,
        missingProofsCount:missingProofs.length,
        reasons:view.reasons,
      },
    });
    const url=URL.createObjectURL(new Blob([exp.json],{type:"application/json"}));
    try{
      const link=document.createElement("a");
      link.href=url;
      link.download=exp.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }finally{
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    setExportFeedback(`Export hors ligne : ${exp.fileName} (SHA-256 : ${exp.checksumSha256.slice(0,12)}…)`);
  };

  return <div className="space-y-4" dir={isAr?"rtl":"ltr"}>
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-base font-semibold">{isAr?"الاحتياجات الغذائية":"Besoins et bilan agronomique (VA-STRATEGIE-2027-001)"}</h2>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
          {view.eligible ? (view.status==="BILAN_CONDITIONNEL_A_VALIDER"?"Bilan conditionnel":"Provisoire • à compléter") : (isAr?"غير قابل للتطبيق":"Non applicable")}
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Capacité d’acquisition : {acquisition.status} · Données à qualifier : {acquisition.missing.join(", ")}. Aucun coefficient ni dose automatique.</p>
      <p className="mt-2 text-xs text-muted-foreground">Candidat Vision Agronomique VA-BESOINS-004 · Les preuves saisies restent des attestations à contrôler par l’ingénieur.</p>
      <p className="mt-2 text-xs text-muted-foreground">Unité de décision : parcelle × secteur × espèce/cultivar/porte-greffe × campagne × phase × élément. Aucune prescription ni application automatique d’engrais.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="text-xs">Campagne <select aria-label="Campagne" value={year} onChange={e=>setYear(Number(e.target.value))} className="mt-1 w-full rounded border bg-background p-2 text-sm">{Array.from({length:7},(_,i)=>new Date().getFullYear()-3+i).map(y=><option key={y} value={y}>{y}</option>)}</select></label>
        <label className="text-xs">Élément <select aria-label="Élément" value={element} onChange={e=>setElement(e.target.value as Element)} className="mt-1 w-full rounded border bg-background p-2 text-sm">{ELEMENTS.map(e=><option key={e} value={e}>{e}</option>)}</select></label>
      </div>
      {view.bounds ? <p className="mt-2 text-xs text-muted-foreground">Campagne métier : {view.bounds.start} → {view.bounds.end}</p> : <p className="mt-2 text-sm font-medium">Parcelle sans culture confirmée : aucun stade ni besoin imputé.</p>}
    </div>

    {view.eligible && <>
      {/* Priorité 1 : Données déjà présentes dans Doula Agro (lecture seule, sans ressaisie) */}
      <div className="rounded-xl border bg-card p-4 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-semibold text-sm">Données déjà présentes dans Doula Agro (lecture seule)</h3>
          <span className="rounded bg-muted px-2 py-0.5 text-[11px] font-medium">Aucune ressaisie requise</span>
        </div>
        <p className="text-xs text-muted-foreground">
          Réutilisation directe des fiches existantes (distinction explicite : <b>Validée</b> / <b>Archive indicative</b> / <b>Inconnue</b>). Les analyses pH/calcaire, historiques et identités/dates contradictoires restent séparées du besoin et du reste à couvrir.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div className="rounded border p-2 space-y-1">
            <p className="font-medium">Analyses sol existantes ({existingSoil.length})</p>
            {existingSoil.length===0?(
              <p className="text-muted-foreground">Statut : INCONNU (aucune analyse sol rattachée sur cette parcelle)</p>
            ):existingSoil.map(s=>(
              <div key={s.id} className="rounded bg-muted/30 p-1.5 space-y-0.5">
                <p><b>{s.source}</b> · {s.dateRaw??"Date inconnue"} · <span className="font-semibold">{s.status}</span></p>
                <p className="text-muted-foreground">Méthode : {s.method??"Non précisée"} · pH {text(s.ph)} · CE {text(s.ceRaw)}{s.ceUnit?` ${s.ceUnit}`:""} · Calc. actif {text(s.calcaireActif)}% · K {text(s.potassium)} · CEC {text(s.cec)}</p>
                {s.conclusion&&<p className="text-muted-foreground">Conclusion : {s.conclusion}</p>}
                {s.conflictReasons.length>0&&<p className="text-destructive font-medium">Conflit bloquant : {s.conflictReasons.join(", ")}</p>}
              </div>
            ))}
          </div>
          <div className="rounded border p-2 space-y-1">
            <p className="font-medium">Analyses eau existantes ({existingWater.length})</p>
            {existingWater.length===0?(
              <p className="text-muted-foreground">Statut : INCONNU (aucune analyse eau rattachée sur cette parcelle)</p>
            ):existingWater.map(w=>(
              <div key={w.id} className="rounded bg-muted/30 p-1.5 space-y-0.5">
                <p><b>{w.source}</b> · {w.dateRaw??"Date inconnue"} · <span className="font-semibold">{w.status}</span></p>
                <p className="text-muted-foreground">Méthode : {w.method??"Non précisée"} · pH {text(w.ph)} · ECw {text(w.ecwDsM)} (brut {text(w.ceRaw)}{w.ceUnit?` ${w.ceUnit}`:""}) · Ca {text(w.ca)} · Mg {text(w.mg)} · Na {text(w.na)} · Cl {text(w.cl)}</p>
                {w.conclusion&&<p className="text-muted-foreground">Conclusion : {w.conclusion}</p>}
                {w.conflictReasons.length>0&&<p className="text-destructive font-medium">Conflit bloquant : {w.conflictReasons.join(", ")}</p>}
              </div>
            ))}
          </div>
          <div className="rounded border p-2">
            <p className="font-medium">Apports / Irrigation enregistrés</p>
            <p className="text-muted-foreground">
              Exécutés qualifiés (avec preuve) : <b>{existingInputs.executedQualifiedCount}</b> · Prévus / archives non prouvés : <b>{existingInputs.plannedOrArchiveCount}</b> · Irrigation : {existingInputs.irrigationCount} · Amendement : {existingInputs.amendementCount}.
            </p>
          </div>
          <div className="rounded border p-2">
            <p className="font-medium">Besoin &amp; Reste à couvrir ({element})</p>
            <p className="text-muted-foreground">
              Besoin : {text(view.annualNeed)} kg/ha · Reste : {safePrefillResult.blockedByConflict?"BLOQUÉ (conflit d'identité/date — aucun recalcul)":fourBooks.status==="INCONNU_BLOQUE"?"Reste non calculable (données incomplètes)":fourBooks.diagnostic}.
            </p>
            {safePrefillResult.prefill&&<p className="text-emerald-700 mt-0.5">{safePrefillResult.prefill.prefillOrigin}</p>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">Rendement cible VALIDÉ (t/ha)</p>
          <p className="font-semibold">{text(view.targetYield)}</p>
          <p className="text-xs text-muted-foreground">Objectif kg/arbre : {targetKgPerTree!=null?`${text(targetKgPerTree)} kg/arbre`:"À compléter"}</p>
          <button onClick={()=>onNavigate("prevision")} className="mt-1 text-xs underline">Ouvrir Prévision</button>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">Besoin annuel {element} (kg élément/ha)</p>
          <p className="font-semibold">{text(view.annualNeed)}</p>
          <p className="text-xs text-muted-foreground">Total secteur : {totalParcelNeedKg!=null?`${text(totalParcelNeedKg)} kg`:"À compléter"}</p>
        </div>
      </div>

      {/* Étapes 1 à 4 : Compléments locaux (uniquement si absent ou à qualifier) */}
      <div className="rounded-xl border bg-card p-4 space-y-3">
        <h3 className="font-semibold text-sm">1–4. Compléments et qualification locale (brouillon · v{draft?.version??0})</h3>
        <p className="text-xs">Surface déclarée : {text(view.geometry.declaredArea)} ha ; rectangle théorique : {text(view.geometry.rectangleArea)} ha ; arbres déclarés : {text(view.geometry.declaredTrees)}.</p>
        {candidateDensities.length>0&&(
          <p className="text-xs text-muted-foreground">
            Densités candidates (non promues en réel) : {candidateDensities.map(d=>`${d.densityTreesPerHa} arbres/ha (${d.areaHa} ha)`).join(" · ")}.
          </p>
        )}
        {parcel.type==="olivier"&&<p className="text-xs text-muted-foreground">Plantation irrégulière : les grilles ne représentent pas le comptage réel. Relever sur le terrain.</p>}

        {canEdit ? (
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label>Secteur homogène<input aria-label="Secteur homogène" value={sectorInput} onChange={e=>setSectorInput(e.target.value)} placeholder="ex. S1" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Cultivar / variété<input aria-label="Cultivar" value={cultivarInput} onChange={e=>setCultivarInput(e.target.value)} placeholder="ex. Chemlel" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Porte-greffe<input aria-label="Porte-greffe" value={rootstockInput} onChange={e=>setRootstockInput(e.target.value)} placeholder="ex. GF677 / M9" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Surface validée (ha)<input aria-label="Surface validée" value={areaInput} onChange={e=>setAreaInput(e.target.value)} placeholder="ex. 2" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Arbres vivants<input aria-label="Arbres vivants" value={treesInput} onChange={e=>setTreesInput(e.target.value)} placeholder="ex. 282" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Rendement cible (t/ha)<input aria-label="Rendement cible" value={yieldInput} onChange={e=>setYieldInput(e.target.value)} placeholder="ex. 5" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Besoin brut {element} (kg/ha)<input aria-label="Besoin brut" value={needInput} onChange={e=>{setNeedInput(e.target.value);setPhaseNeedProvenance({});setJustifiedZeroPhaseNeeds(prev=>Object.fromEntries(Object.entries(prev).map(([k,v])=>[k,{justification:v.justification,sourceRef:v.sourceRef}])));}} placeholder="ex. 100" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Réf. absorption annuelle (versionnée)<input aria-label="Référence absorption annuelle" value={annualNeedRefInput} onChange={e=>{setAnnualNeedRefInput(e.target.value);setPhaseNeedProvenance({});setJustifiedZeroPhaseNeeds(prev=>Object.fromEntries(Object.entries(prev).map(([k,v])=>[k,{justification:v.justification,sourceRef:v.sourceRef}])));}} placeholder="ex. REF-ABS-2027-v1" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Référence / preuve unité<input aria-label="Preuve unité" value={sourceInput} onChange={e=>setSourceInput(e.target.value)} placeholder="ex. RELEVE-2027" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={contextValidated} onChange={e=>setContextValidated(e.target.checked)} />Unité et source qualifiées (une preuve écrite reste obligatoire)</label>

            <p className="col-span-2 font-semibold pt-2 border-t">2. Observation phénologique &amp; stress</p>
            <label>Phase observée<input aria-label="Phase observée" value={stageCodeInput} onChange={e=>onStageSelect(e.target.value)} placeholder="ex. OL-02" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Date observation (ISO)<input aria-label="Date observation" value={stageDateInput} onChange={e=>onStageEdit("date",e.target.value)} placeholder="AAAA-MM-JJ" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Code BBCH (contextuel)<input aria-label="Code BBCH" value={bbchInput} onChange={e=>onStageEdit("bbch",e.target.value)} placeholder="ex. 55" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Preuve observation<input aria-label="Preuve observation" value={stageProofInput} onChange={e=>onStageEdit("proofRef",e.target.value)} placeholder="ex. PHOTO-2027-02" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={waterStressObserved} onChange={e=>setWaterStressObserved(e.target.checked)} />Stress hydrique observé (irrigation d'abord)</label>

            <p className="col-span-2 font-semibold">Capacité d'acquisition et suivi physiologique (C8, C10, C13)</p>
            <label>État racinaire (preuve)<input aria-label="Preuve racines" value={rootRef} onChange={e=>setRootRef(e.target.value)} className="mt-1 w-full rounded border bg-background p-1.5"/></label>
            <label>Humidité &amp; irrigation (preuve)<input aria-label="Preuve acquisition eau" value={acqWaterRef} onChange={e=>setAcqWaterRef(e.target.value)} className="mt-1 w-full rounded border bg-background p-1.5"/></label>
            <label>Sol / analyses (preuve)<input aria-label="Preuve acquisition sol" value={acqLabRef} onChange={e=>setAcqLabRef(e.target.value)} className="mt-1 w-full rounded border bg-background p-1.5"/></label>
            <label>Climat local (preuve)<input aria-label="Preuve climat" value={climateRef} onChange={e=>setClimateRef(e.target.value)} className="mt-1 w-full rounded border bg-background p-1.5"/></label>
            <label>Feuilles / croissance (preuve)<input aria-label="Preuve feuilles" value={leafRef} onChange={e=>setLeafRef(e.target.value)} className="mt-1 w-full rounded border bg-background p-1.5"/></label>
            <label>Prochain contrôle<input aria-label="Date prochain contrôle" type="date" value={nextControlDate} onChange={e=>setNextControlDate(e.target.value)} className="mt-1 w-full rounded border bg-background p-1.5"/></label>
            <label className="col-span-2">Interprétation agronomique (symptômes, charge, croissance, contraintes, incertitudes)<textarea aria-label="Interprétation physiologique" value={physiologyNote} onChange={e=>setPhysiologyNote(e.target.value)} className="mt-1 w-full rounded border bg-background p-1.5"/></label>
            <div className="col-span-2 text-xs text-muted-foreground">Observations enregistrées par phase : {Object.entries(phaseObservations).map(([phase,o])=>phase+" — "+(o.date||"date manquante")+" · "+(o.proofRef||"preuve retirée")+" v"+o.revision).join(" ; ")||"aucune"}.</div>
            <p className="col-span-2 font-semibold pt-2 border-t">3–4. Compléments eau &amp; sol (si non déjà présents dans Analyses)</p>
            <label>Mode d'irrigation
              <select aria-label="Mode d'irrigation" value={irrigationMode} onChange={e=>setIrrigationMode(e.target.value as IrrigationMode)} className="mt-1 w-full rounded border bg-background p-1.5">
                <option value="inconnu">Inconnu (non établi)</option>
                <option value="goutte_a_goutte">Goutte-à-goutte</option>
                <option value="surface">Surface</option>
                <option value="aspersion">Aspersion</option>
              </select>
            </label>
            <label>Volume eau réel (m³)<input aria-label="Volume eau" value={waterVolInput} onChange={e=>setWaterVolInput(e.target.value)} placeholder="ex. 1000" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Réf. analyse eau<input aria-label="Preuve eau" value={waterProofInput} onChange={e=>setWaterProofInput(e.target.value)} placeholder="ex. LAB-EAU-F1" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Ca eau (mg/L)<input aria-label="Ca eau" value={waterCaInput} onChange={e=>setWaterCaInput(e.target.value)} placeholder="ex. 80" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Mg eau (mg/L)<input aria-label="Mg eau" value={waterMgInput} onChange={e=>setWaterMgInput(e.target.value)} placeholder="ex. 35" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Na eau (mg/L)<input aria-label="Na eau" value={waterNaInput} onChange={e=>setWaterNaInput(e.target.value)} placeholder="ex. 40" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Cl eau (mg/L)<input aria-label="Cl eau" value={waterClInput} onChange={e=>setWaterClInput(e.target.value)} placeholder="ex. 110" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>ECw eau (dS/m)<input aria-label="ECw eau" value={waterEcInput} onChange={e=>setWaterEcInput(e.target.value)} placeholder="ex. 0.98" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>pH sol (informatif)<input aria-label="pH sol" value={soilPhInput} onChange={e=>setSoilPhInput(e.target.value)} placeholder="ex. 8.3" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Méthode pH sol
              <select aria-label="Méthode pH sol" value={soilPhMethod} onChange={e=>setSoilPhMethod(e.target.value as "inconnue"|"1:1_eau"|"1:5_eau")} className="mt-1 w-full rounded border bg-background p-1.5">
                <option value="inconnue">Inconnue</option>
                <option value="1:1_eau">1:1 eau (USDA)</option>
                <option value="1:5_eau">1:5 eau (ISO 10390)</option>
              </select>
            </label>
            <label>Date réception labo sol (ISO)<input aria-label="Date réception labo sol" value={soilReceptionInput} onChange={e=>setSoilReceptionInput(e.target.value)} placeholder="AAAA-MM-JJ" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Date libération labo sol (ISO)<input aria-label="Date libération labo sol" value={soilReleaseInput} onChange={e=>setSoilReleaseInput(e.target.value)} placeholder="AAAA-MM-JJ" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label className="col-span-2">Réf. analyse sol<input aria-label="Preuve sol" value={soilProofInput} onChange={e=>setSoilProofInput(e.target.value)} placeholder="ex. LAB-SOL-2027" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={soilMethodConfirmed} onChange={e=>setSoilMethodConfirmed(e.target.checked)} />Méthode labo confirmée</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={soilHorizonDocumented} onChange={e=>setSoilHorizonDocumented(e.target.checked)} />Horizon documenté</label>

            <p className="col-span-2 font-semibold pt-2 border-t">Registre Livre B — Contributions par secteur × phase × élément ({bookBEntries.length})</p>
            <label>Phase Livre B
              <select aria-label="Phase Livre B" value={bPhaseInput} onChange={e=>setBPhaseInput(e.target.value)} className="mt-1 w-full rounded border bg-background p-1.5">
                {view.rows.map(r=><option key={r.code} value={r.code}>{r.code} — {r.label}</option>)}
              </select>
            </label>
            <label>Besoin phase {bPhaseInput} (kg/ha)
              <div className="mt-1 flex gap-1">
                <input aria-label="Besoin de la phase" value={bPhaseNeedInput} onChange={e=>setBPhaseNeedInput(e.target.value)} placeholder="ex. 40" className="w-full rounded border bg-background p-1.5" />
                <button type="button" onClick={onSetPhaseNeed} className="rounded border px-2 text-xs whitespace-nowrap">Fixer</button>
              </div>
            </label>
            <label>Source ventilation phase<input aria-label="Source ventilation phase" value={bPhaseSourceInput} onChange={e=>setBPhaseSourceInput(e.target.value)} placeholder="ex. SPLIT-OL1-v1 (sinon simulation)" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Réf. absorption liée (phase)<input aria-label="Référence absorption phase" value={bPhaseRefIdInput} onChange={e=>setBPhaseRefIdInput(e.target.value)} placeholder="ex. REF-ABS-2027-v1" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label className="col-span-2 flex items-center gap-2"><input type="checkbox" aria-label="Stade observé validé phase" checked={bPhaseStageValidated} onChange={e=>setBPhaseStageValidated(e.target.checked)} />Stade observé validé pour cette phase (même code, date de campagne et preuve propre ; sinon simulation manuelle)</label>
            <label>Source Livre B
              <select aria-label="Source Livre B" value={bSourceType} onChange={e=>setBSourceType(e.target.value as "eau"|"sol"|"fertilisant"|"organique")} className="mt-1 w-full rounded border bg-background p-1.5">
                <option value="eau">Eau</option>
                <option value="sol">Sol</option>
                <option value="fertilisant">Fertilisant exécuté</option>
                <option value="organique">Organique épandu et contribution estimée</option>
              </select>
            </label>
            <label>Unité Livre B<input aria-label="Unité Livre B" value={bUnitInput} onChange={e=>setBUnitInput(e.target.value)} placeholder="kg élément/ha" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Libellé contribution<input aria-label="Libellé contribution" value={bLabelInput} onChange={e=>setBLabelInput(e.target.value)} placeholder="ex. Eau forage S1" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Valeur brute (kg/ha)<input aria-label="Valeur brute Livre B" value={bGrossInput} onChange={e=>setBGrossInput(e.target.value)} placeholder="ex. 20" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Assimilable min (kg/ha)<input aria-label="Assimilable min" value={bLowInput} onChange={e=>setBLowInput(e.target.value)} placeholder="ex. 10" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Assimilable max (kg/ha)<input aria-label="Assimilable max" value={bHighInput} onChange={e=>setBHighInput(e.target.value)} placeholder="ex. 15" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Preuve Livre B<input aria-label="Preuve Livre B" value={bProofInput} onChange={e=>setBProofInput(e.target.value)} placeholder="ex. EXEC-2027-01" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Date / Lot<input aria-label="Date ou lot Livre B" value={bDateLotInput} onChange={e=>setBDateLotInput(e.target.value)} placeholder="ex. 2027-03-10 / LOT-4" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label className="col-span-2">Preuve distincte de l’absence d’offre pour une phase à besoin zéro (sinon simulation)<input aria-label="Preuve absence offre phase" value={zeroOfferProof} onChange={e=>setZeroOfferProof(e.target.value)} className="mt-1 w-full rounded border bg-background p-1.5"/></label>
            <label className="col-span-2">Justification si 0<input aria-label="Justification zéro Livre B" value={bZeroJustifInput} onChange={e=>setBZeroJustifInput(e.target.value)} placeholder="Obligatoire si min=max=0" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label className="col-span-2 flex items-center gap-2"><input type="checkbox" aria-label="Confirmation source Livre B" checked={bSourceConfirmed} onChange={e=>setBSourceConfirmed(e.target.checked)} />Confirmation source / identité / unité réelle et exécution ou mesure attestée (sinon statut hypothétique)</label>
            <button type="button" onClick={onAddBookBEntry} className="col-span-2 rounded border px-3 py-1.5 text-xs font-medium">Ajouter au registre Livre B</button>

            <button type="button" onClick={onSaveDraft} className="col-span-2 rounded border bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">Enregistrer le brouillon local</button>
            {draftFeedback&&<p className="col-span-2 text-emerald-700">{draftFeedback}</p>}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Consultation en lecture seule (rôle exécutant / non autorisé à modifier les hypothèses).</p>
        )}

        {waterBlendCa&&!waterBlendCa.blocked&&(
          <p className="text-xs">Flux brut Ca eau (calcul local) : <b>{text(waterBlendCa.grossKg)} kg Ca brut</b> ({text(waterBlendCa.totalVolumeM3)} m³).</p>
        )}

        {/* Bibliothèque secondaire R001 repliée par défaut : aucune alerte salinité générique au premier plan */}
        <div className="pt-2 border-t">
          <button type="button" onClick={()=>setShowSecondaryRefs(v=>!v)} className="rounded border px-2.5 py-1 text-xs">
            {showSecondaryRefs?"Masquer la bibliothèque secondaire R001 (FAO / USDA / BBCH)":"Afficher la bibliothèque secondaire R001 (FAO / USDA / BBCH)"}
          </button>
          {showSecondaryRefs&&(
            <div className="mt-2 rounded border bg-muted/30 p-2 text-xs space-y-1">
              <p className="font-medium">Bibliothèque secondaire R001 (informatif uniquement — aucune alerte salinité sans diagnostic local qualifié) :</p>
              {faoWater.salinityClass!=="INCONNU"&&<p>• FAO Eau (Table 1) : salinité <b>{faoWater.salinityClass}</b> ; infiltration (SAR×ECw) <b>{faoWater.infiltrationClass}</b>. {faoWater.clNote}</p>}
              {phCheck.classified&&<p>• pH sol USDA (1:1 eau) : <b>{phCheck.label}</b> (brut {phCheck.rawPh}, arrondi {phCheck.roundedPh} — descriptif, non cible).</p>}
              {bbchCheck&&<p>• BBCH contextuel : {bbchCheck.note}</p>}
              {labCheck&&<p>• Contrôle labo sol (V06) : <b>{labCheck.status}</b>{labCheck.reasons.length>0?` (${labCheck.reasons.join(", ")})`:""}.</p>}
              <p>• Compost (V07) : <b>{compostCheck.status}</b> (préparé non épandu ≠ crédit).</p>
              {chemistryCheck.alerts.map(a=><p key={a}>• {a}</p>)}
            </div>
          )}
        </div>
      </div>

      {/* Étape 5 : 4 livres, reste par phase / annuel, justification et preuves manquantes */}
      <div className="rounded-xl border bg-card p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-sm">5. Quatre livres de comptes &amp; preuves manquantes · {element}</h3>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Filtrer par phase" value={selectedPhaseCode} onChange={e=>setSelectedPhaseCode(e.target.value)} className="rounded border bg-background px-2 py-1 text-xs">
              <option value="ALL">Agrégation annuelle (toutes phases)</option>
              {view.rows.map(r=><option key={r.code} value={r.code}>Phase {r.code}</option>)}
            </select>
            <button type="button" onClick={()=>setShowMissingProofs(v=>!v)} className="rounded border px-2.5 py-1 text-xs">
              {showMissingProofs?"Masquer les preuves manquantes":`Voir les preuves manquantes (${missingProofs.length})`}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded border p-2"><b>A. Besoin ({selectedPhaseCode==="ALL"?"annuel":selectedPhaseCode})</b> : {text(fourBooks.needKgPerHa)} kg/ha</div>
          <div className="rounded border p-2"><b>B. Offre assimilable</b> : {fourBooks.status==="INCONNU_BLOQUE"?"Incomplète / bloquée":`${fourBooks.validEntriesCount} source(s) qualifiée(s)`}</div>
          <div className="rounded border p-2"><b>C. Réserves internes</b> : {fourBooks.reservesStatus}</div>
          <div className="rounded border p-2"><b>D. Bilan &amp; reste</b> : {fourBooks.remainingInterval?`[${fourBooks.remainingInterval.low}, ${fourBooks.remainingInterval.high}] kg/ha (${fourBooks.status} · ${fourBooks.diagnostic})`:`${fourBooks.status} · ${fourBooks.diagnostic} (bloqué · aucune dose)`}</div>
        </div>
        {showMissingProofs&&(
          <div className="rounded border bg-muted/40 p-2 text-xs space-y-1">
            <p className="font-medium">Preuves manquantes avant qualification ({missingProofs.length}) :</p>
            {missingProofs.length===0?<p className="text-emerald-700">Toutes les preuves de base du brouillon sont renseignées.</p>:<ul className="list-disc pl-4">{missingProofs.map(item=><li key={item}>{item}</li>)}</ul>}
          </div>
        )}
        <p className="text-xs text-muted-foreground">Unités : kg élément/ha par phase (raccordé au Livre D / phaseLedger). Aucune déduction des stocks non accessibles, aucune réserve fixe.</p>
        <div className="overflow-x-auto"><table className="w-full text-xs min-w-[860px]"><thead><tr className="border-b text-left">
           <th className="p-2">Phase</th><th className="p-2">Besoin</th>{Object.values(labels).map(label=><th key={label} className="p-2">{label}</th>)}<th className="p-2">Reste conditionnel</th><th className="p-2">Surplus</th>
        </tr></thead><tbody>{view.rows.map(row=>{
          const pr=phaseLedger.phaseResults[row.code];
          const displayNeed=pr?.phaseNeedKgPerHa??row.phaseNeed;
          const sourceFor={FERTILISANT:"fertilisant",EAU:"eau",SOL:"sol",ORGANIQUE:"organique",RESERVE:null} as const;
          const sums=(category:keyof typeof sourceFor)=>{
            const type=sourceFor[category];
            if(!type)return null;
            const list=bookBEntries.filter(e=>e.phaseCode===row.code&&e.sourceType===type);
            if(!list.length||list.some(e=>!e.qualified||!validateBookBEntry(e).valid))return null;
            return {low:list.reduce((s,e)=>s+e.low,0),high:list.reduce((s,e)=>s+e.high,0)};
          };
          const displayRem=pr?pr.remainingInterval:row.remaining;
          const displaySur=pr?pr.surplusInterval:row.surplus;
          return <tr className="border-b" key={row.code} data-phase-row={row.code}>
          <td className="p-2"><b>{row.code} — {row.label}</b><br/><span className="text-muted-foreground">{row.observedDates?row.observedDates.start+" → "+row.observedDates.end:"Stade à observer"}</span></td><td className="p-2">{text(displayNeed)}</td>
          {Object.keys(labels).map(cat=><td className="p-2" key={cat}>{interval(sums(cat as keyof typeof labels))}</td>)}
          <td className="p-2 font-medium">{displayRem===null?"Bloqué":interval(displayRem)}</td>
          <td className="p-2">{displaySur===null?"—":interval(displaySur)}</td>
        </tr>;})}</tbody></table></div>
      </div>

      {/* Bibliothèque de références */}
      <div className="rounded-xl border bg-card p-3">
        <h3 className="font-semibold text-sm">Bibliothèque de références · {element}</h3>
        <p className="mt-1 text-xs text-muted-foreground">Unités d’origine (élément ou oxyde), densités (arbres/ha), cultivars et contextes sources distincts. Ces lignes n’alimentent jamais le calcul local et les programmes fabricant sont exclus.</p>
        <div className="overflow-x-auto mt-2"><table className="min-w-[960px] w-full text-xs"><thead><tr className="border-b text-left">
          {["Type de flux","Variété / contexte","Densité (arbres/ha)","Valeur d’origine","Source / nature","État / limite"].map(x=><th key={x} className="p-2">{x}</th>)}
        </tr></thead><tbody>{refs.map(r=><tr className="border-b" key={r.id}>
          <td className="p-2"><b>{r.id}</b><br/>{r.flow}</td>
          <td className="p-2">{r.cultivar}<br/>{r.context}</td>
          <td className="p-2">{r.densityTreesPerHa??"Non spécifiée"}</td>
          <td className="p-2">{r.status==="BLOQUE"?"Bloqué":r.displayValue===null?"Non renseigné":text(r.displayValue)+" "+r.displayForm+" • "+r.unit}</td>
          <td className="p-2"><a className="underline" href={r.url} target="_blank" rel="noreferrer">{r.sourceId}</a><br/>{r.nature}</td>
          <td className="p-2"><b>{r.status}</b><br/>{r.note}</td>
        </tr>)}</tbody></table></div>
      </div>

      {/* Étape 6 : Journal / versions & export hors ligne */}
      <div className="rounded-xl border bg-card p-3 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-sm">6. Journal des révisions &amp; export hors ligne</h3>
          <div className="flex gap-2">
            <button onClick={()=>onNavigate("info")} className="underline">Fiche Infos</button>
            <button type="button" onClick={onExportOffline} className="rounded border px-2.5 py-1">Exporter le bilan (hors ligne JSON)</button>
          </div>
        </div>
        {exportFeedback&&<p className="text-muted-foreground break-all">{exportFeedback}</p>}
        {draft?.revisionHistory&&draft.revisionHistory.length>0?(
          <ul className="list-disc pl-4 text-muted-foreground">
            {draft.revisionHistory.map(rev=><li key={rev.version}>v{rev.version} ({rev.updatedAt.slice(0,19).replace("T"," ")}) — {rev.summary}</li>)}
          </ul>
        ):<p className="text-muted-foreground">Aucune révision locale enregistrée pour cette campagne.</p>}
      </div>
    </>}

    <div className="rounded-xl border bg-card p-3">
      <h3 className="font-semibold text-sm">Dossiers actuels de cette parcelle</h3>
      <Link to="/programmes" className="mt-1 text-xs underline">Programme &amp; Agronomie — planning et archives</Link>
      <p className="text-xs text-muted-foreground mt-1">Décompte documentaire seulement. Zéro archive visible ne signifie pas zéro apport. Un statut « exécuté » rétrospectif ne qualifie pas une quantité.</p>
      <ul className="mt-2 divide-y">{archives.map(([label,tab,records])=>{const a=archiveCount(records,view.bounds);return <li key={label} className="flex items-center justify-between gap-2 py-2 text-xs"><span>{label} : {a.count===null?"Non applicable":a.count+" archive(s)"}{a.undated>0?(" • "+a.undated+" non datée(s)"):""}</span><button onClick={()=>onNavigate(tab)} className="underline">Ouvrir</button></li>;})}</ul>
    </div>
  </div>;
}
