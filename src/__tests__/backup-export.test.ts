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
    const selectMock = vi.fn(async () => ({
      data: [{ id: "p1", name: "Parcelle test" }],
      error: null,
    }));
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
        { name: "doula_offline", stores: { outbox: [{ id: "op1" }] }, rowCount: 1 },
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
    expect(selectMock).toHaveBeenCalledWith("*");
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
        select: async () =>
          table === "farm_members"
            ? { data: null, error: { message: "permission denied for table farm_members" } }
            : { data: [{ id: "1" }], error: null },
      }),
    };

    const snapshot = await buildBackupExportSnapshot({
      storage: createFakeStorage({}),
      readIndexedDB: async () => [],
      supabaseClient: fakeSupabase,
      tables: ["parcels", "farm_members"],
    });

    expect(snapshot.completeness).toBe("partial");
    expect(snapshot.inventory.supabaseTablesOk).toBe(1);
    expect(snapshot.inventory.supabaseTablesFailed).toBe(1);
    expect(snapshot.missingResources).toContain("supabase:farm_members");
    expect(snapshot.warnings.some((w) => w.includes("farm_members"))).toBe(true);
  });

  it("n'exporte que la file agricole du compte authentifié et aucun secret",async()=>{
    const uid="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222";
    const data=createFakeStorage({["fm-ag-outbox-v2:"+uid]:"[]",["fm-ag-reviews-v3:"+uid]:"[]",["fm-ag-outbox-v2:"+other]:"OTHER_PRIVATE",["fm-ag-reviews-v3:"+other]:"OTHER_PRIVATE","sb-auth-token":"SECRET"});
    const client={auth:{getSession:async()=>({data:{session:{user:{id:uid}}}})},from:()=>({select:async()=>({data:[],error:null})})};
    const snap=await buildBackupExportSnapshot({storage:data,readIndexedDB:async()=>[],supabaseClient:client,tables:[]});
    expect(Object.keys(snap.data.local.localStorage).sort()).toEqual(["fm-ag-outbox-v2:"+uid,"fm-ag-reviews-v3:"+uid].sort());
    expect(JSON.stringify(snap)).not.toContain("OTHER_PRIVATE");
    const blocked=await buildBackupExportSnapshot({storage:data,readIndexedDB:async()=>[],supabaseClient:{...client,auth:{getSession:async()=>({data:{session:null}})}},tables:[]});
    expect(blocked.data.local.localStorage).toEqual({});expect(blocked.missingResources).toContain("farm_reminder_queue");
  });
});
