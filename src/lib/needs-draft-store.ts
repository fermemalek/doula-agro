import { sha256Hex } from "./backup-export";
import type { Element, QualifiedNeedsData } from "./needs-view";
import type { PhaseObservation, PhaseNeedProvenance, ZeroPhaseJustification } from "./va-phase-evidence";
import type { IrrigationMode } from "./va-r001-catalog";

/**
 * Persistance locale brouillon (non destructive) par unité (parcelle × secteur × campagne).
 * Deux secteurs d'une même parcelle (ex. P2/P4) ne s'écrasent jamais.
 * Rétrocompatible avec les anciens brouillons sans secteur. Aucune écriture Supabase.
 */

export type DraftRevisionEntry = {
  version: number;
  updatedAt: string;
  summary: string;
};

export type DraftBookBContribution = {
  key: string;
  phaseCode?: string;
  sourceType: "eau" | "sol" | "fertilisant" | "organique";
  physicalFluxId?: string;
  unitScopeKey?: string;
  element?: Element;
  executionStatus?: "EXECUTE_VERIFIE" | "MESURE_VERIFIEE" | "ABSENCE_ATTESTEE" | "PREVU" | "PRESCRIT" | "INCONNU";
  label: string;
  unit?: string;
  grossValue?: number | null;
  low: number;
  high: number;
  qualified: boolean;
  proofRef: string;
  dateOrLot?: string;
  zeroJustification?: string;
  isInternalRemobilization?: boolean;
};

export type ParcelNeedsDraft = {
  parcelId: string;
  campaignYear: number;
  updatedAt: string;
  version?: number;
  approvedVersion?: number | null;
  sectorId?: string;
  cultivar?: string;
  rootstock?: string;
  validatedAreaHa: number | null;
  liveTreesCount: number | null;
  targetYieldTHa: number | null;
  annualNeedKgElementPerHa: Partial<Record<Element, number | null>>;
  annualNeedReferenceIdByElement?: Partial<Record<Element, string>>;
  phaseNeedsByElement?: Partial<Record<Element, Record<string, number>>>;
  phaseNeedProvenanceByElement?: Partial<Record<Element, Record<string, PhaseNeedProvenance>>>;
  justifiedZeroPhaseNeedsByElement?: Partial<Record<Element, Record<string, ZeroPhaseJustification>>>;
  contextNote: string;
  contextValidated: boolean;
  sourceRef: string;
  // Étape 2 : Observation stade & stress
  phaseObservations?: Record<string,PhaseObservation>;
  observedStageCode?: string;
  observedStageDate?: string;
  observedBbch?: string;
  observedProofRef?: string;
  waterStressObserved?: boolean;
  acquisitionRootRef?: string;
  acquisitionWaterRef?: string;
  acquisitionLabRef?: string;
  acquisitionClimateRef?: string;
  acquisitionLeafRef?: string;
  physiologyNote?: string;
  nextControlDate?: string;
  // Étape 3 & 4 : Preuves eau & sol (sans aucune valeur/méthode/mode inventé)
  irrigationMode?: IrrigationMode;
  waterVolumeM3?: number | null;
  waterCaMgL?: number | null;
  waterMgMgL?: number | null;
  waterNaMgL?: number | null;
  waterClMgL?: number | null;
  waterEcDsM?: number | null;
  waterProofRef?: string;
  soilPh?: number | null;
  soilPhMethod?: "inconnue" | "1:1_eau" | "1:5_eau";
  soilReceptionDate?: string;
  soilReleaseDate?: string;
  soilLabProofRef?: string;
  soilMethodConfirmed?: boolean;
  soilHorizonDocumented?: boolean;
  // Registre réel des contributions Livre B par élément (jamais de réserve interne dans l'absorption externe)
  contributionsByElement?: Partial<Record<Element, DraftBookBContribution[]>>;
  // Étape 6 : Historique des révisions locales
  revisionHistory?: DraftRevisionEntry[];
};

const DRAFT_PREFIX = "doula-needs-draft-v1:";

export function draftKey(parcelId: string, campaignYear: number, sectorId?: string): string {
  const sec = (sectorId ?? "").trim();
  if (!sec || sec === "S1") {
    return `${DRAFT_PREFIX}${parcelId}:${campaignYear}`;
  }
  return `${DRAFT_PREFIX}${parcelId}:${sec}:${campaignYear}`;
}

export function loadNeedsDraft(
  parcelId: string,
  campaignYear: number,
  storage: Pick<Storage, "getItem"> | null = typeof localStorage !== "undefined" ? localStorage : null,
  sectorId?: string
): ParcelNeedsDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(draftKey(parcelId, campaignYear, sectorId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ParcelNeedsDraft;
    if (parsed?.parcelId !== parcelId || parsed?.campaignYear !== campaignYear || (parsed.sectorId||"S1") !== (sectorId?.trim()||"S1")) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveNeedsDraft(
  draft: ParcelNeedsDraft,
  storage: Pick<Storage, "setItem"> | null = typeof localStorage !== "undefined" ? localStorage : null
): boolean {
  if (!storage) return false;
  storage.setItem(draftKey(draft.parcelId, draft.campaignYear, draft.sectorId), JSON.stringify(draft));
  return true;
}

/** Look only at this module’s local drafts, never other application records.
 * A proof locator may be shared across nutrients of one unit/phase but never
 * across different parcels/sectors/campaigns. Imported unbound v1 proofs are
 * not granted qualification. A damaged/inaccessible registry is reported
 * separately; the UI fails closed.
 */
export function foreignObservationProofs(
  parcelId:string,campaignYear:number,sectorId:string,
  storage:Pick<Storage,"length"|"key"|"getItem">|null=typeof localStorage!=="undefined"?localStorage:null,
  element?:Element
):{refs:string[];fluxIds:string[];readable:boolean} {
  if(!storage)return {refs:[],fluxIds:[],readable:false};
  const own=draftKey(parcelId,campaignYear,sectorId);
  const refs=new Set<string>();
  const fluxIds=new Set<string>();
  try{
    for(let i=0;i<storage.length;i++){
      const key=storage.key(i);
      if(!key?.startsWith(DRAFT_PREFIX)||key===own)continue;
      const raw=storage.getItem(key);
      if(!raw)continue;
      const d=JSON.parse(raw) as ParcelNeedsDraft;
      if(element)for(const e of d.contributionsByElement?.[element]??[]){
        if(typeof e.physicalFluxId==="string"&&e.physicalFluxId.trim())fluxIds.add(e.physicalFluxId.trim().toLowerCase());
      }
      for(const o of Object.values(d.phaseObservations??{})){
        if(typeof o?.proofRef==="string"&&o.proofRef.trim())refs.add(o.proofRef.trim().toLowerCase());
      }
    }
    return {refs:[...refs],fluxIds:[...fluxIds],readable:true};
  }catch{return {refs:[],fluxIds:[],readable:false};}
}

export function draftToQualifiedNeedsData(
  draft: ParcelNeedsDraft | null,
  element: Element
): QualifiedNeedsData | undefined {
  if (!draft) return undefined;
  const sourceId = draft.sourceRef.trim();
  const hasRealQualification = Boolean(draft.contextValidated && sourceId);
  const annualVal = draft.annualNeedKgElementPerHa[element];
  return {
    parcelId: draft.parcelId,
    campaignYear: draft.campaignYear,
    contextStatus: hasRealQualification ? "VALIDE" : "A_VERIFIER",
    contextSourceId: hasRealQualification ? sourceId : undefined,
    targetYield:
      typeof draft.targetYieldTHa === "number" && Number.isFinite(draft.targetYieldTHa)
        ? {
            value: draft.targetYieldTHa,
            unit: "t/ha",
            status: hasRealQualification ? "VALIDE" : "A_VERIFIER",
            sourceId: sourceId || "BROUILLON_SANS_PREUVE",
          }
        : undefined,
    annualNeeds:
      typeof annualVal === "number" && Number.isFinite(annualVal)
        ? [
            {
              element,
              basis: "ABSORPTION",
              value: annualVal,
              unit: "kg élément/ha",
              status: hasRealQualification ? "VALIDE" : "A_VERIFIER",
              sourceId: sourceId || "BROUILLON_SANS_PREUVE",
              referenceId: `local-${draft.parcelId}-${draft.sectorId || "S1"}-${draft.campaignYear}-${element}`,
            },
          ]
        : [],
    phases: [],
  };
}

export async function buildNeedsOfflineExport(params: {
  parcelId: string;
  parcelName: string;
  cropType: string;
  campaignYear: number;
  element: Element;
  draft: ParcelNeedsDraft | null;
  viewSummary: Record<string, unknown>;
}) {
  const payload = {
    format: "doula-agro-besoins-offline-v1",
    exportedAt: new Date().toISOString(),
    nonPrescriptive: true,
    parcelId: params.parcelId,
    sectorId: params.draft?.sectorId || "S1",
    parcelName: params.parcelName,
    cropType: params.cropType,
    campaignYear: params.campaignYear,
    element: params.element,
    draft: params.draft,
    viewSummary: params.viewSummary,
  };
  const json = JSON.stringify(payload, null, 2);
  const checksumSha256 = await sha256Hex(json);
  return {
    fileName: `doula-agro-besoins-${params.parcelId}-${params.draft?.sectorId || "S1"}-${params.campaignYear}-${params.element}.json`,
    checksumSha256,
    json,
    payload,
  };
}
