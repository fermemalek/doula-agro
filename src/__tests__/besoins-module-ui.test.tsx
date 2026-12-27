import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BesoinsModule } from "../components/modules/BesoinsModule";
import { saveNeedsDraft, type ParcelNeedsDraft } from "../lib/needs-draft-store";
import type { Parcel } from "../data/parcels";

vi.mock("@/lib/modules-store", () => ({
  useModuleRecords: () => [],
}));

vi.mock("@/lib/i18n", () => ({
  useTranslation: () => ({ lang: "fr", t: (k: string) => k }),
}));

vi.mock("@/lib/router-compat", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) =>
    React.createElement("a", { href: to }, children),
}));

const FAKE_PARCEL: Parcel = {
  id: "p1",
  name: "Parcelle Test Fictive P1",
  type: "olivier",
  color: "#16a34a",
  icon: "olive",
  info: { surface: "2 ha", arbres: "282", dimensions: "120x180" },
} as unknown as Parcel;

describe("AG-BESOINS-003 — Rendu réel de BesoinsModule (Ingénieur vs Exécutant)", () => {
  beforeEach(() => {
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

  it("affiche le parcours ingénieur 6 étapes (champs éditables, 4 livres, preuves manquantes, export hors ligne)", () => {
    const html = renderToStaticMarkup(
      React.createElement(BesoinsModule, {
        parcel: FAKE_PARCEL,
        canEdit: true,
        onNavigate: () => {},
      })
    );
    expect(html).toContain("VA-STRATEGIE-2027-001");
    expect(html).toContain("Secteur homogène");
    expect(html).toContain("Observation phénologique");
    expect(html).toContain("Quatre livres de comptes");
    expect(html).toContain("Voir les preuves manquantes (6)");
    expect(html).toContain("Exporter le bilan (hors ligne JSON)");
  });

  it("affiche strictement en lecture seule pour l'exécutant (canEdit=false)", () => {
    const html = renderToStaticMarkup(
      React.createElement(BesoinsModule, {
        parcel: FAKE_PARCEL,
        canEdit: false,
        onNavigate: () => {},
      })
    );
    expect(html).toContain("Consultation en lecture seule");
    expect(html).not.toContain("Enregistrer le brouillon local");
    expect(html).not.toContain('aria-label="Secteur homogène"');
  });

  it("charge un brouillon local qualifié et reflète Ca brut, SAR, ECw et décompte réel des preuves manquantes", () => {
    const year = new Date().getFullYear();
    const draft: ParcelNeedsDraft = {
      parcelId: "p1",
      campaignYear: year,
      updatedAt: "2026-12-27T16:00:00.000Z",
      version: 2,
      sectorId: "S1-Chemlel",
      cultivar: "Chemlel",
      rootstock: "",
      validatedAreaHa: 2,
      liveTreesCount: 282,
      targetYieldTHa: 5,
      annualNeedKgElementPerHa: { K: 98 },
      contextNote: "",
      contextValidated: true,
      sourceRef: "RELEVE-2027",
      observedStageCode: "OL-02",
      observedStageDate: "2026-03-15",
      observedBbch: "BBCH 55",
      observedProofRef: "PHOTO-2026-03-15",
      waterStressObserved: true,
      waterVolumeM3: 1000,
      waterCaMgL: 80,
      waterMgMgL: 35,
      waterNaMgL: 40,
      waterClMgL: 110,
      waterEcDsM: 0.98,
      waterProofRef: "LAB-EAU-F1",
      soilPh: 8.3,
      soilLabProofRef: "LAB-SOL-P1",
      soilMethodConfirmed: true,
      soilHorizonDocumented: true,
      revisionHistory: [{ version: 2, updatedAt: "2026-12-27T16:00:00.000Z", summary: "Test v2" }],
    };
    saveNeedsDraft(draft);

    const html = renderToStaticMarkup(
      React.createElement(BesoinsModule, {
        parcel: FAKE_PARCEL,
        canEdit: true,
        onNavigate: () => {},
      })
    );
    expect(html).toContain("Données déjà présentes dans Doula Agro (lecture seule)");
    expect(html).toContain("Aucune ressaisie requise");
    expect(html).toContain("Voir les preuves manquantes (0)");
    expect(html).toContain("141 arbres/ha");
    expect(html).toContain("80 kg Ca brut");
    expect(html).toContain("35,46 kg/arbre");
    expect(html).toContain("Afficher la bibliothèque secondaire R001");
    expect(html).not.toContain("FAO Eau (Table 1) : salinité");
  });
});
