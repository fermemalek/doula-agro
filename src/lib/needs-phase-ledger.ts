import { computeFourBooksBalance, type Interval } from "./va-strategy-engine";
import type { DraftBookBContribution } from "./needs-draft-store";

/**
 * Agrégation stricte par phase et annuelle du Livre B (AG-BESOINS-003).
 * - Réconcilie l'ENSEMBLE attendu du calendrier (expectedPhaseCodes) :
 *   - Toute phase attendue absente de phaseNeeds bloque le bilan.
 *   - Toute clé de phaseNeeds hors expectedPhaseCodes (même à 0 et sans contribution) bloque le bilan.
 *   - Toute valeur négative ou non finie dans phaseNeeds bloque le bilan.
 *   - Tout besoin de phase à 0 exige une justification agronomique + source traçable (justifiedZeroPhaseNeeds)
 *     et aucune contribution positive sur cette phase.
 * - Exige l'unité canonique "kg élément/ha" et un modèle annuel qualifié (annualNeedKgPerHa !== null).
 */

export type ZeroPhaseJustification = {
  justification: string;
  sourceRef: string;
};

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

export function isCanonicalElementUnit(unit: string | undefined | null): boolean {
  if (!unit) return false;
  const norm = unit.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return norm === "kg element/ha";
}

export function validateBookBEntry(entry: DraftBookBContribution): { valid: boolean; reason: string | null } {
  const phase = (entry.phaseCode ?? "").trim();
  if (!phase || phase.toUpperCase() === "ALL") {
    return { valid: false, reason: "PHASE_EXPLICITE_REQUISE_PAS_ALL" };
  }
  if (!entry.proofRef?.trim() || !entry.dateOrLot?.trim()) {
    return { valid: false, reason: "PREUVE_ET_DATE_LOT_OBLIGATOIRES" };
  }
  if (!isCanonicalElementUnit(entry.unit)) {
    return { valid: false, reason: "UNITE_NON_CANONIQUE_CONVERSION_REQUISE" };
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
  expectedPhaseCodes?: readonly string[];
  justifiedZeroPhaseNeeds?: Record<string, ZeroPhaseJustification>;
  requiredSources?: string[];
}): AnnualLedgerResult {
  const {
    annualNeedKgPerHa,
    phaseNeeds,
    entries,
    blockedByConflict,
    expectedPhaseCodes,
    justifiedZeroPhaseNeeds = {},
    requiredSources = ["eau", "sol", "fertilisant"],
  } = params;

  const rawNeedKeys = Object.keys(phaseNeeds);
  const hasExpectedCalendar = Boolean(expectedPhaseCodes && expectedPhaseCodes.length > 0);
  const expectedSet = new Set(hasExpectedCalendar ? expectedPhaseCodes! : rawNeedKeys);

  let globalError: string | null = null;

  // 1. Vérifier toutes les clés et valeurs de phaseNeeds (hors calendrier, négatives, non finies, ALL)
  for (const key of rawNeedKeys) {
    const val = phaseNeeds[key];
    if (!key.trim() || key.toUpperCase() === "ALL") {
      globalError = "PHASE_BESOIN_INVALIDE_OU_ALL";
      break;
    }
    if (hasExpectedCalendar && !expectedSet.has(key)) {
      globalError = "PHASE_BESOIN_HORS_CALENDRIER";
      break;
    }
    if (!Number.isFinite(val) || val < 0) {
      globalError = "BESOIN_PHASE_NEGATIF_OU_NON_FINI";
      break;
    }
  }

  // 2. Vérifier doublons globaux, entrée "ALL", ou phase inconnue dans entries
  const seenProofLot = new Set<string>();
  if (!globalError) {
    for (const e of entries) {
      const p = (e.phaseCode ?? "").trim();
      if (!p || p.toUpperCase() === "ALL") {
        globalError = "DOUBLON_PREUVE_LOT_OU_ENTREE_ALL";
        break;
      }
      if (!expectedSet.has(p) || !(p in phaseNeeds)) {
        globalError = "PHASE_INCONNUE_OU_HORS_CALENDRIER";
        break;
      }
      const sig = `${e.proofRef.trim().toLowerCase()}::${(e.dateOrLot ?? "").trim().toLowerCase()}`;
      if (seenProofLot.has(sig)) {
        globalError = "DOUBLON_PREUVE_LOT_OU_ENTREE_ALL";
        break;
      }
      seenProofLot.add(sig);
    }
  }

  // 3. Modèle annuel qualifié requis
  const missingAnnualModel = annualNeedKgPerHa === null || !Number.isFinite(annualNeedKgPerHa) || annualNeedKgPerHa <= 0;

  const allTargetCodes = hasExpectedCalendar ? [...expectedPhaseCodes!] : rawNeedKeys;
  const phaseResults: Record<string, PhaseLedgerResult> = {};

  for (const code of allTargetCodes) {
    const hasKey = Object.prototype.hasOwnProperty.call(phaseNeeds, code);
    const phaseNeed = hasKey ? phaseNeeds[code] : null;
    const phaseEntries = entries.filter((e) => e.phaseCode === code);

    if (blockedByConflict || globalError || missingAnnualModel) {
      phaseResults[code] = {
        phaseCode: code,
        phaseNeedKgPerHa: phaseNeed,
        status: "INCONNU_BLOQUE",
        diagnostic: blockedByConflict
          ? "CONFLIT_BLOQUANT"
          : globalError
            ? globalError
            : "MODELE_ABSORPTION_ANNUEL_NON_VALIDE",
        remainingInterval: null,
        surplusInterval: null,
        validEntriesCount: 0,
      };
      continue;
    }

    if (!hasKey || phaseNeed === null) {
      phaseResults[code] = {
        phaseCode: code,
        phaseNeedKgPerHa: null,
        status: "INCONNU_BLOQUE",
        diagnostic: "PHASE_ATTENDUE_MANQUANTE",
        remainingInterval: null,
        surplusInterval: null,
        validEntriesCount: 0,
      };
      continue;
    }

    // Cas besoin de phase === 0 : exige justification agronomique + source traçable ET aucune contribution positive
    if (phaseNeed === 0) {
      const j = justifiedZeroPhaseNeeds[code];
      const hasValidJustif = Boolean(j?.justification?.trim() && j?.sourceRef?.trim());
      const hasPositiveContrib = phaseEntries.some((e) => e.low > 0 || e.high > 0);
      if (!hasValidJustif || hasPositiveContrib) {
        phaseResults[code] = {
          phaseCode: code,
          phaseNeedKgPerHa: 0,
          status: "INCONNU_BLOQUE",
          diagnostic: hasPositiveContrib
            ? "CONTRIBUTION_POSITIVE_SUR_PHASE_BESOIN_ZERO"
            : "BESOIN_PHASE_ZERO_NON_JUSTIFIE",
          remainingInterval: null,
          surplusInterval: null,
          validEntriesCount: 0,
        };
      } else {
        phaseResults[code] = {
          phaseCode: code,
          phaseNeedKgPerHa: 0,
          status: "EQUILIBRE_CONDITIONNEL",
          diagnostic: "BESOIN_PHASE_ZERO_JUSTIFIE",
          remainingInterval: { low: 0, high: 0 },
          surplusInterval: { low: 0, high: 0 },
          validEntriesCount: phaseEntries.length,
        };
      }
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

  // 4. Agrégation annuelle : uniquement si aucune erreur globale, modèle annuel qualifié, TOUTES les phases attendues réconciliées et complètes
  if (blockedByConflict || globalError || missingAnnualModel || allTargetCodes.length === 0) {
    return {
      annualNeedKgPerHa,
      status: "INCONNU_BLOQUE",
      diagnostic: blockedByConflict
        ? "CONFLIT_BLOQUANT"
        : globalError
          ? globalError
          : missingAnnualModel
            ? "MODELE_ABSORPTION_ANNUEL_NON_VALIDE"
            : "PHASES_OU_BESOIN_ANNUEL_INCOMPLETS",
      remainingInterval: null,
      surplusInterval: null,
      phaseResults,
    };
  }

  const allPhasesComplete = allTargetCodes.every(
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

  const sumPhaseNeeds = allTargetCodes.reduce((s, c) => s + (phaseNeeds[c] ?? 0), 0);
  if (Math.abs(sumPhaseNeeds - annualNeedKgPerHa!) > 1e-6) {
    return {
      annualNeedKgPerHa,
      status: "INCONNU_BLOQUE",
      diagnostic: "SOMME_BESOINS_PHASES_DIFFERENTE_DU_BESOIN_ANNUEL",
      remainingInterval: null,
      surplusInterval: null,
      phaseResults,
    };
  }

  const remLow = allTargetCodes.reduce((s, c) => s + phaseResults[c].remainingInterval!.low, 0);
  const remHigh = allTargetCodes.reduce((s, c) => s + phaseResults[c].remainingInterval!.high, 0);
  const surLow = allTargetCodes.reduce((s, c) => s + (phaseResults[c].surplusInterval?.low ?? 0), 0);
  const surHigh = allTargetCodes.reduce((s, c) => s + (phaseResults[c].surplusInterval?.high ?? 0), 0);

  return {
    annualNeedKgPerHa,
    status:
      remLow === 0 && remHigh === 0
        ? "EQUILIBRE_CONDITIONNEL"
        : remLow <= 0 && remHigh >= 0
          ? "INDETERMINE_CHEVAUCHE_ZERO"
          : "BILAN_QUALIFIE",
    diagnostic:
      remLow === 0 && remHigh === 0
        ? "EQUILIBRE_CONDITIONNEL"
        : remLow <= 0 && remHigh >= 0
          ? "INDETERMINE_CHEVAUCHE_ZERO"
          : "DEFICIT_A_EXAMINER",
    remainingInterval: { low: remLow, high: remHigh },
    surplusInterval: { low: surLow, high: surHigh },
    phaseResults,
  };
}
