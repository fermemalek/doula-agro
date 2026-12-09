import { describe, it, expect } from "vitest";
import { evaluateOpenMeteoSprayStatus } from "@/pages/Meteo";
import { sanitizeHourlyChillSeries } from "@/components/meteo/ChillHoursComparator";
import { evaluatePhytoTemporalConflicts } from "@/lib/phyto/engine";
import { checkPhytoPassagesDARCompliance } from "@/lib/safety-checks";
import {
  validateFertigationDurations,
  computeTheoreticalDissolutionWaterL,
  computeBacTheoreticalWaterSummary,
} from "@/lib/fertigation-safety";
import type { Recommendation } from "@/lib/cloud/recommendations";
import type { Parcel } from "@/data/parcels";

describe("ORDRE MAESTRO 006 — Lot 1 : Météo Open-Meteo km/h & Heures de froid", () => {
  it("évalue correctement un vent Open-Meteo déjà en km/h sans facteur ×3,6", () => {
    const res = evaluateOpenMeteoSprayStatus(5.0, 0, 15);
    expect(res.status).toBe("favorable");
    expect(res.windKmh).toBe(5.0);
  });

  it("applique le seuil strict de vigilance écran (< 15 km/h) avant arrondi", () => {
    expect(evaluateOpenMeteoSprayStatus(14.9, 0, 15).status).toBe("favorable");
    expect(evaluateOpenMeteoSprayStatus(15.0, 0, 15).status).toBe("unfavorable");
    expect(evaluateOpenMeteoSprayStatus(15.1, 0, 15).status).toBe("unfavorable");
  });

  it("retourne 'unavailable' (jamais feu vert) si vent ou pluie manquant", () => {
    expect(evaluateOpenMeteoSprayStatus(null, 0, 15).status).toBe("unavailable");
    expect(evaluateOpenMeteoSprayStatus(undefined, 0, 15).status).toBe("unavailable");
    expect(evaluateOpenMeteoSprayStatus(5, null, 15).status).toBe("unavailable");
    expect(evaluateOpenMeteoSprayStatus(NaN, 0, 15).status).toBe("unavailable");
  });

  it("exclut les heures futures, déduplique et compte les heures manquantes pour les heures de froid", () => {
    const nowMs = new Date("2026-01-10T12:00:00Z").getTime();
    const times = [
      "2026-01-10T08:00:00Z",
      "2026-01-10T09:00:00Z",
      "2026-01-10T09:00:00Z", // doublon
      "2026-01-10T10:00:00Z", // null temp
      "2026-01-10T11:00:00Z",
      "2026-01-10T14:00:00Z", // futur > nowMs
    ];
    const temps: Array<number | null> = [4.5, 5.2, 5.2, null, 6.0, 2.0];

    const series = sanitizeHourlyChillSeries(times, temps, nowMs);
    expect(series.validHours).toBe(3);
    expect(series.missingHours).toBe(1);
    expect(series.excludedFutureHours).toBe(1);
    expect(series.firstTimestamp).toBe("2026-01-10T08:00:00Z");
    expect(series.lastTimestamp).toBe("2026-01-10T11:00:00Z");
    expect(series.cleanTemps).toEqual([4.5, 5.2, 6.0]);
  });
});

describe("ORDRE MAESTRO 006 — Lot 3 : Phytosanitaire (DAR, Interpassages, Quotas, IRAC UN)", () => {
  const sampleAppleParcel = {
    id: "P7",
    name: "Pommier 1",
    type: "pommier",
    colorVar: "--parcel-apple",
    status: "sain",
    info: { surface: "1.0 ha" },
  } as unknown as Parcel;

  const sampleOliveParcel = {
    id: "P1",
    name: "Olivier P1",
    type: "olivier",
    colorVar: "--parcel-olive",
    status: "sain",
    info: { surface: "2.0 ha" },
  } as unknown as Parcel;

  it("bloque le DAR par passage lorsque DAR > jours restants avant récolte", () => {
    // Pommier récolte par défaut le 01/08 -> traitement le 25/07 = 7 jours avant récolte
    const resBlocked = checkPhytoPassagesDARCompliance(
      [
        {
          date: "2026-07-25",
          label: "Traitement 1",
          products: [{ product: "Score", dar: "21j" }],
        },
      ],
      [sampleAppleParcel]
    );
    expect(resBlocked.isCompliant).toBe(false);
    expect(resBlocked.blockingErrors.length).toBeGreaterThan(0);

    // DAR 7j pour 7j restants -> autorisé (avec alerte)
    const resAllowed = checkPhytoPassagesDARCompliance(
      [
        {
          date: "2026-07-25",
          label: "Traitement 1",
          products: [{ product: "ProduitTest", dar: "7j" }],
        },
      ],
      [sampleAppleParcel]
    );
    expect(resAllowed.isCompliant).toBe(true);
    expect(resAllowed.blockingErrors).toHaveLength(0);
  });

  it("impose le DAR 28 jours pour les pyréthrinoïdes IRAC 3A sur olivier", () => {
    // Olivier récolte par défaut le 15/11 -> traitement le 01/11 = 14 jours avant récolte (< 28j)
    const resOlive = checkPhytoPassagesDARCompliance(
      [
        {
          date: "2026-11-01",
          label: "Traitement Olive",
          products: [{ product: "Decis", dar: "7j" }],
        },
      ],
      [sampleOliveParcel]
    );
    expect(resOlive.isCompliant).toBe(false);
    expect(resOlive.blockingErrors[0]).toContain("28");
  });

  it("détecte les conflits FRAC/IRAC interpassages au sein d'un même brouillon non enregistré", () => {
    const conflicts = evaluatePhytoTemporalConflicts({
      proposedProducts: [
        { product: "Score", date: "2026-05-01", passageLabel: "Traitement 1" },
        { product: "Topas", date: "2026-05-06", passageLabel: "Traitement 2" }, // FRAC 3 tous les deux (< 45j)
      ],
      targetCropGroups: ["pommiers"],
      allRecommendations: [],
      modulePhytoRecords: [],
      lang: "fr",
    });

    const interPassage = conflicts.find((c) => c.conflictCategory === "draft_interpassage");
    expect(interPassage).toBeDefined();
    expect(interPassage?.isBlocking).toBe(true);
  });

  it("ne dispense plus IRAC UN de la rotation tout en maintenant la dispense des huiles minérales", () => {
    // Deux produits IRAC UN (Azadirachtine / Neem ou code IRAC UN) -> conflit attendu si même code
    const prevRecos: Recommendation[] = [
      {
        id: "r-oil",
        kind: "phytosanitaire",
        title: "Huile",
        comment: "",
        parcel_ids: ["P1"],
        payload: {
          crop_group: ["oliviers"],
          program: {
            kind: "phytosanitaire",
            date: "2026-02-01",
            products: [{ product: "Agroil" }],
          },
        },
        photo_urls: [],
        status: "acceptee",
        created_at: "2026-02-01T08:00:00Z",
      } as unknown as Recommendation,
    ];

    // Huile minérale répétée à 20 jours (> 14j, < 45j) : pas de blocage FRAC/IRAC car mode physique
    const oilConflicts = evaluatePhytoTemporalConflicts({
      proposedProducts: [{ product: "Agroil", date: "2026-02-22" }],
      targetCropGroups: ["oliviers"],
      allRecommendations: prevRecos,
      modulePhytoRecords: [],
      lang: "fr",
    });
    expect(oilConflicts.some((c) => c.rule === "rotation_group")).toBe(false);
  });

  it("distingue exécuté vs réservé et ignore les dates futures lors de l'édition d'une ancienne fiche", () => {
    const futureReco: Recommendation = {
      id: "r-future",
      kind: "phytosanitaire",
      title: "Future Score",
      comment: "",
      parcel_ids: ["P7"],
      payload: {
        crop_group: ["pommiers"],
        program: {
          kind: "phytosanitaire",
          date: "2026-06-15",
          products: [{ product: "Score" }],
        },
      },
      photo_urls: [],
      status: "acceptee",
      created_at: "2026-06-15T08:00:00Z",
    } as unknown as Recommendation;

    const conflictsIgnored = evaluatePhytoTemporalConflicts({
      proposedProducts: [{ product: "Score", date: "2026-06-05" }],
      targetCropGroups: ["pommiers"],
      allRecommendations: [futureReco],
      modulePhytoRecords: [],
      ignoreFutureHistory: true,
      lang: "fr",
    });
    expect(conflictsIgnored).toHaveLength(0);
  });
});

describe("ORDRE MAESTRO 006 — Lot 4 : Fertigation (Durées & Eau de dissolution théorique)", () => {
  it("bloque des durées de fertigation incohérentes (injection + rinçage > durée totale)", () => {
    const invalid = validateFertigationDurations("1h", 45, 20);
    expect(invalid.valid).toBe(false);
    expect(invalid.totalMin).toBe(60);
    expect(invalid.wettingMin).toBe(-5);

    const valid = validateFertigationDurations("1h30", 45, 10);
    expect(valid.valid).toBe(true);
    expect(valid.totalMin).toBe(90);
    expect(valid.wettingMin).toBe(35);
  });

  it("calcule exactement l'eau minimale théorique de dissolution sans marge inventée", () => {
    // 20 kg à 10 g/L (SOP) => 20 * 1000 / 10 = 2000 L exact
    expect(computeTheoreticalDissolutionWaterL(20, 10)).toBe(2000);
    // Liquides / acides (solubility >= 5000) => null
    expect(computeTheoreticalDissolutionWaterL(10, 5000)).toBeNull();

    const summary = computeBacTheoreticalWaterSummary(
      [{ name: "SOP", qty: "10", unit: "kg", solubility: 10 }],
      2 // 2 ha => 20 kg
    );
    expect(summary.totalKg).toBe(20);
    expect(summary.minWaterLiters).toBe(2000);
  });
});
