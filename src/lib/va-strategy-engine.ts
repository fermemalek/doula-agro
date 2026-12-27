/**
 * AG-BESOINS-003 — Moteur scientifique VA-STRATEGIE-2027-001 (V01–V12).
 * Durci suite à REVUE_AG_BESOINS_003_BILAL_001 :
 * - Aucun seuil arbitraire hardcodé (pH/BBCH en attente de R_AG_BESOINS_003_001)
 * - Validation stricte des intervalles, dates calendrier, preuves labo et couverture B
 * - Aucune donnée réelle brute, aucune écriture production, aucune prescription automatique.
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

/** V10: Validation d'une date calendrier ISO stricte (refuse '2026-06-31' / dates impossibles). */
export function isValidCalendarDateIso(isoDate: string): boolean {
  if (typeof isoDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const d = new Date(`${isoDate}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === isoDate;
}

/** V01: Changement de population, surface, secteur, cultivar, porte-greffe ou régime invalide l'approbation en cours. */
export function invalidateApprovalOnUnitChange(
  previous: UnitDecision,
  next: UnitDecision
): { invalidated: boolean; reason: string | null; nextUnit: UnitDecision } {
  const changed =
    previous.parcelId !== next.parcelId ||
    previous.campaignYear !== next.campaignYear ||
    previous.species !== next.species ||
    previous.areaHa !== next.areaHa ||
    previous.liveTrees !== next.liveTrees ||
    previous.cultivar !== next.cultivar ||
    previous.rootstock !== next.rootstock ||
    previous.hydraulicRegime !== next.hydraulicRegime ||
    previous.sectorId !== next.sectorId;
  if (!changed) {
    return { invalidated: false, reason: null, nextUnit: next };
  }
  return {
    invalidated: true,
    reason: "UNITE_MODIFIEE_APPROBATION_INVALIDEE",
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

/** V04: Interdire d'appliquer une fraction de flux 'FRUIT' au besoin 'ARBRE_ENTIER' et refuser bornes non finies. */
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
    !Number.isFinite(fractionStart) ||
    !Number.isFinite(fractionEnd) ||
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

/** V05: SAR brut documentaire (Na/22,99, Ca/20,04, Mg/12,15 en meq/L), zéro crédit Na/Cl. */
export function computeWaterSAR(params: { naMgL: number; caMgL: number; mgMgL: number }) {
  const { naMgL, caMgL, mgMgL } = params;
  if ([naMgL, caMgL, mgMgL].some((v) => !Number.isFinite(v) || v < 0)) return null;
  const naMeq = naMgL / 22.99;
  const caMeq = caMgL / 20.04;
  const mgMeq = mgMgL / 12.15;
  const denom = Math.sqrt((caMeq + mgMeq) / 2);
  if (!Number.isFinite(denom) || denom <= 0) return null;
  return {
    naMeq,
    caMeq,
    mgMeq,
    sar: Number((naMeq / denom).toFixed(2)),
    nutrientCreditNaCl: 0 as const,
  };
}

/** V05: Mélange pondéré par volume réel ; refuse volumes manquants, NaN/Infinity ou concentrations négatives. */
export function blendWaterSources(
  sources: Array<{ sourceId: string; volumeM3: number | null; concentrationMgL: number }>
) {
  if (
    sources.length === 0 ||
    sources.some(
      (s) =>
        s.volumeM3 === null ||
        !Number.isFinite(s.volumeM3) ||
        s.volumeM3 < 0 ||
        !Number.isFinite(s.concentrationMgL) ||
        s.concentrationMgL < 0
    )
  ) {
    return {
      blocked: true,
      reason: "VOLUME_OU_CONCENTRATION_INVALIDE" as const,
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

/** V06: Validation stricte labo (dates calendrier ISO, identité, méthode, horizon, unités, preuve requises). */
export function validateLabSample(sample: {
  canonicalParcelId: string;
  labLabel: string;
  receptionDateIso: string;
  releaseDateIso: string;
  ecMethodConfirmed: boolean;
  horizonDocumented?: boolean;
  unitsConfirmed?: boolean;
  proofId?: string | null;
  kUnitContradictory?: boolean;
  isTotalNitrogen?: boolean;
}) {
  const reasons: string[] = [];
  const labelUpper = sample.labLabel.toUpperCase();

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

  if (!isValidCalendarDateIso(sample.receptionDateIso) || !isValidCalendarDateIso(sample.releaseDateIso)) {
    reasons.push("DATES_LABO_NON_CALENDAIRES");
  } else if (sample.releaseDateIso < sample.receptionDateIso) {
    reasons.push("DATES_LABO_INCOHERENTES_LIBERATION_AVANT_RECEPTION");
  }

  if (!sample.ecMethodConfirmed) {
    reasons.push("METHODE_CE_NON_CONFIRMEE");
  }
  if (sample.kUnitContradictory) {
    reasons.push("UNITE_K_CONTRADICTOIRE");
  }
  if (!sample.horizonDocumented) {
    reasons.push("HORIZON_NON_DOCUMENTE");
  }
  if (!sample.unitsConfirmed) {
    reasons.push("UNITES_NON_CONFIRMEES");
  }
  if (!sample.proofId || !sample.proofId.trim()) {
    reasons.push("PREUVE_ORIGINALE_MANQUANTE");
  }

  return {
    status: reasons.length > 0 ? ("DISCORDANT" as const) : ("ANALYSE_ORIGINALE_VALIDEE" as const),
    blocked: reasons.length > 0,
    nitrateCreditAllowed: !sample.isTotalNitrogen && reasons.length === 0,
    reasons,
  };
}

/** V07: Compost préparé vs épandu ; exige lot, preuve, analyse MS et valeur finie >= 0. */
export function evaluateCompostContribution(params: {
  state: "prepare" | "epandu";
  dryMatterAnalyzed: boolean;
  mineralizationDocumented: boolean;
  kgElementAvailable?: number | null;
  lotId?: string | null;
  proofId?: string | null;
}) {
  if (
    params.state !== "epandu" ||
    !params.dryMatterAnalyzed ||
    !params.mineralizationDocumented ||
    !params.lotId?.trim() ||
    !params.proofId?.trim() ||
    typeof params.kgElementAvailable !== "number" ||
    !Number.isFinite(params.kgElementAvailable) ||
    params.kgElementAvailable < 0
  ) {
    return {
      status: "INCONNU" as const,
      creditKg: null as number | null,
      reason:
        params.state !== "epandu"
          ? ("COMPOST_NON_EPANDU" as const)
          : ("ANALYSE_LOT_OU_VALEUR_MANQUANTE" as const),
    };
  }
  return {
    status: "ESTIMATION_LOCALE_QUALIFIEE" as const,
    creditKg: params.kgElementAvailable,
    reason: null,
  };
}

/** V08 & V11: Quatre livres de comptes et intervalle conservateur A - B. */
export type Interval = { low: number; high: number };

function isValidInterval(iv: Interval | null | undefined): iv is Interval {
  return (
    !!iv &&
    Number.isFinite(iv.low) &&
    Number.isFinite(iv.high) &&
    iv.low >= 0 &&
    iv.low <= iv.high
  );
}

export function computeFourBooksBalance(params: {
  bookAExternalNeed: Interval | null;
  bookAOfferAlreadyExternalAbsorption: boolean;
  requiredSources?: string[];
  bookBContributions: Array<{
    key: string;
    sourceType?: string;
    label: string;
    interval: Interval | null;
    qualified: boolean;
    isInternalRemobilization?: boolean;
  }>;
  bookCReservesMeasured: boolean;
}) {
  const {
    bookAExternalNeed,
    bookAOfferAlreadyExternalAbsorption,
    requiredSources,
    bookBContributions,
    bookCReservesMeasured,
  } = params;

  const reservesStatus = bookCReservesMeasured ? ("MESUREE" as const) : ("INCONNU" as const);

  if (!isValidInterval(bookAExternalNeed)) {
    return {
      status: "INCONNU_BLOQUE" as const,
      remainingInterval: null as Interval | null,
      surplusInterval: null as Interval | null,
      diagnostic: "BESOIN_EXTERNE_INVALIDE_OU_INCONNU" as const,
      reservesStatus,
      prescription: null as null,
    };
  }

  // Interdire la double déduction de la remobilisation interne sur un besoin déjà exprimé en absorption externe
  if (
    bookAOfferAlreadyExternalAbsorption &&
    bookBContributions.some((c) => c.isInternalRemobilization)
  ) {
    return {
      status: "INCONNU_BLOQUE" as const,
      remainingInterval: null as Interval | null,
      surplusInterval: null as Interval | null,
      diagnostic: "DOUBLE_DEDUCTION_REMOBILISATION_INTERDITE" as const,
      reservesStatus,
      prescription: null as null,
    };
  }

  // Détection de doublon physique (normalisé) même sous plusieurs labels
  const normalizedKeys = bookBContributions.map((c) => c.key.trim().toLowerCase());
  if (normalizedKeys.some((k) => !k) || new Set(normalizedKeys).size !== normalizedKeys.length) {
    return {
      status: "INCONNU_BLOQUE" as const,
      remainingInterval: null as Interval | null,
      surplusInterval: null as Interval | null,
      diagnostic: "DOUBLON_CONTRIBUTION_PHYSIQUE" as const,
      reservesStatus,
      prescription: null as null,
    };
  }

  // Vérifier couverture des sources attendues si spécifiées
  if (requiredSources && requiredSources.length > 0) {
    const presentTypes = new Set(
      bookBContributions.filter((c) => c.qualified && isValidInterval(c.interval)).map((c) => c.sourceType)
    );
    if (requiredSources.some((req) => !presentTypes.has(req))) {
      return {
        status: "INCONNU_BLOQUE" as const,
        remainingInterval: null as Interval | null,
        surplusInterval: null as Interval | null,
        diagnostic: "COUVERTURE_SOURCES_INCOMPLETE" as const,
        reservesStatus,
        prescription: null as null,
      };
    }
  }

  if (
    bookBContributions.length === 0 ||
    bookBContributions.some((c) => !c.qualified || !isValidInterval(c.interval))
  ) {
    return {
      status: "INCONNU_BLOQUE" as const,
      remainingInterval: null as Interval | null,
      surplusInterval: null as Interval | null,
      diagnostic: "OFFRE_PARTIELLEMENT_INCONNUE_OU_INVALIDE" as const,
      reservesStatus,
      prescription: null as null,
    };
  }

  const bLow = bookBContributions.reduce((s, c) => s + c.interval!.low, 0);
  const bHigh = bookBContributions.reduce((s, c) => s + c.interval!.high, 0);

  const rawLow = bookAExternalNeed.low - bHigh;
  const rawHigh = bookAExternalNeed.high - bLow;

  const isExactZero = rawLow === 0 && rawHigh === 0;
  const coversZero = !isExactZero && rawLow <= 0 && rawHigh >= 0;

  const surplusInterval: Interval = {
    low: Math.max(0, bLow - bookAExternalNeed.high),
    high: Math.max(0, bHigh - bookAExternalNeed.low),
  };

  if (isExactZero) {
    return {
      status: "EQUILIBRE_CONDITIONNEL" as const,
      remainingInterval: { low: 0, high: 0 },
      surplusInterval: { low: 0, high: 0 },
      diagnostic: "EQUILIBRE_CONDITIONNEL" as const,
      reservesStatus,
      prescription: null as null,
    };
  }

  return {
    status: coversZero ? ("INDETERMINE_CHEVAUCHE_ZERO" as const) : ("BILAN_QUALIFIE" as const),
    remainingInterval: { low: rawLow, high: rawHigh },
    surplusInterval,
    diagnostic: coversZero
      ? ("INDETERMINE_CHEVAUCHE_ZERO" as const)
      : rawHigh < 0
        ? ("EXCEDENT_POTENTIEL" as const)
        : ("DEFICIT_A_EXAMINER" as const),
    reservesStatus,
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
  if (!params.hasValidatedArea) missing.push("Surface productive validée (ha) avec preuve");
  if (!params.hasLiveTreeCount) missing.push("Comptage d'arbres vivants par secteur/cultivar");
  if (!params.hasObservedStage) missing.push("Observation phénologique datée (date ISO valide + preuve)");
  if (!params.hasValidatedWaterVolume) missing.push("Volume d'eau réellement distribué et référence d'analyse eau");
  if (!params.hasValidatedSoilLab) missing.push("Analyse de sol rattachée (identité, date, méthode, horizon, preuve)");
  if (!params.hasValidatedTargetYield) missing.push("Objectif de rendement réaliste validé (t/ha et kg/arbre)");
  return missing;
}

/**
 * V12: Affichage descriptif/informatif chimie & stress sans aucun seuil arbitraire hardcodé
 * (seuils sourcés Benhar en attente de R_AG_BESOINS_003_001).
 * SAR et ECw affichés conjointement sans confusion avec ECe ; jamais d'acide, gypse ni dose.
 */
export function evaluateChemistryAndStress(params: {
  soilPh?: number | null;
  waterSar?: number | null;
  waterEcDsM?: number | null;
  waterClMgL?: number | null;
  waterNaMgL?: number | null;
  waterStressObserved?: boolean;
}) {
  const alerts: string[] = [];
  if (typeof params.soilPh === "number" && Number.isFinite(params.soilPh)) {
    alerts.push(
      `pH sol documenté = ${params.soilPh} (informatif uniquement, seuils de vigilance en attente de R_AG_BESOINS_003_001 ; aucune prescription d'acide).`
    );
  }
  if (
    (typeof params.waterSar === "number" && Number.isFinite(params.waterSar)) ||
    (typeof params.waterEcDsM === "number" && Number.isFinite(params.waterEcDsM))
  ) {
    const sarTxt = typeof params.waterSar === "number" && Number.isFinite(params.waterSar) ? String(params.waterSar) : "inconnu";
    const ecwTxt = typeof params.waterEcDsM === "number" && Number.isFinite(params.waterEcDsM) ? `${params.waterEcDsM} dS/m` : "inconnue";
    alerts.push(
      `Indicateurs eau conjoints : SAR brut = ${sarTxt}, ECw = ${ecwTxt} (distinct de ECe sol ; seuils FAO/Benhar en attente de R_AG_BESOINS_003_001 ; aucune prescription de gypse).`
    );
  }
  if (typeof params.waterClMgL === "number" && Number.isFinite(params.waterClMgL) && params.waterClMgL >= 0) {
    alerts.push(`Chlorures eau = ${params.waterClMgL} mg/L (contrainte de toxicité, non crédit nutritif).`);
  }
  if (typeof params.waterNaMgL === "number" && Number.isFinite(params.waterNaMgL) && params.waterNaMgL >= 0) {
    alerts.push(`Sodium eau = ${params.waterNaMgL} mg/L (contrainte sodique, non crédit nutritif).`);
  }
  if (params.waterStressObserved) {
    alerts.push("Stress hydrique observé : peut imiter une carence nutritionnelle ; traiter l'irrigation d'abord (aucun produit hormonal/engrais prescrit).");
  }
  return {
    alerts,
    thresholdsPendingVA: true as const,
    prescription: null as null,
    acidOrGypsumSuggested: false as const,
  };
}
