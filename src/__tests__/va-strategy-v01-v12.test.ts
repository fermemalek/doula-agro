import { describe, it, expect } from "vitest";
import {
  applyPhaseFractionWithDenominatorGuard,
  blendWaterSources,
  computeCandidateDensities,
  computeFourBooksBalance,
  computeTargetKgPerTree,
  computeWaterSAR,
  evaluateChemistryAndStress,
  evaluateCompostContribution,
  evaluateIrrigationDurationGuard,
  invalidateApprovalOnUnitChange,
  isValidCalendarDateIso,
  listMissingProofs,
  validateLabSample,
  type UnitDecision,
} from "../lib/va-strategy-engine";
import {
  calculateInputContribution,
  calculateWaterContribution,
  evaluatePhaseFractions,
  validateMultiSpeciesAreas,
} from "../lib/needs-calculations";
import { referencesFor } from "../lib/needs-references";

describe("AG-BESOINS-003 — Contrôles ciblés VA-STRATEGIE-2027-001 (V01–V12 durcis)", () => {
  it("V01: P1/P3 séparées, P7/P8 3 variétés sans double surface, changement unité invalide approbation", () => {
    const p7Areas = validateMultiSpeciesAreas(1.04, [
      { species: "Gala One", areaHa: 0.84 },
      { species: "Golden Delicious", areaHa: 0.1 },
      { species: "Granny Smith", areaHa: 0.1 },
    ]);
    expect(p7Areas.valid).toBe(true);
    expect(p7Areas.sumHa).toBeCloseTo(1.04, 4);

    const p7Double = validateMultiSpeciesAreas(1.04, [
      { species: "Gala One", areaHa: 1.04 },
      { species: "Golden Delicious", areaHa: 1.04 },
    ]);
    expect(p7Double.valid).toBe(false);

    const unitV1: UnitDecision = {
      parcelId: "p1",
      sectorId: "S1",
      campaignYear: 2027,
      species: "olivier",
      cultivar: "Chemlel",
      rootstock: null,
      areaHa: 2.09,
      liveTrees: 282,
      qualificationStatus: "MESURE_TERRAIN_VALIDEE",
      approvedVersion: 1,
    };
    const changed = invalidateApprovalOnUnitChange(unitV1, { ...unitV1, liveTrees: 295 });
    expect(changed.invalidated).toBe(true);
    expect(changed.nextUnit.approvedVersion).toBeNull();
  });

  it("V02: 282/2,09 = 134,93 et 282/2 = 141 arbres/ha candidats ; 556 tab 4.7 non attribué au modèle 4.3", () => {
    const densities = computeCandidateDensities(282, [2.09, 2]);
    expect(densities[0].densityTreesPerHa).toBe(134.93);
    expect(densities[1].densityTreesPerHa).toBe(141);
    expect(densities.every((d) => d.promotedToReal === false)).toBe(true);
    expect(computeTargetKgPerTree(5, 2, 282)).toBe(35.46);

    const oliveRefs = referencesFor("olivier", "N");
    expect(oliveRefs.find((r) => r.id === "HL-O1")?.densityTreesPerHa).toBeNull();
  });

  it("V03: total fabricant discordant pomme bloqué, champs absents restent inconnus", () => {
    const haifaP1 = referencesFor("pommier", "Ca").find((r) => r.id === "HL-P1");
    expect(haifaP1?.status).toBe("BLOQUE");
    expect(haifaP1?.displayValue).toBeNull();
  });

  it("V04: 0–60+0–60 bloque ; 0–60+60–100=100 ; fraction fruit jamais multipliée par besoin arbre entier", () => {
    expect(
      evaluatePhaseFractions(100, [
        { code: "P1", start: 0, end: 0.6, hasMeasurement: true },
        { code: "P2", start: 0, end: 0.6, hasMeasurement: true },
      ]).blocked
    ).toBe(true);

    expect(
      evaluatePhaseFractions(100, [
        { code: "P1", start: 0, end: 0.6, hasMeasurement: true },
        { code: "P2", start: 0.6, end: 1.0, hasMeasurement: true },
      ]).totalAllocatedKg
    ).toBeCloseTo(100, 6);

    expect(
      applyPhaseFractionWithDenominatorGuard({
        annualNeedKg: 100,
        needDenominator: "ARBRE_ENTIER",
        fractionStart: 0.4,
        fractionEnd: 0.8,
        fractionDenominator: "FRUIT",
      }).allowed
    ).toBe(false);
  });

  it("V05: 1000 m³ × 80 mg Ca/L = 80 kg, mélange pondéré, refuse NaN/négatif, SAR ≈ 0,94, Kc/débit", () => {
    expect(calculateWaterContribution({ concentrationMgPerL: 80, volumeM3: 1000, species: "Ca" })?.grossKgElement).toBeCloseTo(80, 6);
    expect(
      blendWaterSources([
        { sourceId: "F1", volumeM3: 600, concentrationMgL: 80 },
        { sourceId: "F2", volumeM3: 400, concentrationMgL: 72 },
      ]).grossKg
    ).toBeCloseTo(76.8, 4);
    expect(blendWaterSources([{ sourceId: "F1", volumeM3: 100, concentrationMgL: -5 }]).blocked).toBe(true);
    expect(blendWaterSources([{ sourceId: "F1", volumeM3: Number.NaN, concentrationMgL: 80 }]).blocked).toBe(true);

    const sar = computeWaterSAR({ naMgL: 40, caMgL: 80, mgMgL: 35 });
    expect(sar?.sar).toBeCloseTo(0.94, 2);
    expect(sar?.nutrientCreditNaCl).toBe(0);
    expect(evaluateIrrigationDurationGuard({ kcValidated: false, flowRateMeasured: true }).allowed).toBe(false);
  });

  it("V06: P5 RDX25 / dates invalides / absence preuve/horizon bloqués ; N total ne devient pas crédit nitrate", () => {
    const p5Bad = validateLabSample({
      canonicalParcelId: "nablara",
      labLabel: "P5 RDX25",
      receptionDateIso: "2026-03-31",
      releaseDateIso: "2025-04-06",
      ecMethodConfirmed: false,
      kUnitContradictory: true,
      isTotalNitrogen: true,
    });
    expect(p5Bad.blocked).toBe(true);
    expect(p5Bad.nitrateCreditAllowed).toBe(false);

    // Date non calendaire refusée même sans inversion
    const badDate = validateLabSample({
      canonicalParcelId: "p1",
      labLabel: "P1 Olivier",
      receptionDateIso: "2026-06-31",
      releaseDateIso: "2026-07-02",
      ecMethodConfirmed: true,
      horizonDocumented: true,
      unitsConfirmed: true,
      proofId: "LAB-1",
    });
    expect(badDate.blocked).toBe(true);
    expect(badDate.reasons).toContain("DATES_LABO_NON_CALENDAIRES");
  });

  it("V07: stocké/prévu ≠ exécuté ; compost exige épandu + lot + preuve + MS", () => {
    expect(
      calculateInputContribution({ state: "stocke", physicalForm: "solide", quantity: 50, massFraction: 0.2, proofId: "L1" }).qualified
    ).toBe(false);
    expect(
      evaluateCompostContribution({ state: "prepare", dryMatterAnalyzed: false, mineralizationDocumented: false }).status
    ).toBe("INCONNU");
    expect(
      evaluateCompostContribution({
        state: "epandu",
        dryMatterAnalyzed: true,
        mineralizationDocumented: true,
        kgElementAvailable: 12,
        lotId: "LOT-1",
        proofId: "DOC-1",
      }).status
    ).toBe("ESTIMATION_LOCALE_QUALIFIEE");
  });

  it("V08 & V11: 4 livres, double déduction remobilisation bloquée, [0,0] équilibre, borne zéro indéterminé, A=100 B=[50,70]->[30,50]", () => {
    // Double déduction remobilisation sur absorption externe -> bloqué
    const dbl = computeFourBooksBalance({
      bookAExternalNeed: { low: 100, high: 100 },
      bookAOfferAlreadyExternalAbsorption: true,
      bookBContributions: [
        { key: "remob-1", label: "Remob", interval: { low: 10, high: 20 }, qualified: true, isInternalRemobilization: true },
      ],
      bookCReservesMeasured: false,
    });
    expect(dbl.diagnostic).toBe("DOUBLE_DEDUCTION_REMOBILISATION_INTERDITE");

    // [0,0] -> équilibre conditionnel, pas excédent
    const eq = computeFourBooksBalance({
      bookAExternalNeed: { low: 50, high: 50 },
      bookAOfferAlreadyExternalAbsorption: true,
      bookBContributions: [{ key: "fert-1", label: "Fert", interval: { low: 50, high: 50 }, qualified: true }],
      bookCReservesMeasured: false,
    });
    expect(eq.status).toBe("EQUILIBRE_CONDITIONNEL");

    // Borne zéro incluse [-10, 0] -> indéterminé
    const zeroBound = computeFourBooksBalance({
      bookAExternalNeed: { low: 50, high: 50 },
      bookAOfferAlreadyExternalAbsorption: true,
      bookBContributions: [{ key: "fert-1", label: "Fert", interval: { low: 50, high: 60 }, qualified: true }],
      bookCReservesMeasured: false,
    });
    expect(zeroBound.status).toBe("INDETERMINE_CHEVAUCHE_ZERO");

    // V11: A=100, B=[50,70] -> [30,50]
    const v11 = computeFourBooksBalance({
      bookAExternalNeed: { low: 100, high: 100 },
      bookAOfferAlreadyExternalAbsorption: true,
      bookBContributions: [{ key: "fert-1", sourceType: "fertilisant", label: "Réalisé", interval: { low: 50, high: 70 }, qualified: true }],
      bookCReservesMeasured: false,
    });
    expect(v11.status).toBe("BILAN_QUALIFIE");
    expect(v11.remainingInterval).toEqual({ low: 30, high: 50 });

    // Couverture sources incomplète -> bloqué
    const incomplete = computeFourBooksBalance({
      bookAExternalNeed: { low: 100, high: 100 },
      bookAOfferAlreadyExternalAbsorption: true,
      requiredSources: ["eau", "sol", "fertilisant"],
      bookBContributions: [{ key: "fert-1", sourceType: "fertilisant", label: "Réalisé", interval: { low: 50, high: 70 }, qualified: true }],
      bookCReservesMeasured: false,
    });
    expect(incomplete.status).toBe("INCONNU_BLOQUE");
    expect(incomplete.diagnostic).toBe("COUVERTURE_SOURCES_INCOMPLETE");
  });

  it("V09 & V10: preuves manquantes et dates impossibles", () => {
    expect(
      listMissingProofs({
        hasValidatedArea: false,
        hasLiveTreeCount: false,
        hasObservedStage: false,
        hasValidatedWaterVolume: false,
        hasValidatedSoilLab: false,
        hasValidatedTargetYield: false,
      }).length
    ).toBe(6);
    expect(isValidCalendarDateIso("2026-06-31")).toBe(false);
    expect(isValidCalendarDateIso("2026-06-30")).toBe(true);
  });

  it("V12: chimie descriptive sans seuil arbitraire hardcodé, SAR+ECw conjoints, zéro acide/gypse/dose", () => {
    const res = evaluateChemistryAndStress({
      soilPh: 7.4,
      waterSar: 0.94,
      waterEcDsM: 0.98,
      waterClMgL: 110,
      waterStressObserved: true,
    });
    expect(res.thresholdsPendingVA).toBe(true);
    expect(res.prescription).toBeNull();
    expect(res.acidOrGypsumSuggested).toBe(false);
    expect(res.alerts.some((a) => a.includes("ECw = 0.98 dS/m") && a.includes("SAR brut = 0.94"))).toBe(true);
  });
});
