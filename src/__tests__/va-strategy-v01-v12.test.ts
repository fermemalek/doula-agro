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

describe("AG-BESOINS-003 — Contrôles ciblés VA-STRATEGIE-2027-001 (V01–V12)", () => {
  it("V01: P1/P3 séparées, P7/P8 3 variétés sans double surface, changement population invalide approbation", () => {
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
    const tab43 = oliveRefs.find((r) => r.id === "HL-O1");
    expect(tab43?.densityTreesPerHa).toBeNull();
  });

  it("V03: total fabricant discordant pomme bloqué, champs absents restent inconnus", () => {
    const appleCa = referencesFor("pommier", "Ca");
    const haifaP1 = appleCa.find((r) => r.id === "HL-P1");
    expect(haifaP1?.status).toBe("BLOQUE");
    expect(haifaP1?.displayValue).toBeNull();
  });

  it("V04: 0–60 + 0–60 bloque ; 0–60 + 60–100 = 100 ; fraction fruit jamais multipliée par besoin arbre entier", () => {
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

    const fruitVsTree = applyPhaseFractionWithDenominatorGuard({
      annualNeedKg: 100,
      needDenominator: "ARBRE_ENTIER",
      fractionStart: 0.4,
      fractionEnd: 0.8,
      fractionDenominator: "FRUIT",
    });
    expect(fruitVsTree.allowed).toBe(false);
    expect(fruitVsTree.phaseNeedKg).toBeNull();
  });

  it("V05: 1000 m³ × 80 mg Ca/L = 80 kg, mélange pondéré, absence V bloque, SAR ≈ 0,94, Kc non validé interdit durée", () => {
    const ca = calculateWaterContribution({ concentrationMgPerL: 80, volumeM3: 1000, species: "Ca" });
    expect(ca?.grossKgElement).toBeCloseTo(80, 6);

    const blend = blendWaterSources([
      { sourceId: "F1", volumeM3: 600, concentrationMgL: 80 },
      { sourceId: "F2", volumeM3: 400, concentrationMgL: 72 },
    ]);
    expect(blend.blocked).toBe(false);
    expect(blend.grossKg).toBeCloseTo(76.8, 4);

    const missingV = blendWaterSources([{ sourceId: "F1", volumeM3: null, concentrationMgL: 80 }]);
    expect(missingV.blocked).toBe(true);

    const sar = computeWaterSAR({ naMgL: 40, caMgL: 80, mgMgL: 35 });
    expect(sar?.sar).toBeCloseTo(0.94, 2);
    expect(sar?.nutrientCreditNaCl).toBe(0);

    expect(evaluateIrrigationDurationGuard({ kcValidated: false, flowRateMeasured: true }).allowed).toBe(false);
    expect(evaluateIrrigationDurationGuard({ kcValidated: true, flowRateMeasured: false }).allowed).toBe(false);
  });

  it("V06: P5 RDX25 / P6 NABLARA / dates inversées bloqués ; N total ne devient pas crédit nitrate", () => {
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
    expect(p5Bad.reasons).toContain("IDENTITE_LABO_CONTRADICTOIRE_P5_RDX25");
    expect(p5Bad.reasons).toContain("DATES_LABO_INCOHERENTES_LIBERATION_AVANT_RECEPTION");
  });

  it("V07: stocké/prévu ≠ exécuté ; compost seulement préparé reste inconnu", () => {
    expect(
      calculateInputContribution({ state: "stocke", physicalForm: "solide", quantity: 50, massFraction: 0.2, proofId: "L1" })
        .qualified
    ).toBe(false);
    const compost = evaluateCompostContribution({
      state: "prepare",
      dryMatterAnalyzed: false,
      mineralizationDocumented: false,
    });
    expect(compost.status).toBe("INCONNU");
    expect(compost.creditKg).toBeNull();
  });

  it("V08: intervalle qui chevauche zéro -> indéterminé, pas de dose, réserves non mesurées inconnues", () => {
    const bal = computeFourBooksBalance({
      bookAExternalNeed: { low: 50, high: 70 },
      bookAOfferAlreadyExternalAbsorption: true,
      bookBContributions: [{ key: "eau-1", label: "Eau", interval: { low: 60, high: 80 }, qualified: true }],
      bookCReservesMeasured: false,
    });
    expect(bal.status).toBe("INDETERMINE_CHEVAUCHE_ZERO");
    expect(bal.reservesStatus).toBe("INCONNU");
    expect(bal.prescription).toBeNull();
  });

  it("V09: profils non validés listent les preuves manquantes précises", () => {
    const missing = listMissingProofs({
      hasValidatedArea: false,
      hasLiveTreeCount: false,
      hasObservedStage: false,
      hasValidatedWaterVolume: false,
      hasValidatedSoilLab: false,
      hasValidatedTargetYield: false,
    });
    expect(missing.length).toBe(6);
  });

  it("V10: dates impossibles ('2026-06-31') refusées", () => {
    expect(isValidCalendarDateIso("2026-06-31")).toBe(false);
    expect(isValidCalendarDateIso("2026-06-30")).toBe(true);
  });

  it("V11: A=100 kg, B=[50,70] qualifié -> R=[30,50] ; B partiellement inconnu -> INCONNU_BLOQUE", () => {
    const ok = computeFourBooksBalance({
      bookAExternalNeed: { low: 100, high: 100 },
      bookAOfferAlreadyExternalAbsorption: true,
      bookBContributions: [{ key: "fert-1", label: "Réalisé", interval: { low: 50, high: 70 }, qualified: true }],
      bookCReservesMeasured: false,
    });
    expect(ok.status).toBe("BILAN_QUALIFIE");
    expect(ok.remainingInterval).toEqual({ low: 30, high: 50 });

    const partial = computeFourBooksBalance({
      bookAExternalNeed: { low: 100, high: 100 },
      bookAOfferAlreadyExternalAbsorption: true,
      bookBContributions: [
        { key: "fert-1", label: "Réalisé", interval: { low: 50, high: 70 }, qualified: true },
        { key: "sol-1", label: "Sol", interval: null, qualified: false },
      ],
      bookCReservesMeasured: false,
    });
    expect(partial.status).toBe("INCONNU_BLOQUE");
    expect(partial.remainingInterval).toBeNull();
  });

  it("V12: vigilance pH/SAR/Cl/stress sans jamais proposer dose, acide ou gypse", () => {
    const res = evaluateChemistryAndStress({
      soilPh: 8.5,
      waterSar: 0.94,
      waterClMgL: 110,
      waterStressObserved: true,
    });
    expect(res.alerts.length).toBe(4);
    expect(res.prescription).toBeNull();
    expect(res.acidOrGypsumSuggested).toBe(false);
  });
});
