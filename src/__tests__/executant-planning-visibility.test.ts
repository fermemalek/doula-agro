import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { validateRecommendationAndPurchases } from "@/lib/reco-validation";
import type { Recommendation } from "@/lib/cloud/recommendations";
import type { Parcel } from "@/data/parcels";

describe("Planification vers Exécutant — Fertigation hors saison & visibilité", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T08:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("planifie bien une Fert. Irrigation en Phase 5 (20/12/2026) avec avertissement explicite (plus d'acceptation silencieuse)", async () => {
    const parcels: Parcel[] = [
      { id: "p1", name: "Olivier P1", type: "olivier", status: "ok", info: { surface: "2" } } as any,
      { id: "p2", name: "Olivier P2", type: "olivier", status: "ok", info: { surface: "2" } } as any,
      { id: "p3", name: "Olivier P3", type: "olivier", status: "ok", info: { surface: "2" } } as any,
      { id: "p4", name: "Olivier P4", type: "olivier", status: "ok", info: { surface: "2" } } as any,
    ];

    const reco: Recommendation = {
      id: "reco-fert-dec-2026",
      farm_id: "farm-1",
      created_by: "ing-1",
      kind: "fertilisation",
      title: "الزيتون (Olivier P1 et P2 P3 P4) - 2026-12-20 (Programme A2)",
      comment: "Test fertigation décembre",
      parcel_ids: ["p1", "p2", "p3", "p4"],
      status: "envoyee",
      created_at: "2026-12-10T07:42:00Z",
      payload: {
        method: "irrigation",
        crop_group: ["oliviers"],
        program: {
          kind: "irrigation",
          label: "Programme A2",
          date: "2026-12-20",
          irrigationTime: "1h00",
          entries: [
            { bac: "B", items: [{ name: "Sulfate de Potassium", qty: "10", unit: "kg", price: "0" }] },
            { bac: "D", items: [{ name: "Acide Nitrique", qty: "2", unit: "L", price: "0" }] },
          ],
        },
      },
    } as any;

    const addedRecords: Array<{ parcelId: string; kind: string; data: any }> = [];

    const res = await validateRecommendationAndPurchases({
      reco,
      parcels,
      suppliers: [],
      addPurchase: vi.fn(),
      acceptReco: vi.fn().mockResolvedValue(undefined),
      addModuleRecord: (parcelId, kind, data) => {
        addedRecords.push({ parcelId, kind, data });
      },
      options: {
        markAsExecutedIfPast: false,
      },
    });

    expect(res.clonedCount).toBe(4);
    expect(addedRecords).toHaveLength(4);
    expect(addedRecords.every((r) => r.kind === "fertilisation")).toBe(true);
    expect(addedRecords.every((r) => r.data.status === "planifie")).toBe(true);
    expect(addedRecords.every((r) => r.data.reco_id === reco.id)).toBe(true);
    expect(addedRecords.every((r) => r.data.executedAt === undefined && r.data.executed_at === undefined)).toBe(true);
    expect(res.warnings && res.warnings.some((w) => w.includes("Hors période habituelle de fertigation"))).toBe(true);
  });
});


describe("Recette métier R01-R02 — eau claire Nablara P5", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2027-02-02T08:00:00Z")); });
  afterEach(() => vi.useRealTimers());
  function fixture(frequency: number, date = "2027-02-02", ids = ["p5"]) {
    const records: any[] = [];
    const addPurchase = vi.fn();
    const acceptReco = vi.fn().mockResolvedValue(undefined);
    const args = {
      reco: { id: "recette-eau-" + frequency, farm_id: "test", kind: "irrigation", title: "Eau claire Nablara", parcel_ids: ids, status: "envoyee", created_at: "2027-02-02T08:00:00Z", payload: { program: { date, pureIrrigationTime: "1h00", pureIrrigationFrequency: frequency } } } as unknown as Recommendation,
      parcels: [{ id: "p5", name: "Nablara P5", type: "nectarinier", info: { surface: "2" } }] as unknown as Parcel[],
      suppliers: [], addPurchase, acceptReco,
      addModuleRecord: (parcelId: string, kind: string, data: any) => { records.push({parcelId, kind, data}); },
      options: { markAsExecutedIfPast: false, customStartHour: "07:00" },
    };
    return {args, records, addPurchase, acceptReco};
  }
  it.each([[1, ["2027-02-03"]], [3, ["2027-02-03", "2027-02-05", "2027-02-07"]]] as const)("programme %i passages sans achat", async (freq, dates) => {
    const f = fixture(freq);
    const result = await validateRecommendationAndPurchases(f.args);
    expect(f.records.map(r => r.data.date)).toEqual(dates);
    expect(f.records.every(r => r.parcelId === "p5" && r.kind === "irrigation" && r.data.duration === "1" && r.data.dateStartHour === "07:00" && r.data.status === "planifie")).toBe(true);
    expect(result.createdPurchasesCount).toBe(0);
    expect(f.addPurchase).not.toHaveBeenCalled();
    expect(f.acceptReco).toHaveBeenCalledTimes(1);
  });
  it.each([[1,"2027-02-30",["p5"]],[0,"2027-02-02",["p5"]],[8,"2027-02-02",["p5"]],[1,"2027-02-02",[]],[1,"2027-02-02",["p5","inconnue"]]] as [number,string,string[]][])("refuse entrée invalide sans écriture", async (freq,date,ids) => {
    const f = fixture(freq,date,ids);
    await expect(validateRecommendationAndPurchases(f.args)).rejects.toThrow();
    expect(f.records).toHaveLength(0);
    expect(f.addPurchase).not.toHaveBeenCalled();
    expect(f.acceptReco).not.toHaveBeenCalled();
  });
});
