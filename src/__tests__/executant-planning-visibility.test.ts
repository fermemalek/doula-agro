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
