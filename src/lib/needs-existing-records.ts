import { isValidCalendarDateIso, validateLabSample } from "./va-strategy-engine";

/**
 * VA-RECTIF-LOCAL-001 — Lecture seule des données déjà présentes dans Doula Agro.
 * Relie les vrais enregistrements (analyse-sol, analyse-eau, irrigation, fertilisation, amendement)
 * sans duplication ni écriture, affiche provenance/méthode/statut/conclusion/conflits,
 * et préremplit en "documenté / non qualifié" UNIQUEMENT si l'identité est certaine.
 */

export type ExistingRecordStatus =
  | "VALIDEE"
  | "DOCUMENTEE_NON_QUALIFIEE"
  | "ARCHIVE_INDICATIVE"
  | "CONFLIT_BLOQUE"
  | "INCONNU";

export type ExtractedSoilSummary = {
  id: string;
  date: string;
  source: string;
  method: string;
  conclusion: string | null;
  status: ExistingRecordStatus;
  conflictReasons: string[];
  ph: number | null;
  ce: number | null;
  calcaireActif: number | null;
  potassium: number | null;
  cec: number | null;
  matiereOrg: number | null;
};

export type ExtractedWaterSummary = {
  id: string;
  date: string;
  source: string;
  method: string;
  conclusion: string | null;
  status: ExistingRecordStatus;
  conflictReasons: string[];
  ph: number | null;
  ce: number | null;
  ca: number | null;
  mg: number | null;
  na: number | null;
  cl: number | null;
  hco3: number | null;
};

export type ExistingInputsSummary = {
  executedQualifiedCount: number;
  plannedOrArchiveCount: number;
  irrigationCount: number;
  amendementCount: number;
};

export type SafePrefillValues = {
  soilPh: number | null;
  soilLabProofRef: string | null;
  waterCaMgL: number | null;
  waterMgMgL: number | null;
  waterNaMgL: number | null;
  waterClMgL: number | null;
  waterEcDsM: number | null;
  waterProofRef: string | null;
  prefillOrigin: string | null;
};

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const cleaned = v.trim().replace(",", ".").replace(/[^\d.-]/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function extractExistingSoilRecords(
  parcelId: string,
  records: readonly Record<string, unknown>[]
): ExtractedSoilSummary[] {
  return records.map((r, idx) => {
    const id = str(r.id) || `sol-${idx + 1}`;
    const date = str(r.date) || "Date non renseignée";
    const source = str(r.source) || str(r.labLabel) || str(r.sampleId) || "Archive AnalyseModule";
    const method = str(r.method) || str(r.labMethod) || "Méthode non précisée";
    const conclusion = str(r.conclusion) || str(r.notes) || null;
    const qual = str(r.agroQualification).toUpperCase();
    const labLabel = str(r.labLabel) || source;
    const receptionDate = str(r.receptionDate) || (isValidCalendarDateIso(date) ? date : "2026-01-01");
    const releaseDate = str(r.releaseDate) || receptionDate;

    const labCheck = validateLabSample({
      canonicalParcelId: parcelId,
      labLabel,
      receptionDateIso: receptionDate,
      releaseDateIso: releaseDate,
      ecMethodConfirmed: Boolean(r.ecMethodConfirmed ?? (method !== "Méthode non précisée")),
      horizonDocumented: Boolean(r.horizon ?? r.horizonCm),
      unitsConfirmed: Boolean(r.unitsConfirmed ?? true),
      proofId: str(r.proofId) || str(r.evidenceId) || (qual === "VALIDE" ? id : ""),
      kUnitContradictory: Boolean(r.kUnitContradictory),
    });

    const hardConflict = labCheck.reasons.some(
      (reason) =>
        reason.startsWith("IDENTITE_LABO_CONTRADICTOIRE") ||
        reason.startsWith("DATES_LABO_") ||
        reason === "UNITE_K_CONTRADICTOIRE"
    );

    let status: ExistingRecordStatus = "DOCUMENTEE_NON_QUALIFIEE";
    if (hardConflict) status = "CONFLIT_BLOQUE";
    else if (qual === "VALIDE" && !labCheck.blocked) status = "VALIDEE";
    else if (qual === "INDICATIF") status = "ARCHIVE_INDICATIVE";

    return {
      id,
      date,
      source,
      method,
      conclusion,
      status,
      conflictReasons: hardConflict ? labCheck.reasons : [],
      ph: num(r.ph),
      ce: num(r.ce),
      calcaireActif: num(r.calcaireActif),
      potassium: num(r.potassium),
      cec: num(r.cec),
      matiereOrg: num(r.matiereOrg),
    };
  });
}

export function extractExistingWaterRecords(
  records: readonly Record<string, unknown>[]
): ExtractedWaterSummary[] {
  return records.map((r, idx) => {
    const id = str(r.id) || `eau-${idx + 1}`;
    const date = str(r.date) || "Date non renseignée";
    const source = str(r.source) || str(r.waterSourceId) || "Archive Analyse Eau";
    const method = str(r.method) || "Bulletin eau";
    const conclusion = str(r.conclusion) || str(r.notes) || null;
    const qual = str(r.agroQualification).toUpperCase();
    const conflictReasons: string[] = [];

    const receptionDate = str(r.receptionDate);
    const releaseDate = str(r.releaseDate);
    if (receptionDate && releaseDate && isValidCalendarDateIso(receptionDate) && isValidCalendarDateIso(releaseDate) && releaseDate < receptionDate) {
      conflictReasons.push("DATES_LABO_INCOHERENTES_LIBERATION_AVANT_RECEPTION");
    }

    let status: ExistingRecordStatus = "DOCUMENTEE_NON_QUALIFIEE";
    if (conflictReasons.length > 0) status = "CONFLIT_BLOQUE";
    else if (qual === "VALIDE") status = "VALIDEE";
    else if (qual === "INDICATIF") status = "ARCHIVE_INDICATIVE";

    const rawCe = num(r.ce);
    // Si CE exprimée en µS/cm (> 50), convertir en dS/m pour l'indicateur ECw
    const ecwDsM = rawCe !== null ? (rawCe > 50 ? Number((rawCe / 1000).toFixed(3)) : rawCe) : null;

    return {
      id,
      date,
      source,
      method,
      conclusion,
      status,
      conflictReasons,
      ph: num(r.ph),
      ce: ecwDsM,
      ca: num(r.ca ?? r.calcium),
      mg: num(r.mg ?? r.magnesium),
      na: num(r.na ?? r.sodium),
      cl: num(r.cl ?? r.chlorures),
      hco3: num(r.hco3 ?? r.bicarbonates),
    };
  });
}

export function summarizeExistingInputs(params: {
  fertilisation: readonly Record<string, unknown>[];
  irrigation: readonly Record<string, unknown>[];
  amendement: readonly Record<string, unknown>[];
}): ExistingInputsSummary {
  let executedQualifiedCount = 0;
  let plannedOrArchiveCount = 0;
  for (const rec of params.fertilisation) {
    const state = str(rec.status).toLowerCase();
    const hasProof = Boolean(str(rec.proofId) || str(rec.evidenceId));
    if (state === "execute" && hasProof) executedQualifiedCount++;
    else plannedOrArchiveCount++;
  }
  return {
    executedQualifiedCount,
    plannedOrArchiveCount,
    irrigationCount: params.irrigation.length,
    amendementCount: params.amendement.length,
  };
}

/**
 * Préremplissage non-ressaisie UNIQUEMENT si l'identité est certaine (aucun conflit bloquant).
 * Ne promeut jamais automatiquement une archive en donnée qualifiée.
 */
export function buildSafePrefillFromExisting(params: {
  soilRecords: readonly ExtractedSoilSummary[];
  waterRecords: readonly ExtractedWaterSummary[];
}): { prefill: SafePrefillValues | null; blockedByConflict: boolean; reasons: string[] } {
  const soilConflicts = params.soilRecords.flatMap((s) => s.conflictReasons);
  const waterConflicts = params.waterRecords.flatMap((w) => w.conflictReasons);
  const allConflicts = [...soilConflicts, ...waterConflicts];
  if (allConflicts.length > 0) {
    return { prefill: null, blockedByConflict: true, reasons: allConflicts };
  }

  const bestSoil = params.soilRecords.find((s) => s.status === "VALIDEE" || s.status === "DOCUMENTEE_NON_QUALIFIEE") ?? null;
  const bestWater = params.waterRecords.find((w) => w.status === "VALIDEE" || w.status === "DOCUMENTEE_NON_QUALIFIEE") ?? null;

  if (!bestSoil && !bestWater) {
    return { prefill: null, blockedByConflict: false, reasons: [] };
  }

  return {
    blockedByConflict: false,
    reasons: [],
    prefill: {
      soilPh: bestSoil?.ph ?? null,
      soilLabProofRef: bestSoil ? `${bestSoil.source} (${bestSoil.date})` : null,
      waterCaMgL: bestWater?.ca ?? null,
      waterMgMgL: bestWater?.mg ?? null,
      waterNaMgL: bestWater?.na ?? null,
      waterClMgL: bestWater?.cl ?? null,
      waterEcDsM: bestWater?.ce ?? null,
      waterProofRef: bestWater ? `${bestWater.source} (${bestWater.date})` : null,
      prefillOrigin: "Données déjà présentes (documenté / non qualifié — contrôle humain requis)",
    },
  };
}
