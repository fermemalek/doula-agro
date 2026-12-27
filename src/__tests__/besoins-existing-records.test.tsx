import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BesoinsModule } from "../components/modules/BesoinsModule";
import {
  buildSafePrefillFromExisting,
  extractExistingSoilRecords,
  extractExistingWaterRecords,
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

describe("VA-RECTIF-LOCAL-001 — Réutilisation réelle des archives (données synthétiques distinctes)", () => {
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

  it("affiche les vraies valeurs existantes (sol/eau/provenance/méthode/statut/conclusion) et préremplit sans ressaisie", () => {
    mockRecordsByModule = {
      "analyse-sol": [
        {
          id: "sol-synth-1",
          date: "2026-02-14",
          source: "Labo Synthétique A",
          method: "ISO-SYNTH-1:5",
          ph: 7.9,
          ce: 410,
          calcaireActif: 4.5,
          potassium: 0.72,
          cec: 11.4,
          conclusion: "Salinité non préoccupante, surveillance ordinaire",
          agroQualification: "A_VERIFIER",
        },
      ],
      "analyse-eau": [
        {
          id: "eau-synth-1",
          date: "2026-02-10",
          source: "Forage Synthétique Nord",
          method: "Bulletin Eau Synth",
          ph: 7.3,
          ce: 620,
          ca: 55,
          mg: 22,
          na: 28,
          cl: 64,
          conclusion: "Eau adaptée à l'arboriculture",
          agroQualification: "A_VERIFIER",
        },
      ],
      fertilisation: [
        { id: "f1", date: "2026-03-01", status: "execute", proofId: "BON-EXEC-99" },
        { id: "f2", date: "2026-03-10", status: "prevu" },
        { id: "f3", date: "2026-03-15", status: "execute" }, // sans preuve -> non qualifié
      ],
      irrigation: [{ id: "i1", date: "2026-03-05" }],
      amendement: [],
    };

    const html = renderToStaticMarkup(
      React.createElement(BesoinsModule, {
        parcel: SYNTH_PARCEL,
        canEdit: true,
        onNavigate: () => {},
      })
    );

    expect(html).toContain("Labo Synthétique A");
    expect(html).toContain("ISO-SYNTH-1:5");
    expect(html).toContain("Salinité non préoccupante, surveillance ordinaire");
    expect(html).toContain("Forage Synthétique Nord");
    expect(html).toContain("Eau adaptée à l&#x27;arboriculture");
    expect(html).toContain("DOCUMENTEE_NON_QUALIFIEE");
    expect(html).toContain("Exécutés qualifiés (avec preuve) : <b>1</b>");
    expect(html).toContain("Prévus / archives non prouvés : <b>2</b>");
    expect(html).toContain("Données déjà présentes (documenté / non qualifié — contrôle humain requis)");

    // Preuve de non-ressaisie via buildSafePrefillFromExisting
    const soil = extractExistingSoilRecords("p3", mockRecordsByModule["analyse-sol"]);
    const water = extractExistingWaterRecords(mockRecordsByModule["analyse-eau"]);
    const prefillRes = buildSafePrefillFromExisting({ soilRecords: soil, waterRecords: water });
    expect(prefillRes.blockedByConflict).toBe(false);
    expect(prefillRes.prefill?.soilPh).toBe(7.9);
    expect(prefillRes.prefill?.waterCaMgL).toBe(55);
    expect(prefillRes.prefill?.waterEcDsM).toBe(0.62);
  });

  it("bloque le préremplissage et le recalcul en cas de conflit d'identité ou de dates inversées", () => {
    const conflictParcel: Parcel = { ...SYNTH_PARCEL, id: "nablara", type: "nectarine" } as unknown as Parcel;
    mockRecordsByModule = {
      "analyse-sol": [
        {
          id: "sol-conflict-1",
          date: "2026-05-10",
          labLabel: "P5 RDX25",
          receptionDate: "2026-05-10",
          releaseDate: "2025-02-01",
          ph: 8.1,
        },
      ],
      "analyse-eau": [],
      fertilisation: [],
      irrigation: [],
      amendement: [],
    };

    const html = renderToStaticMarkup(
      React.createElement(BesoinsModule, {
        parcel: conflictParcel,
        canEdit: true,
        onNavigate: () => {},
      })
    );

    expect(html).toContain("CONFLIT_BLOQUE");
    expect(html).toContain("BLOQUÉ (conflit d&#x27;identité/date — aucun recalcul)");
    expect(html).not.toContain("Données déjà présentes (documenté / non qualifié");

    const soil = extractExistingSoilRecords("nablara", mockRecordsByModule["analyse-sol"]);
    const prefillRes = buildSafePrefillFromExisting({ soilRecords: soil, waterRecords: [] });
    expect(prefillRes.blockedByConflict).toBe(true);
    expect(prefillRes.prefill).toBeNull();
  });

  it("affiche INCONNU sur archives manquantes et distingue apport exécuté qualifié vs prévu", () => {
    const html = renderToStaticMarkup(
      React.createElement(BesoinsModule, {
        parcel: SYNTH_PARCEL,
        canEdit: false,
        onNavigate: () => {},
      })
    );
    expect(html).toContain("Statut : INCONNU (aucune analyse sol rattachée sur cette parcelle)");
    expect(html).toContain("Statut : INCONNU (aucune analyse eau rattachée sur cette parcelle)");

    const inputs = summarizeExistingInputs({
      fertilisation: [
        { status: "execute", proofId: "P-1" },
        { status: "prevu", proofId: "P-2" },
      ],
      irrigation: [],
      amendement: [],
    });
    expect(inputs.executedQualifiedCount).toBe(1);
    expect(inputs.plannedOrArchiveCount).toBe(1);
  });
});
