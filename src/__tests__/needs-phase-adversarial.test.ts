import { describe, it, expect } from "vitest";
import { computePhaseAndAnnualBooks, validateBookBEntry } from "../lib/needs-phase-ledger";
import type { DraftBookBContribution } from "../lib/needs-draft-store";

function makeEntry(over: Partial<DraftBookBContribution>): DraftBookBContribution {
  return {
    key: "k-1",
    phaseCode: "A",
    sourceType: "fertilisant",
    label: "Test",
    unit: "kg élément/ha",
    grossValue: 20,
    low: 10,
    high: 15,
    qualified: true,
    proofRef: "PROOF-1",
    dateOrLot: "2027-02-01/L1",
    ...over,
  };
}

describe("Contre-recette adversariale AG-BESOINS-003 (3 négatifs + positif A40/B60 + zéro justifié)", () => {
  it("Adversarial 1 : validateBookBEntry rejette unit='mg/L' (exige unité canonique kg élément/ha)", () => {
    const res = validateBookBEntry(makeEntry({ unit: "mg/L" }));
    expect(res.valid).toBe(false);
    expect(res.reason).toBe("UNITE_NON_CANONIQUE_CONVERSION_REQUISE");

    expect(validateBookBEntry(makeEntry({ unit: "kg élément/ha" })).valid).toBe(true);
  });

  it("Adversarial 2 : une contribution sur phase UNKNOWN bloque le bilan (jamais ignorée)", () => {
    const res = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: 100,
      phaseNeeds: { A: 100 },
      expectedPhaseCodes: ["A"],
      blockedByConflict: false,
      entries: [
        makeEntry({ key: "e1", phaseCode: "A", sourceType: "eau", proofRef: "E1", dateOrLot: "D1" }),
        makeEntry({ key: "s1", phaseCode: "A", sourceType: "sol", proofRef: "S1", dateOrLot: "D2" }),
        makeEntry({ key: "f1", phaseCode: "A", sourceType: "fertilisant", proofRef: "F1", dateOrLot: "D3" }),
        makeEntry({ key: "u1", phaseCode: "UNKNOWN", sourceType: "fertilisant", proofRef: "U1", dateOrLot: "D4" }),
      ],
    });
    expect(res.status).toBe("INCONNU_BLOQUE");
    expect(res.diagnostic).toBe("PHASE_INCONNUE_OU_HORS_CALENDRIER");
    expect(res.phaseResults.A.status).toBe("INCONNU_BLOQUE");
  });

  it("Adversarial 3 : annualNeedKgPerHa=null + phaseNeeds:{A:100} + 3 contributions qualifiées -> BLOQUÉ", () => {
    const res = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: null,
      phaseNeeds: { A: 100 },
      expectedPhaseCodes: ["A"],
      blockedByConflict: false,
      entries: [
        makeEntry({ key: "e1", phaseCode: "A", sourceType: "eau", proofRef: "E1", dateOrLot: "D1" }),
        makeEntry({ key: "s1", phaseCode: "A", sourceType: "sol", proofRef: "S1", dateOrLot: "D2" }),
        makeEntry({ key: "f1", phaseCode: "A", sourceType: "fertilisant", proofRef: "F1", dateOrLot: "D3" }),
      ],
    });
    expect(res.status).toBe("INCONNU_BLOQUE");
    expect(res.phaseResults.A.status).toBe("INCONNU_BLOQUE");
    expect(res.phaseResults.A.diagnostic).toBe("MODELE_ABSORPTION_ANNUEL_NON_VALIDE");
  });

  it("Positif A40/B60 : sans provenance phase -> SIMULATION_MANUELLE ; avec provenance + stade observé -> BILAN_QUALIFIE", () => {
    const entries = [
      makeEntry({
        key: "a-e",
        phaseCode: "A",
        sourceType: "eau",
        grossValue: 0,
        low: 0,
        high: 0,
        zeroJustification: "Aucune irrigation en phase A (pluviale)",
        proofRef: "EA1",
        dateOrLot: "D1",
      }),
      makeEntry({ key: "a-s", phaseCode: "A", sourceType: "sol", grossValue: 10, low: 4, high: 8, proofRef: "SA1", dateOrLot: "D2" }),
      makeEntry({ key: "a-f", phaseCode: "A", sourceType: "fertilisant", grossValue: 15, low: 6, high: 12, proofRef: "FA1", dateOrLot: "D3" }),
      makeEntry({ key: "b-e", phaseCode: "B", sourceType: "eau", grossValue: 15, low: 10, high: 12, proofRef: "EB1", dateOrLot: "D4" }),
      makeEntry({ key: "b-s", phaseCode: "B", sourceType: "sol", grossValue: 18, low: 10, high: 13, proofRef: "SB1", dateOrLot: "D5" }),
      makeEntry({ key: "b-f", phaseCode: "B", sourceType: "fertilisant", grossValue: 30, low: 20, high: 25, proofRef: "FB1", dateOrLot: "D6" }),
    ];

    // Sans provenance phase -> SIMULATION_MANUELLE (jamais BILAN_QUALIFIE)
    const sim = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: 100,
      phaseNeeds: { A: 40, B: 60 },
      expectedPhaseCodes: ["A", "B"],
      blockedByConflict: false,
      entries,
    });
    expect(sim.status).toBe("SIMULATION_MANUELLE");
    expect(sim.diagnostic).toBe("SIMULATION_NON_QUALIFIEE_SANS_DECISION");
    expect(sim.remainingInterval).toEqual({ low: 30, high: 50 });

    // Avec référence annuelle + provenance phase + stade observé validé -> BILAN_QUALIFIE
    const qual = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: 100,
      annualNeedReferenceId: "REF-VA-2027-K",
      phaseNeeds: { A: 40, B: 60 },
      phaseNeedProvenance: {
        A: { sourceRef: "VA-PHASE-A", referenceId: "REF-VA-2027-K", observedStageValidated: true },
        B: { sourceRef: "VA-PHASE-B", referenceId: "REF-VA-2027-K", observedStageValidated: true },
      },
      expectedPhaseCodes: ["A", "B"],
      blockedByConflict: false,
      entries,
    });
    expect(qual.phaseResults.A.remainingInterval).toEqual({ low: 20, high: 30 });
    expect(qual.phaseResults.B.remainingInterval).toEqual({ low: 10, high: 20 });
    expect(qual.status).toBe("BILAN_QUALIFIE");
    expect(qual.remainingInterval).toEqual({ low: 30, high: 50 });
  });

  it("Contre-test 1 : expectedPhaseCodes=['A','B'] avec phaseNeeds={A:100} (B absente) -> INCONNU_BLOQUE", () => {
    const res = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: 100,
      phaseNeeds: { A: 100 },
      expectedPhaseCodes: ["A", "B"],
      blockedByConflict: false,
      entries: [
        makeEntry({ key: "e1", phaseCode: "A", sourceType: "eau", proofRef: "E1", dateOrLot: "D1" }),
        makeEntry({ key: "s1", phaseCode: "A", sourceType: "sol", proofRef: "S1", dateOrLot: "D2" }),
        makeEntry({ key: "f1", phaseCode: "A", sourceType: "fertilisant", proofRef: "F1", dateOrLot: "D3" }),
      ],
    });
    expect(res.status).toBe("INCONNU_BLOQUE");
    expect(res.phaseResults.B.status).toBe("INCONNU_BLOQUE");
    expect(res.phaseResults.B.diagnostic).toBe("PHASE_ATTENDUE_MANQUANTE");
  });

  it("Contre-test 2 : expectedPhaseCodes=['A','B'] avec phaseNeeds={A:100, X:0} (X hors calendrier) -> INCONNU_BLOQUE", () => {
    const res = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: 100,
      phaseNeeds: { A: 100, X: 0 },
      expectedPhaseCodes: ["A", "B"],
      blockedByConflict: false,
      entries: [
        makeEntry({ key: "e1", phaseCode: "A", sourceType: "eau", proofRef: "E1", dateOrLot: "D1" }),
        makeEntry({ key: "s1", phaseCode: "A", sourceType: "sol", proofRef: "S1", dateOrLot: "D2" }),
        makeEntry({ key: "f1", phaseCode: "A", sourceType: "fertilisant", proofRef: "F1", dateOrLot: "D3" }),
      ],
    });
    expect(res.status).toBe("INCONNU_BLOQUE");
    expect(res.diagnostic).toBe("PHASE_BESOIN_HORS_CALENDRIER");
  });

  it("Contre-test 3 : expectedPhaseCodes=['A','B'] avec phaseNeeds={A:100, B:0} (zéro non justifié) -> INCONNU_BLOQUE", () => {
    const res = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: 100,
      phaseNeeds: { A: 100, B: 0 },
      expectedPhaseCodes: ["A", "B"],
      blockedByConflict: false,
      entries: [
        makeEntry({ key: "e1", phaseCode: "A", sourceType: "eau", proofRef: "E1", dateOrLot: "D1" }),
        makeEntry({ key: "s1", phaseCode: "A", sourceType: "sol", proofRef: "S1", dateOrLot: "D2" }),
        makeEntry({ key: "f1", phaseCode: "A", sourceType: "fertilisant", proofRef: "F1", dateOrLot: "D3" }),
      ],
    });
    expect(res.status).toBe("INCONNU_BLOQUE");
    expect(res.phaseResults.B.status).toBe("INCONNU_BLOQUE");
    expect(res.phaseResults.B.diagnostic).toBe("BESOIN_PHASE_ZERO_NON_JUSTIFIE");
  });

  it("Nouveau contre-test (zéro invalide) : B=0 justifié mais contribution B invalide (mg/L, négatifs, qualified=false) -> INCONNU_BLOQUE", () => {
    const res = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: 100,
      annualNeedReferenceId: "REF-VA-2027-K",
      phaseNeeds: { A: 100, B: 0 },
      phaseNeedProvenance: {
        A: { sourceRef: "VA-PHASE-A", referenceId: "REF-VA-2027-K", observedStageValidated: true },
      },
      expectedPhaseCodes: ["A", "B"],
      justifiedZeroPhaseNeeds: {
        B: { justification: "Repos végétatif complet", sourceRef: "OBS-VA-2027" },
      },
      blockedByConflict: false,
      entries: [
        makeEntry({ key: "e1", phaseCode: "A", sourceType: "eau", grossValue: 15, low: 10, high: 15, proofRef: "E1", dateOrLot: "D1" }),
        makeEntry({ key: "s1", phaseCode: "A", sourceType: "sol", grossValue: 20, low: 15, high: 20, proofRef: "S1", dateOrLot: "D2" }),
        makeEntry({ key: "f1", phaseCode: "A", sourceType: "fertilisant", grossValue: 40, low: 25, high: 35, proofRef: "F1", dateOrLot: "D3" }),
        makeEntry({
          key: "b-bad",
          phaseCode: "B",
          sourceType: "fertilisant",
          unit: "mg/L",
          grossValue: -5,
          low: -5,
          high: -1,
          qualified: false,
          proofRef: "BAD-1",
          dateOrLot: "D-BAD",
        }),
      ],
    });
    expect(res.status).toBe("INCONNU_BLOQUE");
    expect(res.remainingInterval).toBeNull();
  });

  it("Vrai positif calendrier complet ['A','B'] qualifié avec besoin de phase B=0 justifié et sourcé -> BILAN_QUALIFIE", () => {
    const res = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: 100,
      annualNeedReferenceId: "REF-VA-2027-K",
      phaseNeeds: { A: 100, B: 0 },
      phaseNeedProvenance: {
        A: { sourceRef: "VA-PHASE-A", referenceId: "REF-VA-2027-K", observedStageValidated: true },
      },
      expectedPhaseCodes: ["A", "B"],
      justifiedZeroPhaseNeeds: {
        B: { justification: "Repos végétatif complet constaté, absorption nulle documentée", sourceRef: "OBS-VA-2027" },
      },
      blockedByConflict: false,
      entries: [
        makeEntry({ key: "e1", phaseCode: "A", sourceType: "eau", grossValue: 15, low: 10, high: 15, proofRef: "E1", dateOrLot: "D1" }),
        makeEntry({ key: "s1", phaseCode: "A", sourceType: "sol", grossValue: 20, low: 15, high: 20, proofRef: "S1", dateOrLot: "D2" }),
        makeEntry({ key: "f1", phaseCode: "A", sourceType: "fertilisant", grossValue: 40, low: 25, high: 35, proofRef: "F1", dateOrLot: "D3" }),
      ],
    });
    expect(res.phaseResults.B.status).toBe("EQUILIBRE_CONDITIONNEL");
    expect(res.phaseResults.B.diagnostic).toBe("BESOIN_PHASE_ZERO_JUSTIFIE");
    expect(res.status).toBe("BILAN_QUALIFIE");
    expect(res.remainingInterval).toEqual({ low: 30, high: 50 });
  });
});
