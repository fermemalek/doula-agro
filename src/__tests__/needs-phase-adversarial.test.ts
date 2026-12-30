import { describe, it, expect } from "vitest";
import { computePhaseAndAnnualBooks, validateBookBEntry } from "../lib/needs-phase-ledger";
import {qualificationKey, observationScopeKey, type ProofScope, type PhaseObservation} from "../lib/va-phase-evidence";
import type { DraftBookBContribution } from "../lib/needs-draft-store";

const proofScope:ProofScope={parcelId:"p1",sectorId:"S1",campaignYear:2027,cropType:"olivier",cultivar:"SYNTH",rootstock:"SYNTH-PG",areaHa:2,liveTrees:300,targetYield:5,unitSource:"SYNTH-UNIT",contextValidated:true,acquisitionQualified:true,acquisitionEvidenceKey:"SYNTH-ACQ",element:"K",annualRef:"REF-VA-2027-K",annualNeed:100};
const phaseObservations:Record<string,PhaseObservation>={A:{phaseCode:"A",date:"2027-02-01",proofRef:"OBS-A",bbch:"",revision:1,scopeKey:observationScopeKey(proofScope)},B:{phaseCode:"B",date:"2027-03-01",proofRef:"OBS-B",bbch:"",revision:1,scopeKey:observationScopeKey(proofScope)}};
function prov(p:string,phaseNeedKgPerHa:number=p==="A"?40:60){const o=phaseObservations[p];return {sourceRef:"VA-PHASE-"+p,referenceId:proofScope.annualRef,observedStageValidated:true,phaseCode:p,qualificationKey:qualificationKey(proofScope),observationRevision:o.revision,observationDate:o.date,observationProofRef:o.proofRef,phaseNeedKgPerHa};}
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
    element:"K",unitScopeKey:observationScopeKey(proofScope),
    physicalFluxId:(over.proofRef??"PROOF-1")+"::"+(over.dateOrLot??"2027-02-01/L1"),
    executionStatus:over.low===0&&over.high===0?"ABSENCE_ATTESTEE":over.sourceType==="eau"||over.sourceType==="sol"?"MESURE_VERIFIEE":"EXECUTE_VERIFIE",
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

  it("A40/B60 générique : simulation ; faux calendrier A/B avec scope olivier bloqué", () => {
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

    // Un calendrier générique A/B n’est jamais le calendrier canonique olivier.
    const qual = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: 100,
      annualNeedReferenceId: "REF-VA-2027-K",
      proofScope,phaseObservations,
      phaseNeeds: { A: 40, B: 60 },
      phaseNeedProvenance: {
        A: prov("A"),
        B: prov("B"),
      },
      expectedPhaseCodes: ["A", "B"],
      blockedByConflict: false,
      entries,
    });
    expect(qual.status).toBe("INCONNU_BLOQUE");
    expect(qual.diagnostic).toBe("CALENDRIER_CANONIQUE_NON_RESPECTE");
    expect(qual.remainingInterval).toBeNull();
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
      proofScope,phaseObservations,
      phaseNeeds: { A: 100, B: 0 },
      phaseNeedProvenance: {
        A: prov("A",100),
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

  it("Calendrier générique [A,B] ne qualifie pas une campagne olivier, même avec zéro justifié et sourcé", () => {
    const res = computePhaseAndAnnualBooks({
      annualNeedKgPerHa: 100,
      annualNeedReferenceId: "REF-VA-2027-K",
      proofScope,phaseObservations,
      phaseNeeds: { A: 100, B: 0 },
      phaseNeedProvenance: {
        A: prov("A",100),
      },
      expectedPhaseCodes: ["A", "B"],
      justifiedZeroPhaseNeeds: {
        B: { justification: "Repos végétatif complet constaté, absorption nulle documentée", sourceRef: "OBS-VA-2027",phaseCode:"B",qualificationKey:qualificationKey(proofScope),zeroOfferRef:"SYNTH-ZERO-OFFER" },
      },
      blockedByConflict: false,
      entries: [
        makeEntry({ key: "e1", phaseCode: "A", sourceType: "eau", grossValue: 15, low: 10, high: 15, proofRef: "E1", dateOrLot: "D1" }),
        makeEntry({ key: "s1", phaseCode: "A", sourceType: "sol", grossValue: 20, low: 15, high: 20, proofRef: "S1", dateOrLot: "D2" }),
        makeEntry({ key: "f1", phaseCode: "A", sourceType: "fertilisant", grossValue: 40, low: 25, high: 35, proofRef: "F1", dateOrLot: "D3" }),
      ],
    });
    expect(res.phaseResults.OL1.status).toBe("INCONNU_BLOQUE");
    expect(res.diagnostic).toBe("CALENDRIER_CANONIQUE_NON_RESPECTE");
    expect(res.status).toBe("INCONNU_BLOQUE");
    expect(res.remainingInterval).toBeNull();
  });
});
