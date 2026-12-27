import { isValidCalendarDateIso, validateLabSample } from "./va-strategy-engine";
import type { EauAnalyse, SolAnalyse } from "@/data/analyses";

/**
 * VA-RECTIF-LOCAL-001 (contrôle final Bilal) — Lecture seule stricte des données existantes.
 * - Réutilise SOL_PAR_PARCELLE / EAU_DEFAULT comme ARCHIVE_INDICATIVE quand useModuleRecords est vide,
 *   sans jamais les promouvoir ni les préremplir en calculable.
 * - Aucune date inventée (pas de 2026-01-01), pas de unitsConfirmed=true ni méthode supposée par défaut.
 * - Reconnaissance du vrai format SolAnalyse/EauAnalyse (JJ/MM/AAAA, virgule décimale, chlorure/bicarbonate).
 * - Conversion ECw uniquement par unité déclarée explicite (jamais heuristique > 50).
 * - Aucune sélection arbitraire du premier résultat en cas de versions/forages multiples.
 * - Apport exécuté qualifié uniquement avec quantité effective > 0, unité, lot, preuve et réconciliation.
 */

export type ExistingRecordStatus =
  | "VALIDEE"
  | "DOCUMENTEE_NON_QUALIFIEE"
  | "ARCHIVE_INDICATIVE"
  | "CONFLIT_BLOQUE"
  | "INCONNU";

export type ExtractedSoilSummary = {
  id: string;
  dateRaw: string | null;
  dateIso: string | null;
  source: string;
  method: string | null;
  conclusion: string | null;
  status: ExistingRecordStatus;
  conflictReasons: string[];
  identityCertain: boolean;
  ph: number | null;
  ceRaw: number | null;
  ceUnit: string | null;
  calcaireActif: number | null;
  potassium: number | null;
  calcium: number | null;
  cec: number | null;
  matiereOrg: number | null;
};

export type ExtractedWaterSummary = {
  id: string;
  dateRaw: string | null;
  dateIso: string | null;
  source: string;
  method: string | null;
  conclusion: string | null;
  status: ExistingRecordStatus;
  conflictReasons: string[];
  identityCertain: boolean;
  ph: number | null;
  ceRaw: number | null;
  ceUnit: string | null;
  ecwDsM: number | null;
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
  prefillOrigin: string;
};

export function parseDateToIso(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fr = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const candidate = fr ? `${fr[3]}-${fr[2]}-${fr[1]}` : trimmed.slice(0, 10);
  return isValidCalendarDateIso(candidate) ? candidate : null;
}

export function parseLocaleNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const t = v.trim();
    if (!t || t === "—" || t === "-") return null;
    const normalized = t.replace(",", ".");
    if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
    const n = Number(normalized);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** Conversion ECw en dS/m UNIQUEMENT si l'unité est explicitement déclarée et reconnue (jamais d'heuristique > 50). */
export function convertCeToDsMByDeclaredUnit(raw: number | null, declaredUnit: string | null): number | null {
  if (raw === null || !Number.isFinite(raw) || raw < 0 || !declaredUnit) return null;
  const u = declaredUnit.trim().toLowerCase().replace("μ", "µ");
  if (u === "ds/m" || u === "ms/cm") return raw;
  if (u === "µs/cm" || u === "us/cm") return Number((raw / 1000).toFixed(3));
  return null;
}

export function extractExistingSoilRecords(
  parcelId: string,
  records: readonly Record<string, unknown>[],
  indicativeFallback?: SolAnalyse | null
): ExtractedSoilSummary[] {
  if (records.length === 0 && indicativeFallback) {
    const dateRaw = str(indicativeFallback.date) || null;
    const dateIso = parseDateToIso(dateRaw);
    const isConflictParcel = parcelId === "nablara" || parcelId === "redix25";
    const provenanceNote =
      parcelId === "p1" || parcelId === "p2"
        ? "Archive indicative analyses.ts (valeurs recopiées — P1/P2 sans analyse certifiée)"
        : isConflictParcel
          ? "Archive indicative analyses.ts (identité P5/P6 en conflit documentaire)"
          : parcelId === "p3" || parcelId === "p4"
            ? "Archive indicative analyses.ts (rattachement P3/P4 probable uniquement)"
            : "Archive indicative analyses.ts (rattachement non certifié)";
    return [
      {
        id: `indicatif-sol-${parcelId}`,
        dateRaw,
        dateIso,
        source: "Référence préremplie analyses.ts",
        method: "pH (1/5), CE (µS/cm) — méthode/horizon à confirmer",
        conclusion: provenanceNote,
        status: isConflictParcel ? "CONFLIT_BLOQUE" : "ARCHIVE_INDICATIVE",
        conflictReasons: isConflictParcel ? ["CONFLIT_IDENTITE_P5_P6_ARCHIVE_INDICATIVE"] : [],
        identityCertain: false,
        ph: parseLocaleNumber(indicativeFallback.ph),
        ceRaw: parseLocaleNumber(indicativeFallback.ce),
        ceUnit: "µS/cm",
        calcaireActif: parseLocaleNumber(indicativeFallback.calcaireActif),
        potassium: parseLocaleNumber(indicativeFallback.potassium),
        calcium: parseLocaleNumber(indicativeFallback.calcium),
        cec: parseLocaleNumber(indicativeFallback.cec),
        matiereOrg: parseLocaleNumber(indicativeFallback.matiereOrg),
      },
    ];
  }

  return records.map((r, idx) => {
    const id = str(r.id) || `sol-${idx + 1}`;
    const dateRaw = str(r.date) || null;
    const dateIso = parseDateToIso(dateRaw);
    const source = str(r.source) || str(r.labLabel) || str(r.sampleId) || "Archive AnalyseModule";
    const method = str(r.method) || str(r.labMethod) || null;
    const conclusion = str(r.conclusion) || str(r.notes) || null;
    const qual = str(r.agroQualification).toUpperCase();
    const labLabel = str(r.labLabel) || source;
    const receptionIso = parseDateToIso(r.receptionDate) ?? dateIso;
    const releaseIso = parseDateToIso(r.releaseDate);
    const ecMethodConfirmed = r.ecMethodConfirmed === true;
    const horizonDocumented = Boolean(r.horizon ?? r.horizonCm);
    const unitsConfirmed = r.unitsConfirmed === true;
    const proofId = str(r.proofId) || str(r.evidenceId);
    const identityConfirmed = r.identityConfirmed === true;

    const labCheck = validateLabSample({
      canonicalParcelId: parcelId,
      labLabel,
      receptionDateIso: receptionIso ?? "",
      releaseDateIso: releaseIso ?? "",
      ecMethodConfirmed,
      horizonDocumented,
      unitsConfirmed,
      proofId,
      kUnitContradictory: Boolean(r.kUnitContradictory),
    });

    const hardConflict = labCheck.reasons.some(
      (reason) =>
        reason.startsWith("IDENTITE_LABO_CONTRADICTOIRE") ||
        reason === "DATES_LABO_INCOHERENTES_LIBERATION_AVANT_RECEPTION" ||
        reason === "UNITE_K_CONTRADICTOIRE"
    );

    const hasMissingDate = !receptionIso || (Boolean(str(r.releaseDate)) && !releaseIso);
    let status: ExistingRecordStatus = "DOCUMENTEE_NON_QUALIFIEE";
    if (hardConflict || hasMissingDate) status = "CONFLIT_BLOQUE";
    else if (qual === "VALIDE" && identityConfirmed && !labCheck.blocked) status = "VALIDEE";
    else if (qual === "INDICATIF") status = "ARCHIVE_INDICATIVE";

    const conflictReasons = [
      ...(hardConflict ? labCheck.reasons : []),
      ...(hasMissingDate ? ["DATE_ABSENTE_OU_INVALIDE"] : []),
    ];

    return {
      id,
      dateRaw,
      dateIso,
      source,
      method,
      conclusion,
      status,
      conflictReasons,
      identityCertain: identityConfirmed && Boolean(proofId) && !hardConflict && !hasMissingDate && unitsConfirmed && ecMethodConfirmed,
      ph: parseLocaleNumber(r.ph),
      ceRaw: parseLocaleNumber(r.ce),
      ceUnit: str(r.ceUnit) || null,
      calcaireActif: parseLocaleNumber(r.calcaireActif),
      potassium: parseLocaleNumber(r.potassium),
      calcium: parseLocaleNumber(r.calcium),
      cec: parseLocaleNumber(r.cec),
      matiereOrg: parseLocaleNumber(r.matiereOrg),
    };
  });
}

export function extractExistingWaterRecords(
  records: readonly Record<string, unknown>[],
  indicativeFallback?: EauAnalyse | null
): ExtractedWaterSummary[] {
  if (records.length === 0 && indicativeFallback) {
    const dateRaw = str(indicativeFallback.date) || null;
    const ceRaw = parseLocaleNumber(indicativeFallback.ce);
    return [
      {
        id: "indicatif-eau-default",
        dateRaw,
        dateIso: parseDateToIso(dateRaw),
        source: `${str(indicativeFallback.source) || "Forage"} (référence préremplie analyses.ts)`,
        method: "Bulletin indicatif — non attribué automatiquement à toutes les parcelles",
        conclusion: "Archive indicative non reliée à la parcelle (volume réel et mélange bassin à confirmer).",
        status: "ARCHIVE_INDICATIVE",
        conflictReasons: [],
        identityCertain: false,
        ph: parseLocaleNumber(indicativeFallback.ph),
        ceRaw,
        ceUnit: "µS/cm",
        ecwDsM: convertCeToDsMByDeclaredUnit(ceRaw, "µS/cm"),
        ca: parseLocaleNumber(indicativeFallback.calcium),
        mg: parseLocaleNumber(indicativeFallback.magnesium),
        na: parseLocaleNumber(indicativeFallback.sodium),
        cl: parseLocaleNumber(indicativeFallback.chlorure),
        hco3: parseLocaleNumber(indicativeFallback.bicarbonate),
      },
    ];
  }

  return records.map((r, idx) => {
    const id = str(r.id) || `eau-${idx + 1}`;
    const dateRaw = str(r.date) || null;
    const dateIso = parseDateToIso(dateRaw);
    const source = str(r.source) || str(r.waterSourceId) || "Archive Analyse Eau";
    const method = str(r.method) || null;
    const conclusion = str(r.conclusion) || str(r.notes) || null;
    const qual = str(r.agroQualification).toUpperCase();
    const conflictReasons: string[] = [];

    const receptionIso = parseDateToIso(r.receptionDate) ?? dateIso;
    const releaseIso = parseDateToIso(r.releaseDate);
    if (!receptionIso) conflictReasons.push("DATE_ABSENTE_OU_INVALIDE");
    if (str(r.releaseDate) && !releaseIso) conflictReasons.push("DATE_LIBERATION_INVALIDE");
    if (receptionIso && releaseIso && releaseIso < receptionIso) {
      conflictReasons.push("DATES_LABO_INCOHERENTES_LIBERATION_AVANT_RECEPTION");
    }

    const unitsConfirmed = r.unitsConfirmed === true;
    const proofId = str(r.proofId) || str(r.evidenceId);
    const linkedToParcel = r.linkedToParcel === true;

    let status: ExistingRecordStatus = "DOCUMENTEE_NON_QUALIFIEE";
    if (conflictReasons.length > 0) status = "CONFLIT_BLOQUE";
    else if (qual === "VALIDE" && linkedToParcel && unitsConfirmed && Boolean(proofId) && Boolean(method)) {
      status = "VALIDEE";
    } else if (qual === "INDICATIF" || !linkedToParcel) {
      status = "ARCHIVE_INDICATIVE";
    }

    const ceRaw = parseLocaleNumber(r.ce);
    const ceUnit = str(r.ceUnit) || null;
    const ecwDsM = convertCeToDsMByDeclaredUnit(ceRaw, ceUnit);

    return {
      id,
      dateRaw,
      dateIso,
      source,
      method,
      conclusion,
      status,
      conflictReasons,
      identityCertain: linkedToParcel && unitsConfirmed && Boolean(proofId) && Boolean(method) && conflictReasons.length === 0,
      ph: parseLocaleNumber(r.ph),
      ceRaw,
      ceUnit,
      ecwDsM,
      ca: parseLocaleNumber(r.ca ?? r.calcium),
      mg: parseLocaleNumber(r.mg ?? r.magnesium),
      na: parseLocaleNumber(r.na ?? r.sodium),
      cl: parseLocaleNumber(r.cl ?? r.chlorure ?? r.chlorures),
      hco3: parseLocaleNumber(r.hco3 ?? r.bicarbonate ?? r.bicarbonates),
    };
  });
}

/** Ne qualifie un apport exécuté que s'il comporte quantité effective > 0, unité, lot, preuve et réconciliation. */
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
    const hasLot = Boolean(str(rec.lotId));
    const hasUnit = Boolean(str(rec.unit));
    const qty = parseLocaleNumber(rec.effectiveQuantity ?? rec.quantity);
    const reconciled = rec.reconciled === true;
    if (state === "execute" && hasProof && hasLot && hasUnit && qty !== null && qty > 0 && reconciled) {
      executedQualifiedCount++;
    } else {
      plannedOrArchiveCount++;
    }
  }
  return {
    executedQualifiedCount,
    plannedOrArchiveCount,
    irrigationCount: params.irrigation.length,
    amendementCount: params.amendement.length,
  };
}

/**
 * Préremplissage non-ressaisie UNIQUEMENT si :
 * - Aucun conflit bloquant
 * - Aucune ambiguïté de versions/forages multiples (pas de sélection arbitraire du 1er résultat)
 * - Identité certaine (identityCertain === true)
 */
export function buildSafePrefillFromExisting(params: {
  soilRecords: readonly ExtractedSoilSummary[];
  waterRecords: readonly ExtractedWaterSummary[];
}): { prefill: SafePrefillValues | null; blockedByConflict: boolean; reasons: string[] } {
  const soilConflicts = params.soilRecords.flatMap((s) => s.conflictReasons);
  const waterConflicts = params.waterRecords.flatMap((w) => w.conflictReasons);
  const reasons = [...soilConflicts, ...waterConflicts];

  if (params.soilRecords.length > 1) {
    reasons.push("VERSIONS_SOL_MULTIPLES_A_ARBITRER");
  }
  if (params.waterRecords.length > 1) {
    reasons.push("SOURCES_EAU_MULTIPLES_A_ARBITRER");
  }

  if (reasons.length > 0) {
    return { prefill: null, blockedByConflict: true, reasons };
  }

  const certainSoil = params.soilRecords.length === 1 && params.soilRecords[0].identityCertain ? params.soilRecords[0] : null;
  const certainWater = params.waterRecords.length === 1 && params.waterRecords[0].identityCertain ? params.waterRecords[0] : null;

  if (!certainSoil && !certainWater) {
    return { prefill: null, blockedByConflict: false, reasons: [] };
  }

  return {
    blockedByConflict: false,
    reasons: [],
    prefill: {
      soilPh: certainSoil?.ph ?? null,
      soilLabProofRef: certainSoil ? `${certainSoil.source} (${certainSoil.dateRaw ?? "date inconnue"})` : null,
      waterCaMgL: certainWater?.ca ?? null,
      waterMgMgL: certainWater?.mg ?? null,
      waterNaMgL: certainWater?.na ?? null,
      waterClMgL: certainWater?.cl ?? null,
      waterEcDsM: certainWater?.ecwDsM ?? null,
      waterProofRef: certainWater ? `${certainWater.source} (${certainWater.dateRaw ?? "date inconnue"})` : null,
      prefillOrigin: "Données déjà présentes (documenté / non qualifié — contrôle humain requis)",
    },
  };
}
