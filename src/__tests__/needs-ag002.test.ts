import { describe, it, expect } from "vitest";
import {
  calculateInputContribution,
  calculateSoilStockIndicative,
  calculateWaterContribution,
  evaluateDensityCompatibility,
  evaluatePhaseFractions,
  oxideToElement,
  validateMultiSpeciesAreas,
} from "../lib/needs-calculations";
import { buildNeedsView, type QualifiedNeedsData } from "../lib/needs-view";
import {
  buildNeedsOfflineExport,
  draftToQualifiedNeedsData,
  loadNeedsDraft,
  saveNeedsDraft,
  type ParcelNeedsDraft,
} from "../lib/needs-draft-store";
import { referencesFor } from "../lib/needs-references";

describe("AG-BESOINS-002 — qualification bilan nutritionnel parcellaire par phase", () => {
  it("complément de recette : sur besoin annuel 100 kg, deux phases 0–60% et 0–60% bloquent", () => {
    const res = evaluatePhaseFractions(100, [
      { code: "OL1", start: 0, end: 0.6, hasMeasurement: true },
      { code: "OL2", start: 0, end: 0.6, hasMeasurement: true },
    ]);
    expect(res.blocked).toBe(true);
    expect(res.reason).toBe("CHEVAUCHEMENT_FRACTIONS_PHASES");
    expect(res.totalAllocatedKg).toBeNull();
  });

  it("complément de recette : sur besoin annuel 100 kg, 0–60% puis 60–100% donnent 100 kg", () => {
    const res = evaluatePhaseFractions(100, [
      { code: "OL1", start: 0, end: 0.6, hasMeasurement: true },
      { code: "OL2", start: 0.6, end: 1.0, hasMeasurement: true },
    ]);
    expect(res.blocked).toBe(false);
    expect(res.totalAllocatedKg).toBeCloseTo(100, 6);
    expect(res.phases[0].phaseNeedKg).toBeCloseTo(60, 6);
    expect(res.phases[1].phaseNeedKg).toBeCloseTo(40, 6);
  });

  it("complément de recette : une phase passée sans mesure reste inconnue (jamais 0)", () => {
    const res = evaluatePhaseFractions(100, [
      { code: "OL1", start: 0, end: 0.6, hasMeasurement: false, isPast: true },
      { code: "OL2", start: 0.6, end: 1.0, hasMeasurement: true, isPast: false },
    ]);
    expect(res.phases[0].status).toBe("INCONNU_BLOQUE");
    expect(res.phases[0].measuredStatus).toBe("INCONNU_SANS_MESURE");
  });

  it("buildNeedsView bloque également deux phases 0–60% et 0–60% sur 100 kg", () => {
    const parcel = { id: "p1", name: "Olivier P1", type: "olivier", info: { surface: "2 ha" } };
    const data: QualifiedNeedsData = {
      parcelId: "p1",
      campaignYear: 2026,
      contextStatus: "VALIDE",
      contextSourceId: "SRC-1",
      targetYield: { value: 5, unit: "t/ha", status: "VALIDE", sourceId: "SRC-1" },
      annualNeeds: [
        {
          element: "N",
          basis: "ABSORPTION",
          value: 100,
          unit: "kg élément/ha",
          status: "VALIDE",
          sourceId: "SRC-1",
          referenceId: "REF-1",
        },
      ],
      phases: [
        {
          code: "OL1",
          observedStart: "2025-12-01",
          observedEnd: "2026-03-01",
          status: "OBSERVE_VALIDE",
          sourceId: "SRC-1",
          fractions: [{ element: "N", start: 0, end: 0.6, status: "VALIDE", sourceId: "SRC-1", referenceId: "REF-1" }],
          contributions: [],
        },
        {
          code: "OL2",
          observedStart: "2026-03-02",
          observedEnd: "2026-06-01",
          status: "OBSERVE_VALIDE",
          sourceId: "SRC-1",
          fractions: [{ element: "N", start: 0, end: 0.6, status: "VALIDE", sourceId: "SRC-1", referenceId: "REF-1" }],
          contributions: [],
        },
      ],
    };
    const view = buildNeedsView(parcel, 2026, "N", data);
    expect(view.status).toBe("PROVISOIRE_BLOQUE");
    expect(view.reasons).toContain("FRACTIONS_PHASES_CHEVAUCHEMENT_OU_DEPASSEMENT");
    expect(view.rows.every((r) => r.remaining === null)).toBe(true);
  });

  it("scénario de densité incompatible bloque la transposition", () => {
    // P1: 141 arbres/ha vs Haïfa 400-600 arbres/ha
    const compat = evaluateDensityCompatibility({
      localDensityTreesPerHa: 141,
      refMinTreesPerHa: 400,
      refMaxTreesPerHa: 600,
    });
    expect(compat.compatible).toBe(false);
    expect(compat.blocked).toBe(true);
    expect(compat.reason).toBe("DENSITE_INCOMPATIBLE_TRANSPOSITION_BLOQUEE");
  });

  it("deux espèces sur une parcelle ne doublent pas la surface", () => {
    const bad = validateMultiSpeciesAreas(2, [
      { species: "Gala One", areaHa: 2 },
      { species: "Pollinisateur", areaHa: 2 },
    ]);
    expect(bad.valid).toBe(false);
    expect(bad.reason).toBe("SOMME_SURFACES_ESPECES_DEPASSE_PARCELLE");

    const ok = validateMultiSpeciesAreas(2, [
      { species: "Gala One", areaHa: 1.7 },
      { species: "Pollinisateur", areaHa: 0.3 },
    ]);
    expect(ok.valid).toBe(true);
    expect(ok.sumHa).toBeCloseTo(2, 6);
  });

  it("conversions oxyde -> élément normalisées", () => {
    expect(oxideToElement(22.91, "P2O5").valueKgElement).toBeCloseTo(10, 4);
    expect(oxideToElement(12.05, "K2O").valueKgElement).toBeCloseTo(10, 4);
    expect(oxideToElement(13.99, "CaO").valueKgElement).toBeCloseTo(10, 4);
    expect(oxideToElement(16.58, "MgO").valueKgElement).toBeCloseTo(10, 4);
  });

  it("eau : 1000 m³ × 80 mg Ca/L = 80 kg Ca brut ; NO3 -> N = 14/62 ; SO4 -> S = 32/96", () => {
    const ca = calculateWaterContribution({ concentrationMgPerL: 80, volumeM3: 1000, species: "Ca" });
    expect(ca?.grossKgElement).toBeCloseTo(80, 6);
    expect(ca?.effectiveKgElement).toBeNull();

    const no3 = calculateWaterContribution({ concentrationMgPerL: 62, volumeM3: 1000, species: "NO3" });
    expect(no3?.grossKgElement).toBeCloseTo(14, 6);

    const so4 = calculateWaterContribution({ concentrationMgPerL: 96, volumeM3: 1000, species: "SO4" });
    expect(so4?.grossKgElement).toBeCloseTo(32, 6);
  });

  it("sol indicatif et intrant prévu vs exécuté", () => {
    const soil = calculateSoilStockIndicative({
      mgPerKg: 50,
      surfaceHa: 1,
      depthM: 0.3,
      bulkDensityKgM3: 1300,
      wettedFraction: 0.5,
    });
    expect(soil?.stockKg).toBeCloseTo(97.5, 4);
    expect(soil?.assimilableCreditKg).toBeNull();

    const planned = calculateInputContribution({
      state: "prevu",
      physicalForm: "solide",
      quantity: 100,
      massFraction: 0.46,
      proofId: "DOC-1",
    });
    expect(planned.qualified).toBe(false);
    expect(planned.contributedKg).toBe(0);

    const executed = calculateInputContribution({
      state: "execute",
      physicalForm: "solide",
      quantity: 100,
      massFraction: 0.46,
      proofId: "EXEC-1",
    });
    expect(executed.qualified).toBe(true);
    expect(executed.contributedKg).toBeCloseTo(46, 4);
  });

  it("brouillon local modifiable et export hors ligne sans fuite de données privées", async () => {
    const mem = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };
    const draft: ParcelNeedsDraft = {
      parcelId: "p1",
      campaignYear: 2026,
      updatedAt: "2026-12-27T15:00:00.000Z",
      validatedAreaHa: 2,
      liveTreesCount: 282,
      targetYieldTHa: 5,
      annualNeedKgElementPerHa: { K: 98 },
      contextNote: "Test fictif",
      contextValidated: true,
      sourceRef: "RELEVE-TEST",
    };
    expect(saveNeedsDraft(draft, fakeStorage)).toBe(true);
    const loaded = loadNeedsDraft("p1", 2026, fakeStorage);
    expect(loaded?.liveTreesCount).toBe(282);

    const qData = draftToQualifiedNeedsData(loaded, "K");
    expect(qData?.annualNeeds?.[0]?.value).toBe(98);

    const exp = await buildNeedsOfflineExport({
      parcelId: "p1",
      parcelName: "Olivier P1",
      cropType: "olivier",
      campaignYear: 2026,
      element: "K",
      draft: loaded,
      viewSummary: { status: "PROVISOIRE_BLOQUE" },
    });
    expect(exp.checksumSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(exp.payload.nonPrescriptive).toBe(true);

    // Vérifier présence des scénarios densité Haïfa dans le référentiel
    const oliveRefs = referencesFor("olivier", "N");
    expect(oliveRefs.some((r) => r.id === "HL-O-47A" && r.densityTreesPerHa === "417 arbres/ha")).toBe(true);
  });
});
