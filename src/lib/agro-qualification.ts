/**
 * Candidat P0 isolé pour Doula Agro. Calculs purs : pas d'accès réseau, pas de prescription.
 * Ce module propose des qualifications sans remplacer les tables existantes ni les données brutes.
 */
export type ParcelDescriptor = { id: string; type: string; info?: Record<string, unknown> };
export type ReviewStatus = "A_VERIFIER" | "INDICATIF" | "QUARANTAINE" | "QUALIFIE";
export function strictNonnegative(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
export function auditGeometry(info: Record<string, unknown>, options: { irregularPlanting?: boolean } = {}) {
  const declaredArea = strictNonnegative(info.surface);
  const length = strictNonnegative(info.longueurM), width = strictNonnegative(info.largeurM);
  const rectangleArea = length !== null && width !== null && length > 0 && width > 0 ? length * width / 10000 : null;
  const declaredTrees = strictNonnegative(info.nbArbres);
  const rows = strictNonnegative(info.nbLignes), positionsPerRow = strictNonnegative(info.arbresLigne);
  const theoreticalPositions = rows !== null && positionsPerRow !== null && Number.isInteger(rows) && Number.isInteger(positionsPerRow) ? rows * positionsPerRow : null;
  const alerts: string[] = [];
  if (declaredArea === null || declaredArea <= 0) alerts.push("SURFACE_DECLAREE_NON_QUALIFIEE");
  if (rectangleArea === null) alerts.push("GEOMETRIE_A_RELEVER");
  if (declaredArea !== null && rectangleArea !== null && Math.abs(declaredArea - rectangleArea) > 0.001) alerts.push("SURFACE_VS_RECTANGLE_A_ARBITRER");
  if (declaredTrees === null || !Number.isInteger(declaredTrees)) alerts.push("COMPTAGE_ARBRE_AMBIGU");
  if (theoreticalPositions === null) alerts.push("PLAN_THEORIQUE_INCOMPLET");
  if (declaredTrees !== null && theoreticalPositions !== null && declaredTrees !== theoreticalPositions) alerts.push(options.irregularPlanting ? "PLAN_THEORIQUE_NON_COMPARABLE_PLANTATION_IRREGULIERE" : "ARBRES_DECLARES_VS_POSITIONS_A_ARBITRER");
  return { declaredArea, rectangleArea, declaredTrees, theoreticalPositions, alerts,
    // Concordance arithmétique ne suffit jamais pour qualifier une mesure de terrain.
    qualifiedArea: null as number | null, qualifiedTrees: null as number | null, status: "A_VERIFIER" as ReviewStatus };
}

export function resolveParcelReference(
  parcelList: readonly ParcelDescriptor[],
  input: { raw: string; namespace: "APP_PK" | "EXTERNAL"; expectedCrop?: string;
          confirmedBinding?: { parcelId: string; evidenceId: string; reviewed: boolean; sampleKey: string; originalLabel: string } }
) {
  const binding = input.confirmedBinding;
  const id = input.namespace === "APP_PK" ? input.raw :
    binding?.reviewed && binding.evidenceId && binding.sampleKey && binding.originalLabel === input.raw ? binding.parcelId : null;
  const p = parcelList.find(x => x.id === id);
  if (!p || (input.namespace === "EXTERNAL" && !input.expectedCrop) || (input.expectedCrop && input.expectedCrop !== p.type)) {
    return { status: "QUARANTAINE" as ReviewStatus, parcelId: null, observedLabel: input.raw };
  }
  return { status: "QUALIFIE" as ReviewStatus, parcelId: p.id, observedLabel: input.raw };
}
function validIsoDate(s: unknown) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00.000Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === s;
}
export function qualifyAnalysis(input: {
  origin: "STATIC_PREFILL" | "MEASURED"; kind: "sol" | "eau";
  identityStatus?: ReviewStatus; sampleId?: string; documentId?: string; sampleDate?: string;
  methods?: Record<string,string>; units?: Record<string,string>; values?: Record<string,unknown>;
  horizonCm?: [number, number]; waterSourceId?: string; sourceAssignmentVerified?: boolean;
}): { status: ReviewStatus; eligibleForBalance: boolean; reason: string[] } {
  if (input.origin === "STATIC_PREFILL") return {status:"INDICATIF", eligibleForBalance:false, reason:["PREFILL_NON_MESURE"]};
  const blockers: string[] = [];
  if (!input.sampleId || !input.documentId || !validIsoDate(input.sampleDate)) blockers.push("SOURCE_DATE_ECHANTILLON_INCOMPLETS");
  if (input.identityStatus !== "QUALIFIE") blockers.push("RAPPROCHEMENT_PARCELLE_NON_VALIDE");
  const keys = Object.keys(input.values || {}).filter(k => input.values![k] !== null && input.values![k] !== "");
  if (keys.length === 0 || keys.some(k => !input.methods?.[k] || !input.units?.[k])) blockers.push("METHODE_OU_UNITE_INCONNUE");
  if (input.kind === "sol") {
    if (!input.horizonCm || !Number.isFinite(input.horizonCm[0]) || !Number.isFinite(input.horizonCm[1]) ||
        input.horizonCm[0] < 0 || input.horizonCm[1] <= input.horizonCm[0]) blockers.push("HORIZON_NON_DEMONTRE");
  } else if (!input.waterSourceId || !input.sourceAssignmentVerified) blockers.push("SOURCE_EAU_OU_MELANGE_NON_ATTRIBUE");
  // Une analyse qualifiée ne prouve pas un flux disponible; les mesures de volume, profondeur exploitée,
  // et le modèle d'accès doivent être validés dans un second niveau.
  return {status:blockers.length ? "QUARANTAINE" : "QUALIFIE", eligibleForBalance:false,
    reason:blockers.length ? blockers : ["ANALYSE_QUALIFIEE_PAS_CONTRIBUTION_EFFECTIVE"]};
}

type ExecutionRecord = { id: string; farm_id: string; parcel_id: string; kind: string;
  status: string; payload?: Record<string,unknown> };
type ExecutionHeader = { id: string; farm_id: string; module_record_id?: string|null; task_id?: string|null;
  executed_at?: string; executed_by?: string; rejected?: boolean; actual_quantity?: number|null; actual_unit?: string|null };
type ActualLine = { lineId: string; executionId: string; productKey: string; lotId: string;
  labelEvidenceId: string; applicationEvidenceId: string; qty: number; unit: "kg" | "L";
  densityKgPerL?: number; status: "MESURE_VERIFIEE" | "DECLARE" | "PREVU"; reviewedBy?: string;
};
export function classifyApplication(program: ExecutionRecord, execution: ExecutionHeader | null, lines: readonly ActualLine[] = []) {
  const note = String(program.payload?.executionNote ?? "");
  if (program.status === "annule" || execution?.rejected) return { status: "ANNULE_OU_REJETE", eligible: false, reasons:["ANNULE_OU_REJETE"] };
  if (program.status !== "execute") return { status: "PREVU", eligible:false, reasons:["AUCUNE_EXECUTION_CONFIRMEE"] };
  // Un historique validé peut être qualifié manuellement avec une nouvelle preuve; le marqueur seul
  // n'est jamais une preuve. La qualification proposée ne récrit pas le statut existant.
  const retrospective = /historique|r[ée]tro/i.test(note);
  if (!execution || execution.module_record_id !== program.id || execution.farm_id !== program.farm_id ||
      !execution.executed_at || !execution.executed_by || execution.task_id) {
    return {status: retrospective ? "VALIDE_RETROACTIVEMENT" : "DECLARE", eligible:false,
      reasons:["ENTETE_EXECUTION_INCOMPLET_OU_ABSENT"]};
  }
  const blockers: string[] = [];
  if (lines.length === 0) blockers.push("QUANTITES_PRODUITS_NON_DOCUMENTEES");
  if (new Set(lines.map(l=>l.lineId)).size !== lines.length) blockers.push("LIGNES_DOUBLON");
  for (const l of lines) {
    if (l.executionId !== execution.id || !l.lineId || !l.productKey || !l.lotId || !l.labelEvidenceId ||
        !l.applicationEvidenceId || !l.reviewedBy || l.status !== "MESURE_VERIFIEE" ||
        !Number.isFinite(l.qty) || l.qty <= 0 || (l.unit !== "kg" && l.unit !== "L") ||
        (l.unit === "L" && (!Number.isFinite(l.densityKgPerL) || !(l.densityKgPerL!>0)))) blockers.push("LIGNE_NON_QUALIFIEE");
  }
  return {status:blockers.length ? (retrospective ? "VALIDE_RETROACTIVEMENT" : "DECLARE") : "EXECUTE_MESURE_VERIFIE",
    eligible:!blockers.length, reasons:[...new Set(blockers)]};
}
export function grossElementKg(massKg: number, assayPct: number, form: "N"|"P"|"P2O5"|"K"|"K2O"|"Ca"|"CaO"|"Mg"|"MgO"|"S", assayEvidenceQualified: boolean) {
  const factors: Record<string,number> = {N:1,P:1,P2O5:.436,K:1,K2O:.830,Ca:1,CaO:.715,Mg:1,MgO:.603,S:1};
  if (!assayEvidenceQualified || !Number.isFinite(massKg) || massKg<0 || !Number.isFinite(assayPct) || assayPct<0 || assayPct>100 || !(form in factors)) return null;
  return massKg * assayPct / 100 * factors[form];
}
export function costCoverage(lines: readonly {
    lineId:string; applicationQualified:boolean; quantity:number|null; unit:string;
    price:number|null; priceUnit:string|null; priceEvidenceKind:"FACTURE_REELLE"|"AUTO_HISTORIQUE"|"CATALOGUE"|"INCONNU";
    priceEvidenceId?:string; verifiedZero?:boolean; }[], historyComplete:boolean, explicitZeroEvidenceId?:string) {
  let totalKnown = 0, counted = 0;
  const blockers: string[] = [];
  const seen = new Set<string>();
  if (!historyComplete) blockers.push("COUVERTURE_HISTORIQUE_INCOMPLETE");
  for (const l of lines) {
    if (seen.has(l.lineId) || !l.lineId) { blockers.push("LIGNE_DOUBLON"); continue; }
    seen.add(l.lineId);
    if (!l.applicationQualified) { blockers.push("APPLICATION_NON_VERIFIEE"); continue; }
    if (l.quantity===null || !Number.isFinite(l.quantity) || l.quantity<0 || !l.unit ||
        l.price===null || !Number.isFinite(l.price) || l.price<0 || (l.price===0 && !l.verifiedZero) ||
        l.priceUnit!==l.unit || l.priceEvidenceKind!=="FACTURE_REELLE" || !l.priceEvidenceId) {
      blockers.push("PRIX_OU_QUANTITE_NON_QUALIFIE"); continue;
    }
    counted++;totalKnown+=l.quantity*l.price;
  }
  if (!lines.length && !explicitZeroEvidenceId) blockers.push("AUCUNE_LIGNE_VERIFIEE");
  return { totalKnown:counted===0 && !explicitZeroEvidenceId ? null : totalKnown, totalComplete:blockers.length===0 ? totalKnown : null,
    coverageStatus:blockers.length ? "INCOMPLET" : "COMPLET", blockers:[...new Set(blockers)],counted };
}
export const LEGACY_DESTRUCTIVE_BLOCK =
  "Opération suspendue : historique protégé. Sauvegarde restaurée, rapprochement et transaction de remplacement non qualifiés.";
export function assertLegacyDestructiveBlocked(): never {
  // Candidat P0 : pas de bouton de contournement, pas de validation fictionnelle d’une sauvegarde.
  throw new Error(LEGACY_DESTRUCTIVE_BLOCK);
}
