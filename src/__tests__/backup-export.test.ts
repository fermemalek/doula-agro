import { describe, it, expect, vi } from "vitest";
import {
  buildBackupExportSnapshot,
  createExportFileName,
  sha256Hex,
  type ReadOnlySupabaseClient,
} from "../lib/backup-export";

function createFakeStorage(entries: Record<string, string>) {
  const keys = Object.keys(entries);
  return {
    get length() {
      return keys.length;
    },
    key(i: number) {
      return keys[i] ?? null;
    },
    getItem(k: string) {
      return entries[k] ?? null;
    },
  };
}

describe("FM-EXPORT-009 — backup-export (lecture seule, non destructif)", () => {
  it("génère des noms de fichiers horodatés et uniques (non-écrasement)", () => {
    const a = createExportFileName(new Date("2026-12-27T15:00:00.000Z"));
    const b = createExportFileName(new Date("2026-12-27T15:00:00.000Z"));
    expect(a).toMatch(/^doula-agro-export-v2-2026-12-27T15-00-00-000Z-[a-z0-9]+\.json$/);
    expect(a).not.toBe(b);
  });

  it("exclut les clés sensibles, calcule un SHA-256 vérifiable et n'effectue aucune écriture", async () => {
    const rangeMock = vi.fn(async () => ({
      data: [{ id: "p1", name: "Parcelle test" }], error: null, count: 1,
    }));
    const orderMock = vi.fn(() => ({ range: rangeMock }));
    const selectMock = vi.fn(() => ({ order: orderMock }));
    const fromMock = vi.fn(() => ({ select: selectMock }));
    const fakeSupabase: ReadOnlySupabaseClient = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: { user: { id: "u1" } } } })),
      },
      from: fromMock,
    };

    const snapshot = await buildBackupExportSnapshot({
      now: new Date("2026-12-27T15:00:00.000Z"),
      storage: createFakeStorage({
        "doula-config": '{"lang":"fr"}',
        "sb-access-token": "MUST_NOT_APPEAR",
        "supabase.auth.token": "MUST_NOT_APPEAR",
        "user_password": "MUST_NOT_APPEAR",
      }),
      readIndexedDB: async () => [
        { name: "ff_offline_v1", stores: { outbox: [{ id: "op1" }], photos_outbox: [], conflict_log: [] }, rowCount: 1 },
      ],
      supabaseClient: fakeSupabase,
      tables: ["parcels", "module_records"],
    });

    expect(snapshot.readOnly).toBe(true);
    expect(snapshot.data.local.localStorage).toEqual({ "doula-config": '{"lang":"fr"}' });
    expect(snapshot.inventory.localStorageKeyCount).toBe(1);
    expect(snapshot.inventory.indexedDbCount).toBe(1);
    expect(snapshot.inventory.supabaseTablesOk).toBe(2);
    expect(snapshot.inventory.supabaseRowCount).toBe(2);
    expect(snapshot.checksums.payloadSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(fromMock).toHaveBeenCalledTimes(2);
    expect(selectMock).toHaveBeenCalledWith("*", { count: "exact" });
    expect(orderMock).toHaveBeenCalledWith("id", { ascending: true });
    expect(rangeMock).toHaveBeenCalledWith(0, 499);
    // Storage photos non incluses -> jamais "complete" à tort
    expect(snapshot.completeness).toBe("partial");
    expect(snapshot.missingResources).toContain("supabase_storage_files");

    const recomputed = await sha256Hex(JSON.stringify(snapshot.data, null, 2));
    expect(snapshot.checksums.payloadSha256).toBe(recomputed);
  });

  it("signale explicitement un export partiel lorsqu'une table est refusée (RLS/erreur)", async () => {
    const fakeSupabase: ReadOnlySupabaseClient = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: { user: { id: "u1" } } } })),
      },
      from: (table: string) => ({
        select: () => ({
          order: () => ({
            range: async () =>
              table === "parcel_predictions"
                ? { data: null, error: { message: "permission denied for table parcel_predictions", code: "42501" }, count: null }
                : { data: [{ id: "1" }], error: null, count: 1 },
          }),
        }),
      }),
    };

    const snapshot = await buildBackupExportSnapshot({
      storage: createFakeStorage({}),
      readIndexedDB: async () => [],
      supabaseClient: fakeSupabase,
      tables: ["parcels", "parcel_predictions"],
    });

    expect(snapshot.completeness).toBe("partial");
    expect(snapshot.inventory.supabaseTablesOk).toBe(1);
    expect(snapshot.inventory.supabaseTablesFailed).toBe(1);
    expect(snapshot.missingResources).toContain("supabase:parcel_predictions");
    expect(snapshot.warnings.some((w) => w.includes("parcel_predictions"))).toBe(true);
  });
});
