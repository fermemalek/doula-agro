import { computeFourBooksBalance, type Interval } from "./va-strategy-engine";
import type { DraftBookBContribution } from "./needs-draft-store";

/**
 * Agrégation stricte par phase et annuelle du Livre B (AG-BESOINS-003).
 * - Phase choisie = besoin spécifique de cette phase (jamais le besoin annuel).
 * - Annuel = agrégation cohérente des phases complètes uniquement.
 * - Ne mélange jamais une entrée "ALL" avec les phases.
 * - Rejette tout doublon d'une même preuve + date/lot ou source physique.
 * - Exige valeur brute >= assimilable max >= assimilable min >= 0, unité, preuve, date/lot.
 */

export type PhaseLedgerResult = {
  phaseCode: string;
  phaseNeedKgPerHa: number | null;
  status: "BILAN_QUALIFIE" | "EQUILIBRE_CONDITIONNEL" | "INDETERMINE_CHEVAUCHE_ZERO" | "INCONNU_BLOQUE";
  diagnostic: string;
  remainingInterval: Interval | null;
  surplusInterval: Interval | null;
  validEntriesCount: number;
};

export type AnnualLedgerResult = {
  annualNeedKgPerHa: number | null;
  status: "BILAN_QUALIFIE" | "EQUILIBRE_CONDITIONNEL" | "INDETERMINE_CHEVAUCHE_ZERO" | "INCONNU_BLOQUE";
  diagnostic: string;
  remainingInterval: Interval | null;
  surplusInterval: Interval | null;
  phaseResults: Record<string, PhaseLedgerResult>;
};

export function validateBookBEntry(entry: DraftBookBContribution): { valid: boolean; reason: string | null } {
  const phase = (entry.phaseCode ?? "").trim();
  if (!phase || phase.toUpperCase() === "ALL") {
    return { valid: false, reason: "PHASE_EXPLICITE_REQUISE_PAS_ALL" };
  }
  if (!entry.proofRef?.trim() || !entry.dateOrLot?.trim()) {
    return { valid: false, reason: "PREUVE_ET_DATE_LOT_OBLIGATOIRES" };
  }
  if (!entry.unit?.trim()) {
    return { valid: false, reason: "UNITE_OBLIGATOIRE" };
  }
  if (!Number.isFinite(entry.low) || !Number.isFinite(entry.high) || entry.low < 0 || entry.low > entry.high) {
    return { valid: false, reason: "INTERVALLE_ASSIMILABLE_INVALIDE" };
  }
  if (typeof entry.grossValue !== "number" || !Number.isFinite(entry.grossValue) || entry.grossValue < entry.high) {
    return { valid: false, reason: "VALEUR_BRUTE_DOIT_ETRE_SUP_EGALE_ASSIMILABLE_MAX" };
  }
  if (entry.low === 0 && entry.high === 0 && !entry.zeroJustification?.trim()) {
    return { valid: false, reason: "JUSTIFICATION_ZERO_OBLIGATOIRE" };
  }
  return { valid: true, reason: null };
}

export function computePhaseAndAnnualBooks(params: {
  annualNeedKgPerHa: number | null;
  phaseNeeds: Record<string, number>;
  entries: readonly DraftBookBContribution[];
  blockedByConflict: boolean;
  requiredSources?: string[];
}): AnnualLedgerResult {
  const {
    annualNeedKgPerHa,
    phaseNeeds,
    entries,
    blockedByConflict,
    requiredSources = ["eau", "sol", "fertilisant"],
  } = params;

  const phaseCodes = Object.keys(phaseNeeds).filter(
    (code) => code.trim() && code.toUpperCase() !== "ALL" && Number.isFinite(phaseNeeds[code]) && phaseNeeds[code] > 0
  );

  // Détecter tout doublon global de preuve + date/lot ou d'entrée "ALL" mélangée
  const seenProofLot = new Set<string>();
  let globalDuplicateOrAll = false;
  for (const e of entries) {
    const p = (e.phaseCode ?? "").trim();
    if (!p || p.toUpperCase() === "ALL") {
      globalDuplicateOrAll = true;
      break;
    }
    const sig = `${e.proofRef.trim().toLowerCase()}::${(e.dateOrLot ?? "").trim().toLowerCase()}`;
    if (seenProofLot.has(sig)) {
      globalDuplicateOrAll = true;
      break;
    }
    seenProofLot.add(sig);
  }

  const phaseResults: Record<string, PhaseLedgerResult> = {};

  for (const code of phaseCodes) {
    const phaseNeed = phaseNeeds[code];
    const phaseEntries = entries.filter((e) => e.phaseCode === code);

    if (blockedByConflict || globalDuplicateOrAll) {
      phaseResults[code] = {
        phaseCode: code,
        phaseNeedKgPerHa: phaseNeed,
        status: "INCONNU_BLOQUE",
        diagnostic: blockedByConflict ? "CONFLIT_BLOQUANT" : "DOUBLON_PREUVE_LOT_OU_ENTREE_ALL",
        remainingInterval: null,
        surplusInterval: null,
        validEntriesCount: 0,
      };
      continue;
    }

    const allValid = phaseEntries.every((e) => validateBookBEntry(e).valid);
    if (!allValid) {
      phaseResults[code] = {
        phaseCode: code,
        phaseNeedKgPerHa: phaseNeed,
        status: "INCONNU_BLOQUE",
        diagnostic: "ENTREE_LIVRE_B_INVALIDE",
        remainingInterval: null,
        surplusInterval: null,
        validEntriesCount: 0,
      };
      continue;
    }

    const res = computeFourBooksBalance({
      bookAExternalNeed: { low: phaseNeed, high: phaseNeed },
      bookAOfferAlreadyExternalAbsorption: true,
      requiredSources,
      bookBContributions: phaseEntries.map((e) => ({
        key: e.key,
        sourceType: e.sourceType,
        label: e.label,
        interval: { low: e.low, high: e.high },
        qualified: Boolean(e.qualified),
        isInternalRemobilization: Boolean(e.isInternalRemobilization),
      })),
      bookCReservesMeasured: false,
    });

    phaseResults[code] = {
      phaseCode: code,
      phaseNeedKgPerHa: phaseNeed,
      status: res.status,
      diagnostic: res.diagnostic,
      remainingInterval: res.remainingInterval,
      surplusInterval: res.surplusInterval,
      validEntriesCount: phaseEntries.length,
    };
  }

  // Agrégation annuelle : uniquement si phases configurées, cohérentes avec le besoin annuel, et TOUTES complètes
  if (
    blockedByConflict ||
    globalDuplicateOrAll ||
    annualNeedKgPerHa === null ||
    phaseCodes.length === 0
  ) {
    return {
      annualNeedKgPerHa,
      status: "INCONNU_BLOQUE",
      diagnostic: blockedByConflict
        ? "CONFLIT_BLOQUANT"
        : globalDuplicateOrAll
          ? "DOUBLON_PREUVE_LOT_OU_ENTREE_ALL"
          : "PHASES_OU_BESOIN_ANNUEL_INCOMPLETS",
      remainingInterval: null,
      surplusInterval: null,
      phaseResults,
    };
  }

  const sumPhaseNeeds = phaseCodes.reduce((s, c) => s + phaseNeeds[c], 0);
  if (Math.abs(sumPhaseNeeds - annualNeedKgPerHa) > 1e-6) {
    return {
      annualNeedKgPerHa,
      status: "INCONNU_BLOQUE",
      diagnostic: "SOMME_BESOINS_PHASES_DIFFERENTE_DU_BESOIN_ANNUEL",
      remainingInterval: null,
      surplusInterval: null,
      phaseResults,
    };
  }

  const allPhasesComplete = phaseCodes.every(
    (c) => phaseResults[c].status !== "INCONNU_BLOQUE" && phaseResults[c].remainingInterval !== null
  );
  if (!allPhasesComplete) {
    return {
      annualNeedKgPerHa,
      status: "INCONNU_BLOQUE",
      diagnostic: "PHASE_INCOMPLETE_ANNUEL_BLOQUE",
      remainingInterval: null,
      surplusInterval: null,
      phaseResults,
    };
  }

  const remLow = phaseCodes.reduce((s, c) => s + phaseResults[c].remainingInterval!.low, 0);
  const remHigh = phaseCodes.reduce((s, c) => s + phaseResults[c].remainingInterval!.high, 0);
  const surLow = phaseCodes.reduce((s, c) => s + (phaseResults[c].surplusInterval?.low ?? 0), 0);
  const surHigh = phaseCodes.reduce((s, c) => s + (phaseResults[c].surplusInterval?.high ?? 0), 0);

  return {
    annualNeedKgPerHa,
    status: remLow === 0 && remHigh === 0 ? "EQUILIBRE_CONDITIONNEL" : remLow <= 0 && remHigh >= 0 ? "INDETERMINE_CHEVAUCHE_ZERO" : "BILAN_QUALIFIE",
    diagnostic: remLow === 0 && remHigh === 0 ? "EQUILIBRE_CONDITIONNEL" : remLow <= 0 && remHigh >= 0 ? "INDETERMINE_CHEVAUCHE_ZERO" : "DEFICIT_A_EXAMINER",
    remainingInterval: { low: remLow, high: remHigh },
    surplusInterval: { low: surLow, high: surHigh },
    phaseResults,
  };
}
