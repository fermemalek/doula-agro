import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BesoinsModule } from "../components/modules/BesoinsModule";
import {
  buildSafePrefillFromExisting,
  convertCeToDsMByDeclaredUnit,
  extractExistingSoilRecords,
  extractExistingWaterRecords,
  parseDateToIso,
  parseLocaleNumber,
  summarizeExistingInputs,
} from "../lib/needs-existing-records";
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
  info: { surface: "3.5 ha", arbres: "610" },
} as unknown as Parcel;

describe("VA-RECTIF-LOCAL-001 (contrôle final Bilal) — Cas synthétiques complets", () => {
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

  it("1. Zéro archive mais données indicatives analyses.ts présentes -> ARCHIVE_INDICATIVE, jamais promues ni préremplies", () => {
    const html = renderToStaticMarkup(
      React.createElement(BesoinsModule, {
        parcel: SYNTH_PARCEL,
        canEdit: true,
        onNavigate: () => {},
      })
    );
    expect(html).toContain("ARCHIVE_INDICATIVE");
    expect(html).toContain("Référence préremplie analyses.ts");
    expect(html).toContain("Archive indicative non reliée à la parcelle");
    expect(html).not.toContain("Données déjà présentes (documenté / non qualifié — contrôle humain requis)");

    // P5/P6 en conflit documentaire même en fallback indicatif
    const p5Html = renderToStaticMarkup(
      React.createElement(BesoinsModule, {
        parcel: { ...SYNTH_PARCEL, id: "nablara", type: "nectarine" } as unknown as Parcel,
        canEdit: true,
        onNavigate: () => {},
      })
    );
    expect(p5Html).toContain("CONFLIT_BLOQUE");
  });

  it("2. Deux bulletins sol contradictoires -> blocage sans sélection arbitraire du 1er résultat", () => {
    const soil = extractExistingSoilRecords("p3", [
      { id: "s1", date: "14/02/2026", ph: "7,9", identityConfirmed: true, proofId: "P1", unitsConfirmed: true, ecMethodConfirmed: true },
      { id: "s2", date: "20/02/2026", ph: "8,1", identityConfirmed: true, proofId: "P2", unitsConfirmed: true, ecMethodConfirmed: true },
    ]);
    const prefill = buildSafePrefillFromExisting({ soilRecords: soil, waterRecords: [] });
    expect(prefill.blockedByConflict).toBe(true);
    expect(prefill.reasons).toContain("VERSIONS_SOL_MULTIPLES_A_ARBITRER");
    expect(prefill.prefill).toBeNull();
  });

  it("3. Eau source non reliée (linkedToParcel=false) -> ARCHIVE_INDICATIVE et pas de préremplissage", () => {
    const water = extractExistingWaterRecords([
      {
        id: "w1",
        date: "12/03/2026",
        source: "Forage Synthétique",
        method: "Bulletin",
        ce: "620",
        ceUnit: "µS/cm",
        chlorure: "64",
        bicarbonate: "140",
        calcium: "55",
        magnesium: "22",
        linkedToParcel: false,
        unitsConfirmed: true,
        proofId: "W-1",
      },
    ]);
    expect(water[0].status).toBe("ARCHIVE_INDICATIVE");
    expect(water[0].cl).toBe(64);
    expect(water[0].hco3).toBe(140);
    expect(water[0].ecwDsM).toBe(0.62);
    expect(buildSafePrefillFromExisting({ soilRecords: [], waterRecords: water }).prefill).toBeNull();
  });

  it("4. Dates / unités / méthode manquantes -> aucune date inventée, pas de conversion ECw sans unité déclarée", () => {
    expect(convertCeToDsMByDeclaredUnit(620, null)).toBeNull();
    expect(convertCeToDsMByDeclaredUnit(620, "µS/cm")).toBe(0.62);
    expect(convertCeToDsMByDeclaredUnit(1.2, "dS/m")).toBe(1.2);

    const soil = extractExistingSoilRecords("p3", [{ id: "s-nodate", ph: "7,8", agroQualification: "VALIDE" }]);
    expect(soil[0].dateIso).toBeNull();
    expect(soil[0].status).toBe("CONFLIT_BLOQUE");
    expect(soil[0].conflictReasons).toContain("DATE_ABSENTE_OU_INVALIDE");
  });

  it("5. Format texte JJ/MM/AAAA, virgule décimale et préremplissage sûr quand identité certaine", () => {
    expect(parseDateToIso("14/02/2026")).toBe("2026-02-14");
    expect(parseLocaleNumber("7,95")).toBe(7.95);
    expect(parseLocaleNumber("—")).toBeNull();

    const water = extractExistingWaterRecords([
      {
        id: "w-ok",
        date: "14/02/2026",
        source: "Forage Synthétique Nord",
        method: "ISO-Eau",
        ce: "620",
        ceUnit: "µS/cm",
        chlorure: "64",
        bicarbonate: "140",
        calcium: "55",
        magnesium: "22",
        sodium: "28",
        linkedToParcel: true,
        unitsConfirmed: true,
        proofId: "W-CERT-1",
      },
    ]);
    const prefill = buildSafePrefillFromExisting({ soilRecords: [], waterRecords: water });
    expect(prefill.blockedByConflict).toBe(false);
    expect(prefill.prefill?.waterCaMgL).toBe(55);
    expect(prefill.prefill?.waterEcDsM).toBe(0.62);
  });

  it("6. Faux résultat bloqué quand manque une preuve sur un apport (statut+proofId seuls insuffisants)", () => {
    const inputs = summarizeExistingInputs({
      fertilisation: [
        // Manque quantité, lot, unité, réconciliation -> NON qualifié
        { status: "execute", proofId: "BON-1" },
        // Complet et réconcilié -> qualifié
        { status: "execute", proofId: "BON-2", lotId: "LOT-9", unit: "kg", effectiveQuantity: "45,5", reconciled: true },
        // Prévu -> non qualifié
        { status: "prevu", proofId: "BON-3", lotId: "LOT-9", unit: "kg", effectiveQuantity: "20", reconciled: true },
      ],
      irrigation: [],
      amendement: [],
    });
    expect(inputs.executedQualifiedCount).toBe(1);
    expect(inputs.plannedOrArchiveCount).toBe(2);
  });
});
