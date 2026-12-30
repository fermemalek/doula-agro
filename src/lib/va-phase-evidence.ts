/** VA-BESOINS-004 : l'observation phénologique est distincte de la ventilation
 * du besoin et de l'apport. Les clés sont des liaisons déterministes, pas des
 * signatures d'autorité. Aucune preuve utilisateur n'est certifiée par ce code.
 */
import { campaignBounds, type Element } from "./needs-view";
import { isValidCalendarDateIso } from "./va-strategy-engine";
import { externalReferenceOnly, knownParcel } from "./va-besoins-004";

export type ObservationalScope = {
  parcelId: string; sectorId: string; campaignYear: number; cropType: string;
  cultivar: string; rootstock: string; areaHa: number | null; liveTrees: number | null;
  targetYield: number | null; unitSource: string; contextValidated: boolean;
};
export type ProofScope = ObservationalScope & {
  element: Element; annualRef: string; annualNeed: number | null;
  acquisitionQualified?:boolean; acquisitionEvidenceKey?:string;
};
export type PhaseObservation = {
  phaseCode: string; date: string; proofRef: string; bbch: string;
  scopeKey: string; revision: number;
};
export type PhaseNeedProvenance = {
  sourceRef: string; referenceId: string; observedStageValidated: boolean;
  phaseCode?: string; qualificationKey?: string; observationRevision?: number;
  observationDate?: string; observationProofRef?: string; phaseNeedKgPerHa?: number;
};
export type ZeroPhaseJustification = {
  justification: string; sourceRef: string; phaseCode?: string;
  qualificationKey?: string;
  zeroOfferRef?: string;
};
export const normalizePhase = (v: string) => v.trim().toUpperCase().replace(/^(OL|PO|NE)-?0*([1-6])$/, "$1$2");
const text = (v: unknown): string => typeof v === "string" ? v.trim() : "";
export const observationScopeKey = (s: ObservationalScope): string => JSON.stringify([
  s.parcelId, s.sectorId, s.campaignYear, s.cropType, s.cultivar, s.rootstock,
  s.areaHa, s.liveTrees, s.targetYield, s.unitSource, s.contextValidated,
]);
export const qualificationKey = (s: ProofScope): string => JSON.stringify([
  observationScopeKey(s), s.element, s.annualRef.trim(), s.annualNeed,s.acquisitionQualified===true,s.acquisitionEvidenceKey??"",
]);
export function validScope(s: ProofScope | undefined): s is ProofScope {
  return Boolean(s && knownParcel(s.parcelId,s.cropType) && s.sectorId && s.cultivar.trim() &&
    s.rootstock.trim() && s.unitSource.trim() && s.contextValidated === true &&
    Number.isFinite(s.areaHa) && s.areaHa! > 0 && Number.isInteger(s.liveTrees) &&
    s.liveTrees! > 0 && Number.isFinite(s.targetYield) && s.targetYield! > 0 &&
    s.acquisitionQualified===true&&text(s.acquisitionEvidenceKey) && s.annualRef.trim() && !externalReferenceOnly(s.annualRef) && Number.isFinite(s.annualNeed) && s.annualNeed! > 0 &&
    campaignBounds(s.cropType, s.campaignYear));
}
export function observationValid(obs: PhaseObservation | undefined, phase: string,
  s: ProofScope | undefined, observations: Record<string, PhaseObservation>): obs is PhaseObservation {
  if (!s || !obs || obs.phaseCode !== phase || obs.scopeKey !== observationScopeKey(s) ||
    !Number.isSafeInteger(obs.revision) || obs.revision < 1 || !text(obs.proofRef) ||
    !isValidCalendarDateIso(text(obs.date))) return false;
  const bounds=campaignBounds(s.cropType,s.campaignYear);
  if (!bounds || obs.date<bounds.start || obs.date>bounds.end) return false;
  const proof=text(obs.proofRef).toLowerCase();
  return Object.entries(observations).every(([key, other]) =>
    key===phase || text(other?.proofRef).toLowerCase()!==proof);
}
export function phaseProvenanceValid(prov: PhaseNeedProvenance | undefined, phase: string,
  s: ProofScope | undefined, observations: Record<string, PhaseObservation>, phaseNeed:number): boolean {
  const obs=observations[phase];
  return Boolean(validScope(s) && prov?.observedStageValidated === true &&
    text(prov.sourceRef) && prov.referenceId===s.annualRef.trim() &&
    prov.phaseCode===phase && prov.qualificationKey===qualificationKey(s) && prov.phaseNeedKgPerHa===phaseNeed &&
    observationValid(obs,phase,s,observations) &&
    prov.observationRevision===obs.revision && prov.observationDate===obs.date &&
    prov.observationProofRef===obs.proofRef);
}
export function zeroProvenanceValid(j: ZeroPhaseJustification | undefined, phase:string,
  s:ProofScope|undefined):boolean {
  return Boolean(validScope(s) && text(j?.justification) && text(j?.sourceRef) &&
    j?.phaseCode===phase && j.qualificationKey===qualificationKey(s) &&
    text(j.zeroOfferRef) && text(j.zeroOfferRef).toLowerCase()!==text(j.sourceRef).toLowerCase());
}
/** Enregistrer toute édition, y compris le retrait ; le compteur empêche la
 * réactivation silencieuse d'une ancienne attestation si le texte est rétabli.
 * Changer de phase sans éditer ne supprime pas les observations historiques.
 */
export function editPhaseObservation(existing: Record<string, PhaseObservation>, phase:string,
  patch: Partial<Pick<PhaseObservation,"date"|"proofRef"|"bbch">>, scope:ObservationalScope):
  Record<string,PhaseObservation> {
  if (!phase) return existing;
  const previous=existing[phase];
  const key=observationScopeKey(scope);
  const base=previous?.scopeKey===key ? previous : {
    phaseCode:phase,date:"",proofRef:"",bbch:"",scopeKey:key,revision:previous?.revision??0
  };
  const next={...base,...patch};
  if (previous && previous.scopeKey===key && next.date===previous.date &&
      next.proofRef===previous.proofRef && next.bbch===previous.bbch) return existing;
  return {...existing,[phase]:{...next,revision:(previous?.revision??0)+1}};
}
