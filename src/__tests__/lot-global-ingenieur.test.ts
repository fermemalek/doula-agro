import { describe, it, expect } from "vitest";
import {
  EPPO_DISEASE_LIBRARY,
  EPPO_LIBRARY_VERSION,
  getEppoSheetsForCultureAndStage,
} from "@/data/eppo-library";
import {
  ACTIVE_SUBSTANCES_PEDAGOGY,
  findActiveSubstancePedagogy,
} from "@/data/active-substances-pedagogy";

describe("Lot Global Ingénieur — Bibliothèque EPPO embarquée (100 % hors ligne)", () => {
  it("expose une version de catalogue et des fiches embarquées sans image distante", () => {
    expect(EPPO_LIBRARY_VERSION).toMatch(/^\d{4}\.\d{2}\.\d+$/);
    expect(EPPO_DISEASE_LIBRARY.length).toBeGreaterThanOrEqual(10);

    for (const sheet of EPPO_DISEASE_LIBRARY) {
      if (sheet.eppoCode) {
        expect(sheet.eppoCode).toMatch(/^[A-Z0-9]{5,6}$/);
        expect(sheet.eppoUrl).toBe(`https://gd.eppo.int/taxon/${sheet.eppoCode}`);
        expect(sheet.eppoGalleryUrl).toBe(`https://gd.eppo.int/taxon/${sheet.eppoCode}/photos`);
      }
      expect(sheet.offlineSvgDataUri.startsWith("data:image/svg+xml")).toBe(true);
      expect(sheet.nameFr.length).toBeGreaterThan(2);
      expect(sheet.nameAr.length).toBeGreaterThan(2);
    }
  });

  it("respecte la matrice phénologique de Bilal (olivier sans chute_feuilles, pommier chancre/oïdium/tavelure, nectarinier cloque/criblure/moniliose)", () => {
    const oliveSheets = getEppoSheetsForCultureAndStage("olivier");
    expect(oliveSheets.every((s) => !s.stages.includes("chute_feuilles"))).toBe(true);
    expect(getEppoSheetsForCultureAndStage("olivier", "nouaison").some((s) => s.id === "olivier_anthracnose")).toBe(true);
    expect(oliveSheets.some((s) => s.eppoCode === "CYCLOL")).toBe(true);

    expect(getEppoSheetsForCultureAndStage("pommier", "chute_feuilles").some((s) => s.eppoCode === "NECTGA")).toBe(true);
    expect(getEppoSheetsForCultureAndStage("pommier", "floraison").some((s) => s.eppoCode === "PODOLE")).toBe(true);
    expect(getEppoSheetsForCultureAndStage("pommier", "maturation").some((s) => s.eppoCode === "VENTIN")).toBe(true);

    expect(getEppoSheetsForCultureAndStage("nectarinier", "chute_petales").some((s) => s.eppoCode === "TAPHDE")).toBe(true);
    expect(getEppoSheetsForCultureAndStage("nectarinier", "grossissement").some((s) => s.eppoCode === "STIGCA")).toBe(true);
    expect(getEppoSheetsForCultureAndStage("nectarinier", "post_recolte").some((s) => s.eppoCode === "MONILA")).toBe(true);
  });
});

describe("Lot Global Ingénieur — Fiches pédagogiques des matières actives", () => {
  it("distingue strictement Contact (plante) et Multisite (cible) pour Captane et bannit 'immunité anti-résistance'", () => {
    const captane = findActiveSubstancePedagogy("Captane 50");
    expect(captane).not.toBeNull();
    expect(captane?.fracIrac).toBe("FRAC M04");
    expect(captane?.chemicalFamilyFr).toBe("Phtalimides");
    expect(captane?.plantAction).toBe("contact");
    expect(captane?.targetAction).toBe("multisite");

    for (const item of ACTIVE_SUBSTANCES_PEDAGOGY) {
      const allText = `${item.howItWorksFr} ${item.prosFr} ${item.limitsFr} ${item.resistanceDetailFr}`.toLowerCase();
      expect(allText).not.toContain("immunité anti-résistance");
      expect(allText).not.toContain("immunite anti-resistance");
      expect(item.nameFr.length).toBeGreaterThan(2);
      expect(item.nameAr.length).toBeGreaterThan(2);
    }
  });
});
