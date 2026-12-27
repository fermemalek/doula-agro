/**
 * AG-BESOINS-003 — Implémentation du moteur scientifique VA-STRATEGIE-2027-001 (V01–V12).
 * Aucune donnée réelle brute, aucune écriture production, aucune prescription automatique.
 */

export type QualificationLevel =
  | "ANALYSE_ORIGINALE_VALIDEE"
  | "MESURE_TERRAIN_VALIDEE"
  | "ESTIMATION_LOCALE_QUALIFIEE"
  | "SCENARIO_EXTERNE"
  | "INCONNU"
  | "DISCORDANT";

export type UnitDecision = {
  parcelId: string;
  sectorId: string;
  campaignYear: number;
  species: "olivier" | "pommier" | "nectarine";
  cultivar: string;
  rootstock?: string | null;
  areaHa: number;
  liveTrees: number;
  hydraulicRegime?: string | null;
  qualificationStatus: QualificationLevel;
  approvedVersion?: number | null;
};

/** V01: Changement de population ou surface qualifiée invalide l'approbation en cours. */
export function invalidateApprovalOnUnitChange(
  previous: UnitDecision,
  next: UnitDecision
): { invalidated: boolean; reason: string | null; nextUnit: UnitDecision } {
  const changed =
    previous.areaHa !== next.areaHa ||
    previous.liveTrees !== next.liveTrees ||
    previous.cultivar !== next.cultivar ||
    previous.sectorId !== next.sectorId;
  if (!changed) {
    return { invalidated: false, reason: null, nextUnit: next };
  }
  return {
    invalidated: true,
    reason: "POPULATION_OU_SURFACE_MODIFIEE_APPROBATION_INVALIDEE",
    nextUnit: {
      ...next,
      approvedVersion: null,
      qualificationStatus: "INCONNU",
    },
  };
}

/** V02: Densités candidates et objectif kg/arbre sans promouvoir un scénario en réel. */
export function computeCandidateDensities(liveTrees: number, candidateAreasHa: number[]) {
  if (!Number.isFinite(liveTrees) || liveTrees <= 0) return [];
  return candidateAreasHa
    .filter((a) => Number.isFinite(a) && a > 0)
    .map((areaHa) => ({
      areaHa,
      densityTreesPerHa: Number((liveTrees / areaHa).toFixed(2)),
      status: "SCENARIO_EXTERNE" as const,
      promotedToReal: false as const,
    }));
}

export function computeTargetKgPerTree(yieldTHa: number, productiveAreaHa: number, liveTrees: number) {
  if (
    !Number.isFinite(yieldTHa) ||
    yieldTHa <= 0 ||
    !Number.isFinite(productiveAreaHa) ||
    productiveAreaHa <= 0 ||
    !Number.isFinite(liveTrees) ||
    liveTrees <= 0
  ) {
    return null;
  }
  return Number(((1000 * yieldTHa * productiveAreaHa) / liveTrees).toFixed(2));
}

/** V04: Interdire d'appliquer une fraction de flux 'FRUIT' au besoin 'ARBRE_ENTIER'. */
export function applyPhaseFractionWithDenominatorGuard(params: {
  annualNeedKg: number;
  needDenominator: "ARBRE_ENTIER" | "FRUIT";
  fractionStart: number;
  fractionEnd: number;
  fractionDenominator: "ARBRE_ENTIER" | "FRUIT";
}) {
  const { annualNeedKg, needDenominator, fractionStart, fractionEnd, fractionDenominator } = params;
  if (needDenominator !== fractionDenominator) {
    return {
      allowed: false,
      phaseNeedKg: null as number | null,
      reason: "DENOMINATEUR_FLUX_INCOMPATIBLE_FRUIT_VS_ARBRE" as const,
    };
  }
  if (
    !Number.isFinite(annualNeedKg) ||
    annualNeedKg <= 0 ||
    fractionStart < 0 ||
    fractionEnd > 1 ||
    fractionEnd < fractionStart
  ) {
    return {
      allowed: false,
      phaseNeedKg: null as number | null,
      reason: "BORNES_FRACTION_INVALIDES" as const,
    };
  }
  return {
    allowed: true,
    phaseNeedKg: annualNeedKg * (fractionEnd - fractionStart),
    reason: null,
  };
}

/** V05: Mélange pondéré par volume réel, SAR brut, et verrouillage durée d'irrigation. */
export function computeWaterSAR(params: { naMgL: number; caMgL: number; mgMgL: number }) {
  const { naMgL, caMgL, mgMgL } = params;
  if ([naMgL, caMgL, mgMgL].some((v) => !Number.isFinite(v) || v < 0)) return null;
  const naMeq = naMgL / 22.99;
  const caMeq = caMgL / 20.04;
  const mgMeq = mgMgL / 12.15;
  const denom = Math.sqrt((caMeq + mgMeq) / 2);
  if (denom <= 0) return null;
  return {
    naMeq,
    caMeq,
    mgMeq,
    sar: Number((naMeq / denom).toFixed(2)),
    nutrientCreditNaCl: 0 as const,
  };
}

export function blendWaterSources(
  sources: Array<{ sourceId: string; volumeM3: number | null; concentrationMgL: number }>
) {
  if (sources.length === 0 || sources.some((s) => s.volumeM3 === null || !Number.isFinite(s.volumeM3) || s.volumeM3 < 0)) {
    return {
      blocked: true,
      reason: "VOLUME_REEL_MANQUANT" as const,
      totalVolumeM3: null as number | null,
      weightedMgL: null as number | null,
      grossKg: null as number | null,
    };
  }
  const totalVolumeM3 = sources.reduce((sum, s) => sum + (s.volumeM3 ?? 0), 0);
  if (totalVolumeM3 <= 0) {
    return {
      blocked: true,
      reason: "VOLUME_TOTAL_NUL" as const,
      totalVolumeM3: 0,
      weightedMgL: null as number | null,
      grossKg: null as number | null,
    };
  }
  const grossKg = sources.reduce((sum, s) => sum + ((s.volumeM3 ?? 0) * s.concentrationMgL) / 1000, 0);
  const weightedMgL = (grossKg * 1000) / totalVolumeM3;
  return {
    blocked: false,
    reason: null,
    totalVolumeM3,
    weightedMgL,
    grossKg,
  };
}

export function evaluateIrrigationDurationGuard(params: {
  kcValidated: boolean;
  flowRateMeasured: boolean;
}) {
  if (!params.kcValidated) {
    return { allowed: false, reason: "KC_NON_VALIDE_DUREE_INTERDITE" as const };
  }
  if (!params.flowRateMeasured) {
    return { allowed: false, reason: "DEBIT_THEORIQUE_INSUFFISANT_MESURE_REQUISE" as const };
  }
  return { allowed: true, reason: null };
}

/** V06: Validation d'identité, cohérence de dates et méthodes d'analyse laboratoire. */
export function validateLabSample(sample: {
  canonicalParcelId: string;
  labLabel: string;
  receptionDateIso: string;
  releaseDateIso: string;
  ecMethodConfirmed: boolean;
  kUnitContradictory?: boolean;
  isTotalNitrogen?: boolean;
}) {
  const reasons: string[] = [];
  const labelUpper = sample.labLabel.toUpperCase();

  // Détection d'inversions connues / libellés contradictoires (P5 RDX25, P6 NABLARA, P1/P2 Pommier)
  if (sample.canonicalParcelId === "nablara" && labelUpper.includes("RDX")) {
    reasons.push("IDENTITE_LABO_CONTRADICTOIRE_P5_RDX25");
  }
  if (sample.canonicalParcelId === "redix25" && labelUpper.includes("NABLARA")) {
    reasons.push("IDENTITE_LABO_CONTRADICTOIRE_P6_NABLARA");
  }
  if (
    (sample.canonicalParcelId === "p1" || sample.canonicalParcelId === "p2") &&
    labelUpper.includes("POMMIER")
  ) {
    reasons.push("IDENTITE_LABO_CONTRADICTOIRE_POMMIER_SUR_OLIVIER");
  }

  if (sample.releaseDateIso < sample.receptionDateIso) {
    reasons.push("DATES_LABO_INCOHERENTES_LIBERATION_AVANT_RECEPTION");
  }
  if (!sample.ecMethodConfirmed) {
    reasons.push("METHODE_CE_NON_CONFIRMEE");
  }
  if (sample.kUnitContradictory) {
    reasons.push("UNITE_K_CONTRADICTOIRE");
  }

  return {
    status: reasons.length > 0 ? ("DISCORDANT" as const) : ("ANALYSE_ORIGINALE_VALIDEE" as const),
    blocked: reasons.length > 0,
    nitrateCreditAllowed: !sample.isTotalNitrogen && reasons.length === 0,
    reasons,
  };
}

/** V07: Compost préparé vs épandu avec analyse matière sèche. */
export function evaluateCompostContribution(params: {
  state: "prepare" | "epandu";
  dryMatterAnalyzed: boolean;
  mineralizationDocumented: boolean;
  kgElementAvailable?: number | null;
}) {
  if (
    params.state !== "epandu" ||
    !params.dryMatterAnalyzed ||
    !params.mineralizationDocumented ||
    typeof params.kgElementAvailable !== "number"
  ) {
    return {
      status: "INCONNU" as const,
      creditKg: null as number | null,
      reason: params.state !== "epandu" ? ("COMPOST_NON_EPANDU" as const) : ("ANALYSE_OU_MINERALISATION_MANQUANTE" as const),
    };
  }
  return {
    status: "ESTIMATION_LOCALE_QUALIFIEE" as const,
    creditKg: params.kgElementAvailable,
    reason: null,
  };
}

/** V08 & V11: Quatre livres de comptes et calcul d'intervalle conservateur A - B. */
export type Interval = { low: number; high: number };

export function computeFourBooksBalance(params: {
  bookAExternalNeed: Interval | null;
  bookAOfferAlreadyExternalAbsorption: boolean;
  bookBContributions: Array<{
    key: string;
    label: string;
    interval: Interval | null;
    qualified: boolean;
  }>;
  bookCReservesMeasured: boolean;
}) {
  const { bookAExternalNeed, bookBContributions, bookCReservesMeasured } = params;

  if (!bookAExternalNeed) {
    return {
      status: "INCONNU_BLOQUE" as const,
      remainingInterval: null as Interval | null,
      surplusInterval: null as Interval | null,
      diagnostic: "BESOIN_EXTERNE_INCONNU" as const,
      reservesStatus: bookCReservesMeasured ? ("MESUREE" as const) : ("INCONNU" as const),
      prescription: null as null,
    };
  }

  // Vérifier doublons de clé physique et absence de donnée partielle dans B
  const keys = bookBContributions.map((c) => c.key);
  if (new Set(keys).size !== keys.length) {
    return {
      status: "INCONNU_BLOQUE" as const,
      remainingInterval: null as Interval | null,
      surplusInterval: null as Interval | null,
      diagnostic: "DOUBLON_CONTRIBUTION_PHYSIQUE" as const,
      reservesStatus: bookCReservesMeasured ? ("MESUREE" as const) : ("INCONNU" as const),
      prescription: null as null,
    };
  }

  if (
    bookBContributions.length === 0 ||
    bookBContributions.some((c) => !c.qualified || c.interval === null)
  ) {
    return {
      status: "INCONNU_BLOQUE" as const,
      remainingInterval: null as Interval | null,
      surplusInterval: null as Interval | null,
      diagnostic: "OFFRE_PARTIELLEMENT_INCONNUE" as const,
      reservesStatus: bookCReservesMeasured ? ("MESUREE" as const) : ("INCONNU" as const),
      prescription: null as null,
    };
  }

  const bLow = bookBContributions.reduce((s, c) => s + c.interval!.low, 0);
  const bHigh = bookBContributions.reduce((s, c) => s + c.interval!.high, 0);

  // Intervalle conservateur R = [aLow - bHigh, aHigh - bLow]
  const rawLow = bookAExternalNeed.low - bHigh;
  const rawHigh = bookAExternalNeed.high - bLow;

  const straddlesZero = rawLow < 0 && rawHigh > 0;
  const surplusInterval: Interval = {
    low: Math.max(0, bLow - bookAExternalNeed.high),
    high: Math.max(0, bHigh - bookAExternalNeed.low),
  };

  return {
    status: straddlesZero ? ("INDETERMINE_CHEVAUCHE_ZERO" as const) : ("BILAN_QUALIFIE" as const),
    remainingInterval: { low: rawLow, high: rawHigh },
    surplusInterval,
    diagnostic: straddlesZero
      ? ("INDETERMINE_CHEVAUCHE_ZERO" as const)
      : rawHigh <= 0
        ? ("EXCEDENT_POTENTIEL" as const)
        : ("DEFICIT_A_EXAMINER" as const),
    reservesStatus: bookCReservesMeasured ? ("MESUREE" as const) : ("INCONNU" as const),
    prescription: null as null,
  };
}

/** V09: Liste précise des preuves manquantes avant qualification. */
export function listMissingProofs(params: {
  hasValidatedArea: boolean;
  hasLiveTreeCount: boolean;
  hasObservedStage: boolean;
  hasValidatedWaterVolume: boolean;
  hasValidatedSoilLab: boolean;
  hasValidatedTargetYield: boolean;
}) {
  const missing: string[] = [];
  if (!params.hasValidatedArea) missing.push("Surface productive validée (ha)");
  if (!params.hasLiveTreeCount) missing.push("Comptage d'arbres vivants par secteur/cultivar");
  if (!params.hasObservedStage) missing.push("Observation phénologique datée (stade / BBCH)");
  if (!params.hasValidatedWaterVolume) missing.push("Volume d'eau réellement distribué et analyse bassin/goutteur");
  if (!params.hasValidatedSoilLab) missing.push("Analyse de sol rattachée (identité, date, méthode, horizon)");
  if (!params.hasValidatedTargetYield) missing.push("Objectif de rendement réaliste validé (t/ha et kg/arbre)");
  return missing;
}

/** V10: Validation d'une date phénologique (refuse '2026-06-31' / dates impossibles). */
export function isValidCalendarDateIso(isoDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const d = new Date(`${isoDate}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === isoDate;
}

/** V12: Vigilance eau/chimie/stress sans jamais proposer de dose, acide ou gypse. */
export function evaluateChemistryAndStress(params: {
  soilPh?: number | null;
  waterSar?: number | null;
  waterClMgL?: number | null;
  waterStressObserved?: boolean;
}) {
  const alerts: string[] = [];
  if (typeof params.soilPh === "number" && params.soilPh >= 8.2) {
    alerts.push("Vigilance pH sol élevé (>= 8,2) : vérifier disponibilité P/K/Fe par analyse foliaire ; aucune prescription d'acide.");
  }
  if (typeof params.waterSar === "number" && params.waterSar > 0) {
    alerts.push(`SAR brut documentaire = ${params.waterSar} : suivre infiltration/salinité au profil ; aucune prescription de gypse.`);
  }
  if (typeof params.waterClMgL === "number" && params.waterClMgL > 0) {
    alerts.push(`Chlorures eau = ${params.waterClMgL} mg/L (contrainte de toxicité, non crédit nutritif).`);
  }
  if (params.waterStressObserved) {
    alerts.push("Stress hydrique observé : peut imiter une carence nutritionnelle ; traiter l'irrigation d'abord.");
  }
  return {
    alerts,
    prescription: null as null,
    acidOrGypsumSuggested: false as const,
  };
}
