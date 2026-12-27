/**
 * AG-BESOINS-002 — Moteur de calculs agronomiques et garde-fous de qualification.
 * Toutes les fonctions sont pures, explicables et sans écriture sur les données réelles.
 */

export type NutrientForm = "N" | "P" | "P2O5" | "K" | "K2O" | "Ca" | "CaO" | "Mg" | "MgO" | "S";
export type ElementSymbol = "N" | "P" | "K" | "Ca" | "Mg" | "S";

export const OXIDE_CONVERSION_FACTORS: Record<NutrientForm, { element: ElementSymbol; divisor: number }> = {
  N: { element: "N", divisor: 1 },
  P: { element: "P", divisor: 1 },
  P2O5: { element: "P", divisor: 2.291 },
  K: { element: "K", divisor: 1 },
  K2O: { element: "K", divisor: 1.205 },
  Ca: { element: "Ca", divisor: 1 },
  CaO: { element: "Ca", divisor: 1.399 },
  Mg: { element: "Mg", divisor: 1 },
  MgO: { element: "Mg", divisor: 1.658 },
  S: { element: "S", divisor: 1 },
};

export function oxideToElement(value: number, form: NutrientForm) {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error("Valeur nutritive invalide (doit être finie et >= 0)");
  }
  const { element, divisor } = OXIDE_CONVERSION_FACTORS[form];
  return {
    element,
    originalForm: form,
    originalValue: value,
    divisor,
    valueKgElement: value / divisor,
  };
}

export type WaterSpecies = "N" | "NO3" | "S" | "SO4" | "Ca" | "Mg" | "K" | "P";

export function calculateWaterContribution(params: {
  concentrationMgPerL: number;
  volumeM3: number;
  species: WaterSpecies;
  efficiencyFactor?: number | null;
}) {
  const { concentrationMgPerL, volumeM3, species, efficiencyFactor } = params;
  if (!Number.isFinite(concentrationMgPerL) || concentrationMgPerL < 0) return null;
  if (!Number.isFinite(volumeM3) || volumeM3 < 0) return null;

  let speciesFactor = 1;
  let element: ElementSymbol;
  if (species === "NO3") {
    speciesFactor = 14 / 62;
    element = "N";
  } else if (species === "SO4") {
    speciesFactor = 32 / 96;
    element = "S";
  } else {
    element = species;
  }

  const grossKgElement = (concentrationMgPerL * speciesFactor * volumeM3) / 1000;
  const hasValidEfficiency =
    typeof efficiencyFactor === "number" &&
    Number.isFinite(efficiencyFactor) &&
    efficiencyFactor >= 0 &&
    efficiencyFactor <= 1;

  return {
    element,
    species,
    speciesFactor,
    grossKgElement,
    effectiveKgElement: hasValidEfficiency ? grossKgElement * efficiencyFactor! : null,
    status: hasValidEfficiency ? ("QUALIFIE" as const) : ("EFFICACITE_A_QUALIFIER" as const),
  };
}

export function calculateSoilStockIndicative(params: {
  mgPerKg: number;
  surfaceHa: number;
  depthM: number;
  bulkDensityKgM3: number;
  wettedFraction: number;
}) {
  const { mgPerKg, surfaceHa, depthM, bulkDensityKgM3, wettedFraction } = params;
  const allValid =
    [mgPerKg, surfaceHa, depthM, bulkDensityKgM3, wettedFraction].every(
      (v) => Number.isFinite(v) && v >= 0
    ) &&
    wettedFraction <= 1 &&
    surfaceHa > 0 &&
    depthM > 0 &&
    bulkDensityKgM3 > 0;
  if (!allValid) return null;
  const stockKg = (mgPerKg * surfaceHa * 10_000 * depthM * bulkDensityKgM3 * wettedFraction) / 1e6;
  return {
    stockKg,
    assimilableCreditKg: null as number | null,
    note: "Stock indicatif uniquement ; ne pas convertir en crédit assimilable sans facteur validé.",
  };
}

export type InputExecutionStatus = "stocke" | "prevu" | "execute";

export function calculateInputContribution(params: {
  state: InputExecutionStatus;
  physicalForm: "solide" | "liquide";
  quantity: number;
  massFraction: number;
  densityKgPerL?: number | null;
  proofId?: string | null;
}) {
  const { state, physicalForm, quantity, massFraction, densityKgPerL, proofId } = params;
  if (!Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(massFraction) || massFraction < 0 || massFraction > 1) {
    return { contributedKg: 0, qualified: false, reason: "PARAMETRES_INVALIDES" as const };
  }
  if (state !== "execute" || !proofId) {
    return {
      contributedKg: 0,
      qualified: false,
      reason: state !== "execute" ? ("NON_EXECUTE" as const) : ("PREUVE_MANQUANTE" as const),
    };
  }
  if (physicalForm === "liquide") {
    if (typeof densityKgPerL !== "number" || !Number.isFinite(densityKgPerL) || densityKgPerL <= 0) {
      return { contributedKg: 0, qualified: false, reason: "DENSITE_LIQUIDE_MANQUANTE" as const };
    }
    return {
      contributedKg: quantity * densityKgPerL * massFraction,
      qualified: true,
      reason: null,
    };
  }
  return {
    contributedKg: quantity * massFraction,
    qualified: true,
    reason: null,
  };
}

export function evaluateDensityCompatibility(params: {
  localDensityTreesPerHa: number | null;
  refMinTreesPerHa: number | null;
  refMaxTreesPerHa: number | null;
}) {
  const { localDensityTreesPerHa, refMinTreesPerHa, refMaxTreesPerHa } = params;
  if (
    localDensityTreesPerHa === null ||
    !Number.isFinite(localDensityTreesPerHa) ||
    localDensityTreesPerHa <= 0 ||
    refMinTreesPerHa === null ||
    refMaxTreesPerHa === null
  ) {
    return {
      compatible: false,
      blocked: true,
      reason: "DENSITE_LOCALE_OU_REFERENCE_INCONNUE" as const,
    };
  }
  if (localDensityTreesPerHa < refMinTreesPerHa || localDensityTreesPerHa > refMaxTreesPerHa) {
    return {
      compatible: false,
      blocked: true,
      reason: "DENSITE_INCOMPATIBLE_TRANSPOSITION_BLOQUEE" as const,
    };
  }
  return { compatible: true, blocked: false, reason: null };
}

export function validateMultiSpeciesAreas(
  totalParcelAreaHa: number,
  speciesAreas: Array<{ species: string; areaHa: number }>
) {
  if (!Number.isFinite(totalParcelAreaHa) || totalParcelAreaHa <= 0) {
    return { valid: false, sumHa: 0, reason: "SURFACE_PARCELLE_INVALIDE" as const };
  }
  if (speciesAreas.some((s) => !Number.isFinite(s.areaHa) || s.areaHa < 0)) {
    return { valid: false, sumHa: 0, reason: "SURFACE_ESPECE_INVALIDE" as const };
  }
  const sumHa = speciesAreas.reduce((acc, s) => acc + s.areaHa, 0);
  if (sumHa > totalParcelAreaHa + 1e-6) {
    return { valid: false, sumHa, reason: "SOMME_SURFACES_ESPECES_DEPASSE_PARCELLE" as const };
  }
  return { valid: true, sumHa, reason: null };
}

export type PhaseFractionSpec = {
  code: string;
  start: number; // 0..1
  end: number;   // 0..1
  hasMeasurement: boolean;
  isPast?: boolean;
};

/**
 * Valide une répartition de fractions de phases sur un besoin annuel :
 * - Bloque tout chevauchement (ex: 0-60% et 0-60%) ou dépassement > 100%.
 * - Permet des phases contiguës cohérentes (ex: 0-60% puis 60-100% -> 100 kg sur besoin 100 kg).
 * - Une phase passée sans mesure reste inconnue (jamais 0 par défaut).
 */
export function evaluatePhaseFractions(annualNeedKg: number, phases: PhaseFractionSpec[]) {
  if (!Number.isFinite(annualNeedKg) || annualNeedKg <= 0 || phases.length === 0) {
    return {
      blocked: true,
      reason: "BESOIN_ANNUEL_OU_PHASES_INVALIDES" as const,
      totalAllocatedKg: null as number | null,
      phases: phases.map((p) => ({
        code: p.code,
        phaseNeedKg: null as number | null,
        measuredStatus: null as "INCONNU_SANS_MESURE" | "MESURE_DISPONIBLE" | "A_MESURER" | null,
        status: "INCONNU_BLOQUE" as const,
      })),
    };
  }

  for (const p of phases) {
    if (!Number.isFinite(p.start) || !Number.isFinite(p.end) || p.start < 0 || p.end > 1 || p.end < p.start) {
      return {
        blocked: true,
        reason: "FRACTION_HORS_BORNES" as const,
        totalAllocatedKg: null as number | null,
        phases: phases.map((x) => ({
          code: x.code,
          phaseNeedKg: null as number | null,
          measuredStatus: null as "INCONNU_SANS_MESURE" | "MESURE_DISPONIBLE" | "A_MESURER" | null,
          status: "INCONNU_BLOQUE" as const,
        })),
      };
    }
  }

  // Détection de chevauchement strict entre deux intervalles [start, end]
  const sorted = [...phases].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start < sorted[i - 1].end - 1e-9) {
      return {
        blocked: true,
        reason: "CHEVAUCHEMENT_FRACTIONS_PHASES" as const,
        totalAllocatedKg: null as number | null,
        phases: phases.map((x) => ({
          code: x.code,
          phaseNeedKg: null as number | null,
          measuredStatus: null as "INCONNU_SANS_MESURE" | "MESURE_DISPONIBLE" | "A_MESURER" | null,
          status: "INCONNU_BLOQUE" as const,
        })),
      };
    }
  }

  const totalFraction = phases.reduce((sum, p) => sum + (p.end - p.start), 0);
  if (totalFraction > 1 + 1e-9) {
    return {
      blocked: true,
      reason: "SOMME_FRACTIONS_DEPASSE_100_POURCENT" as const,
      totalAllocatedKg: null as number | null,
      phases: phases.map((x) => ({
        code: x.code,
        phaseNeedKg: null as number | null,
        measuredStatus: null as "INCONNU_SANS_MESURE" | "MESURE_DISPONIBLE" | "A_MESURER" | null,
        status: "INCONNU_BLOQUE" as const,
      })),
    };
  }

  const computed = phases.map((p) => {
    const phaseNeedKg = annualNeedKg * (p.end - p.start);
    if (p.isPast && !p.hasMeasurement) {
      return {
        code: p.code,
        phaseNeedKg,
        measuredStatus: "INCONNU_SANS_MESURE" as const,
        status: "INCONNU_BLOQUE" as const,
      };
    }
    return {
      code: p.code,
      phaseNeedKg,
      measuredStatus: p.hasMeasurement ? ("MESURE_DISPONIBLE" as const) : ("A_MESURER" as const),
      status: "OK" as const,
    };
  });

  const totalAllocatedKg = computed.reduce((s, p) => s + p.phaseNeedKg, 0);
  return {
    blocked: false,
    reason: null,
    totalAllocatedKg,
    phases: computed,
  };
}
