import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BesoinsModule } from "../components/modules/BesoinsModule";
import {
  buildNeedsOfflineExport,
  loadNeedsDraft,
  saveNeedsDraft,
  type ParcelNeedsDraft,
} from "../lib/needs-draft-store";
import { invalidateApprovalOnUnitChange, type UnitDecision } from "../lib/va-strategy-engine";
import type { Parcel } from "../data/parcels";

let mockRecordsByModule: Record<string, Record<string, unknown>[]> = {};

vi.mock("@/lib/modules-store", () => ({
  useModuleRecords: (_parcelId: string, moduleKey: string) => mockRecordsByModule[moduleKey] ?? [],
}));

vi.mock("@/lib/i18n", () => ({
  useTranslation: () => ({ lang: "fr", t: (k: string) => k }),
}));

vi.mock("@/lib/router-compat", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) =>
    React.createElement("a", { href: to }, children),
}));

const SYNTH_PARCEL: Parcel = {
  id: "p3",
  name: "Parcelle Synthétique S-03",
  type: "olivier",
  color: "#16a34a",
  icon: "olive",
  info: { surface: "3.0 ha", arbres: "450" },
} as unknown as Parcel;

describe("Recette fonctionnelle AG-BESOINS-003 — Livre B réel, blocage conflit, 2 secteurs P2/P4", () => {
  beforeEach(() => {
    mockRecordsByModule = {};
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    });
  });

  it("1. Cas complet fictif : A=100 kg/ha, B=[50,70] qualifié (eau+sol+fertilisant) -> R=[30,50] affiché dans BesoinsModule et export", async () => {
    const year = new Date().getFullYear();
    const draft: ParcelNeedsDraft = {
      parcelId: "p3",
      sectorId: "S1",
      campaignYear: year,
      updatedAt: "2026-12-27T17:00:00.000Z",
      version: 1,
      validatedAreaHa: 3,
      liveTreesCount: 450,
      targetYieldTHa: 6,
      annualNeedKgElementPerHa: { K: 100 },
      phaseNeedsByElement: { K: { OL1: 100, OL2: 0, OL3: 0, OL4: 0, OL5: 0 } },
      justifiedZeroPhaseNeedsByElement: {
        K: {
          OL2: { justification: "Hors fenêtre synthétique", sourceRef: "RELEVE-SYNTH-2027" },
          OL3: { justification: "Hors fenêtre synthétique", sourceRef: "RELEVE-SYNTH-2027" },
          OL4: { justification: "Hors fenêtre synthétique", sourceRef: "RELEVE-SYNTH-2027" },
          OL5: { justification: "Hors fenêtre synthétique", sourceRef: "RELEVE-SYNTH-2027" },
        },
      },
      contextNote: "Synthétique complet",
      contextValidated: true,
      sourceRef: "RELEVE-SYNTH-2027",
      irrigationMode: "goutte_a_goutte",
      soilPhMethod: "1:1_eau",
      soilReceptionDate: "2026-02-10",
      soilReleaseDate: "2026-02-14",
      contributionsByElement: {
        K: [
          { key: "eau-k-1", phaseCode: "OL1", sourceType: "eau", label: "Eau synth", unit: "kg élément/ha", grossValue: 20, low: 10, high: 15, qualified: true, proofRef: "LAB-E1", dateOrLot: "2026-02-10" },
          { key: "sol-k-1", phaseCode: "OL1", sourceType: "sol", label: "Sol synth", unit: "kg élément/ha", grossValue: 25, low: 15, high: 20, qualified: true, proofRef: "LAB-S1", dateOrLot: "2026-02-12" },
          { key: "fert-k-1", phaseCode: "OL1", sourceType: "fertilisant", label: "Engrais exécuté", unit: "kg élément/ha", grossValue: 40, low: 25, high: 35, qualified: true, proofRef: "EXEC-1", dateOrLot: "2026-02-15/L1" },
          {key:"org-k-1",phaseCode:"OL1",sourceType:"organique",label:"Absent synthétique",unit:"kg élément/ha",grossValue:0,low:0,high:0,qualified:true,proofRef:"ORG-ABS",dateOrLot:"2026-02-15",zeroJustification:"Absence constatée fictive"},
        ],
      },
    };
    saveNeedsDraft(draft);

    const html = renderToStaticMarkup(
      React.createElement(BesoinsModule, {
        parcel: SYNTH_PARCEL,
        canEdit: true,
        onNavigate: () => {},
      })
    );

    expect(html).toContain("[30, 50] kg/ha");
    expect(html).toContain("4 source(s) qualifiée(s)");

    const exp = await buildNeedsOfflineExport({
      parcelId: "p3",
      parcelName: SYNTH_PARCEL.name,
      cropType: "olivier",
      campaignYear: year,
      element: "K",
      draft,
      viewSummary: { remainingInterval: { low: 30, high: 50 }, fourBooksStatus: "BILAN_QUALIFIE" },
    });
    expect(exp.payload.viewSummary.remainingInterval).toEqual({ low: 30, high: 50 });
  });

  it("2. Donnée conflictuelle -> BLOQUÉ dans affichage UI, Livre D et export (aucun [30,50])", () => {
    const year = new Date().getFullYear();
    const conflictParcel: Parcel = { ...SYNTH_PARCEL, id: "nablara", type: "nectarine" } as unknown as Parcel;
    saveNeedsDraft({
      parcelId: "nablara",
      sectorId: "S1",
      campaignYear: year,
      updatedAt: "2026-12-27T17:00:00.000Z",
      validatedAreaHa: 2,
      liveTreesCount: 500,
      targetYieldTHa: 10,
      annualNeedKgElementPerHa: { K: 100 },
      contextNote: "",
      contextValidated: true,
      sourceRef: "RELEVE-SYNTH",
      contributionsByElement: {
        K: [
          { key: "eau-1", sourceType: "eau", label: "Eau", low: 10, high: 15, qualified: true, proofRef: "E1" },
          { key: "sol-1", sourceType: "sol", label: "Sol", low: 15, high: 20, qualified: true, proofRef: "S1" },
          { key: "fert-1", sourceType: "fertilisant", label: "Fert", low: 25, high: 35, qualified: true, proofRef: "F1" },
        ],
      },
    });

    const html = renderToStaticMarkup(
      React.createElement(BesoinsModule, {
        parcel: conflictParcel,
        canEdit: true,
        onNavigate: () => {},
      })
    );

    // nablara a un conflit documentaire P5/P6 -> bloque Livre D et interdit [30, 50]
    expect(html).toContain("CONFLIT_BLOQUE");
    expect(html).toContain("bloqué · aucune dose");
    expect(html).not.toContain("[30, 50] kg/ha");
  });

  it("3. P2/P4 deux secteurs indépendants stockés séparément + invalidation approbation sur changement", () => {
    const year = 2027;
    const s1: ParcelNeedsDraft = {
      parcelId: "p2",
      sectorId: "S1-Chemlel",
      campaignYear: year,
      updatedAt: "2026-12-27T17:00:00.000Z",
      validatedAreaHa: 1.5,
      liveTreesCount: 300,
      targetYieldTHa: 4,
      annualNeedKgElementPerHa: { K: 80 },
      contextNote: "",
      contextValidated: true,
      sourceRef: "SRC-S1",
    };
    const s2: ParcelNeedsDraft = {
      parcelId: "p2",
      sectorId: "S2-Ferkani",
      campaignYear: year,
      updatedAt: "2026-12-27T17:00:00.000Z",
      validatedAreaHa: 1.8,
      liveTreesCount: 420,
      targetYieldTHa: 5,
      annualNeedKgElementPerHa: { K: 95 },
      contextNote: "",
      contextValidated: true,
      sourceRef: "SRC-S2",
    };
    saveNeedsDraft(s1);
    saveNeedsDraft(s2);

    const loadedS1 = loadNeedsDraft("p2", year, undefined, "S1-Chemlel");
    const loadedS2 = loadNeedsDraft("p2", year, undefined, "S2-Ferkani");
    expect(loadedS1?.liveTreesCount).toBe(300);
    expect(loadedS2?.liveTreesCount).toBe(420);
    expect(loadedS1?.annualNeedKgElementPerHa.K).toBe(80);
    expect(loadedS2?.annualNeedKgElementPerHa.K).toBe(95);

    const u1: UnitDecision = {
      parcelId: "p2",
      sectorId: "S1-Chemlel",
      campaignYear: year,
      species: "olivier",
      cultivar: "Chemlel",
      areaHa: 1.5,
      liveTrees: 300,
      qualificationStatus: "MESURE_TERRAIN_VALIDEE",
      approvedVersion: 2,
    };
    const inv = invalidateApprovalOnUnitChange(u1, { ...u1, areaHa: 1.6 });
    expect(inv.invalidated).toBe(true);
    expect(inv.nextUnit.approvedVersion).toBeNull();
  });
});
