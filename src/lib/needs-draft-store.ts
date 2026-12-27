import { sha256Hex } from "./backup-export";
import type { Element, QualifiedNeedsData } from "./needs-view";

/**
 * Persistance locale brouillon (non destructive) pour le profil parcellaire
 * et la qualification agronomique de l'onglet Besoins (AG-BESOINS-002 / 003).
 * Compatible avec les anciens brouillons ; aucune écriture Supabase.
 */

export type DraftRevisionEntry = {
  version: number;
  updatedAt: string;
  summary: string;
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
  contextNote: string;
  contextValidated: boolean;
  sourceRef: string;
  // Étape 2 : Observation stade & stress
  observedStageCode?: string;
  observedStageDate?: string;
  observedBbch?: string;
  observedProofRef?: string;
  waterStressObserved?: boolean;
  // Étape 3 & 4 : Preuves eau & sol (brouillon local)
  waterVolumeM3?: number | null;
  waterCaMgL?: number | null;
  waterMgMgL?: number | null;
  waterNaMgL?: number | null;
  waterClMgL?: number | null;
  waterEcDsM?: number | null;
  waterProofRef?: string;
  soilPh?: number | null;
  soilLabProofRef?: string;
  soilMethodConfirmed?: boolean;
  soilHorizonDocumented?: boolean;
  // Étape 6 : Historique des révisions locales
  revisionHistory?: DraftRevisionEntry[];
};

const DRAFT_PREFIX = "doula-needs-draft-v1:";

export function draftKey(parcelId: string, campaignYear: number): string {
  return `${DRAFT_PREFIX}${parcelId}:${campaignYear}`;
}

export function loadNeedsDraft(
  parcelId: string,
  campaignYear: number,
  storage: Pick<Storage, "getItem"> | null = typeof localStorage !== "undefined" ? localStorage : null
): ParcelNeedsDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(draftKey(parcelId, campaignYear));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ParcelNeedsDraft;
    if (parsed?.parcelId !== parcelId || parsed?.campaignYear !== campaignYear) return null;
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
  storage.setItem(draftKey(draft.parcelId, draft.campaignYear), JSON.stringify(draft));
  return true;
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
              referenceId: `local-${draft.parcelId}-${draft.campaignYear}-${element}`,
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
    fileName: `doula-agro-besoins-${params.parcelId}-${params.campaignYear}-${params.element}.json`,
    checksumSha256,
    json,
    payload,
  };
}
