import { supabase } from "@/integrations/supabase/client";

/**
 * FM-EXPORT-009 — Export seul, strictement en lecture seule et non destructif.
 * Aucune écriture, aucune suppression, aucune restauration, aucune migration,
 * aucune synchronisation automatique déclenchée.
 */

export const BACKUP_EXPORT_FORMAT = "doula-agro-backup-export-v2";
export const BACKUP_EXPORT_VERSION = "2.0.0";

const PRIVATE_KEY_PATTERN =
  /supabase|auth|token|secret|password|session|apikey|api[_.-]?key|credential|jwt/i;

export const SUPABASE_EXPORT_TABLES = [
  "farms",
  "farm_members",
  "parcels",
  "trees",
  "module_records",
  "recommendations",
  "tasks",
  "task_executions",
  "alerts",
  "programs",
  "supplier_purchases",
  "parcel_predictions",
  "parcel_sections_config",
] as const;

export type ExportCompleteness = "complete" | "partial";

export type TableExportEntry = {
  table: string;
  status: "ok" | "error" | "skipped_unauthenticated";
  rowCount: number;
  rows: unknown[];
  error?: string;
};

export type IndexedDbExportEntry = {
  name: string;
  stores: Record<string, unknown[]>;
  rowCount: number;
};

export type BackupExportInventory = {
  localStorageKeyCount: number;
  indexedDbCount: number;
  indexedDbRowCount: number;
  supabaseTablesOk: number;
  supabaseTablesFailed: number;
  supabaseTablesSkipped: number;
  supabaseRowCount: number;
  storageExported: false;
};

export type BackupExportSnapshot = {
  format: typeof BACKUP_EXPORT_FORMAT;
  version: typeof BACKUP_EXPORT_VERSION;
  createdAt: string;
  readOnly: true;
  completeness: ExportCompleteness;
  warnings: string[];
  missingResources: string[];
  exclusions: string[];
  inventory: BackupExportInventory;
  checksums: {
    localSha256: string;
    supabaseSha256: string;
    payloadSha256: string;
  };
  data: {
    local: {
      localStorage: Record<string, string>;
      indexedDB: IndexedDbExportEntry[];
    };
    supabase: {
      authenticated: boolean;
      tables: TableExportEntry[];
    };
    storage: {
      status: "not_exported";
      note: string;
    };
  };
};

export type BackupExportDownloadResult = {
  fileName: string;
  completeness: ExportCompleteness;
  warnings: string[];
  checksumSha256: string;
  inventory: BackupExportInventory;
};

export type ReadOnlySupabaseClient = {
  auth: {
    getSession: () => Promise<{ data: { session: unknown } }>;
  };
  from: (table: string) => {
    select: (columns: string) => Promise<{ data: unknown[] | null; error: { message?: string } | null }>;
  };
};

export type BuildBackupExportOptions = {
  now?: Date;
  storage?: Pick<Storage, "length" | "key" | "getItem"> | null;
  readIndexedDB?: () => Promise<IndexedDbExportEntry[]>;
  supabaseClient?: ReadOnlySupabaseClient;
  tables?: readonly string[];
};

export function createExportFileName(now: Date = new Date()): string {
  const iso = now.toISOString().replace(/[:.]/g, "-");
  const suffix = Math.random().toString(36).slice(2, 6);
  return `doula-agro-export-v2-${iso}-${suffix}.json`;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  if (typeof crypto !== "undefined" && crypto.subtle?.digest) {
    const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  throw new Error("Web Crypto SHA-256 indisponible dans cet environnement");
}

function serializeSafe(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, val) => {
      if (typeof Blob !== "undefined" && val instanceof Blob) {
        return {
          __type: "Blob",
          size: val.size,
          mime: val.type,
          note: "Contenu binaire non inclus",
        };
      }
      return val;
    },
    2
  );
}

async function exportSingleIndexedDb(name: string): Promise<IndexedDbExportEntry> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onerror = () => reject(request.error ?? new Error(`IndexedDB open error: ${name}`));
    request.onsuccess = () => {
      const db = request.result;
      const stores: Record<string, unknown[]> = {};
      let rowCount = 0;
      const storeNames = Array.from(db.objectStoreNames).filter(
        (storeName) => !PRIVATE_KEY_PATTERN.test(storeName)
      );
      if (storeNames.length === 0) {
        db.close();
        resolve({ name, stores, rowCount: 0 });
        return;
      }
      const tx = db.transaction(storeNames, "readonly");
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error(`IndexedDB readonly transaction error: ${name}`));
      };
      tx.oncomplete = () => {
        db.close();
        resolve({ name, stores, rowCount });
      };
      for (const storeName of storeNames) {
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          stores[storeName] = rows;
          rowCount += rows.length;
        };
      }
    };
  });
}

async function readBrowserIndexedDb(): Promise<IndexedDbExportEntry[]> {
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") {
    return [];
  }
  const dbInfos = await indexedDB.databases();
  const result: IndexedDbExportEntry[] = [];
  for (const info of dbInfos) {
    if (info.name && !PRIVATE_KEY_PATTERN.test(info.name)) {
      result.push(await exportSingleIndexedDb(info.name));
    }
  }
  return result;
}

export async function buildBackupExportSnapshot(
  options: BuildBackupExportOptions = {}
): Promise<BackupExportSnapshot> {
  const now = options.now ?? new Date();
  const warnings: string[] = [];
  const missingResources: string[] = [];

  // 1. localStorage (lecture seule, clés sensibles exclues)
  const localStorageDump: Record<string, string> = {};
  const farmQueueKeys: string[] = [];
  const storageRef =
    options.storage !== undefined
      ? options.storage
      : typeof localStorage !== "undefined"
        ? localStorage
        : null;

  if (storageRef) {
    for (let i = 0; i < storageRef.length; i++) {
      const key = storageRef.key(i);
      if(key&&/^fm-ag-(outbox-v2|reviews-v3):/.test(key)){farmQueueKeys.push(key);continue;}
      if (key && !PRIVATE_KEY_PATTERN.test(key)) {
        localStorageDump[key] = storageRef.getItem(key) ?? "";
      }
    }
  } else {
    warnings.push("localStorage indisponible dans cet environnement.");
    missingResources.push("localStorage");
  }

  // 2. IndexedDB (lecture seule, bases et stores sensibles exclus)
  let indexedDbDump: IndexedDbExportEntry[] = [];
  try {
    indexedDbDump = options.readIndexedDB
      ? await options.readIndexedDB()
      : await readBrowserIndexedDb();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    warnings.push(`IndexedDB partiellement ou non accessible : ${msg}`);
    missingResources.push("indexedDB");
  }

  // 3. Supabase (lecture seule via session autorisée uniquement)
  const client = (options.supabaseClient ?? (supabase as unknown as ReadOnlySupabaseClient));
  const tablesToRead = options.tables ?? SUPABASE_EXPORT_TABLES;
  const supabaseTables: TableExportEntry[] = [];
  let authenticated = false;
  let authenticatedUid: string|null=null;

  try {
    const { data: sessionData } = await client.auth.getSession();
    authenticated = Boolean(sessionData?.session);
    const uid=(sessionData?.session as {user?:{id?:string}}|null)?.user?.id;
    if(uid&&/^[0-9a-f-]{36}$/i.test(uid))authenticatedUid=uid;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    warnings.push(`Impossible de vérifier la session Supabase : ${msg}`);
  }

  // Queue/revision data are owner-scoped: never include another owner's stored data.
  for(const key of farmQueueKeys){
    if(authenticatedUid && (key===`fm-ag-outbox-v2:${authenticatedUid}`||key===`fm-ag-reviews-v3:${authenticatedUid}`))localStorageDump[key]=storageRef?.getItem(key)??"";
  }
  if(farmQueueKeys.length&&!authenticatedUid){warnings.push("File agricole exclue : compte non confirmé.");missingResources.push("farm_reminder_queue");}
  if (!authenticated) {
    warnings.push(
      "Session Supabase absente ou hors ligne : les tables distantes n'ont pas été exportées."
    );
    missingResources.push("supabase_tables");
    for (const table of tablesToRead) {
      supabaseTables.push({
        table,
        status: "skipped_unauthenticated",
        rowCount: 0,
        rows: [],
      });
    }
  } else {
    for (const table of tablesToRead) {
      try {
        const { data, error } = await client.from(table).select("*");
        if (error) {
          const message = error.message || "Accès refusé ou erreur lecture";
          supabaseTables.push({
            table,
            status: "error",
            rowCount: 0,
            rows: [],
            error: message,
          });
          warnings.push(`Table Supabase '${table}' non exportée : ${message}`);
          missingResources.push(`supabase:${table}`);
        } else {
          const rows = Array.isArray(data) ? data : [];
          supabaseTables.push({
            table,
            status: "ok",
            rowCount: rows.length,
            rows,
          });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        supabaseTables.push({
          table,
          status: "error",
          rowCount: 0,
          rows: [],
          error: message,
        });
        warnings.push(`Table Supabase '${table}' inaccessible : ${message}`);
        missingResources.push(`supabase:${table}`);
      }
    }
  }

  // 4. Storage photos/fichiers : jamais prétendu complet tant que non exporté
  warnings.push(
    "Les fichiers binaires Supabase Storage (photos) ne sont pas inclus dans cet export JSON."
  );
  missingResources.push("supabase_storage_files");

  const localData = {
    localStorage: localStorageDump,
    indexedDB: indexedDbDump,
  };
  const supabaseData = {
    authenticated,
    tables: supabaseTables,
  };
  const storageData = {
    status: "not_exported" as const,
    note: "Les photographies et pièces jointes Supabase Storage ne sont pas incluses dans cet export JSON.",
  };

  const fullData = {
    local: localData,
    supabase: supabaseData,
    storage: storageData,
  };

  const [localSha256, supabaseSha256, payloadSha256] = await Promise.all([
    sha256Hex(serializeSafe(localData)),
    sha256Hex(serializeSafe(supabaseData)),
    sha256Hex(serializeSafe(fullData)),
  ]);

  const supabaseTablesOk = supabaseTables.filter((t) => t.status === "ok").length;
  const supabaseTablesFailed = supabaseTables.filter((t) => t.status === "error").length;
  const supabaseTablesSkipped = supabaseTables.filter(
    (t) => t.status === "skipped_unauthenticated"
  ).length;
  const supabaseRowCount = supabaseTables.reduce((sum, t) => sum + t.rowCount, 0);
  const indexedDbRowCount = indexedDbDump.reduce((sum, db) => sum + db.rowCount, 0);

  const completeness: ExportCompleteness =
    warnings.length === 0 && missingResources.length === 0 ? "complete" : "partial";

  return {
    format: BACKUP_EXPORT_FORMAT,
    version: BACKUP_EXPORT_VERSION,
    createdAt: now.toISOString(),
    readOnly: true,
    completeness,
    warnings,
    missingResources,
    exclusions: [
      "Clés et stores sensibles (sessions, jetons, mots de passe, clés API)",
      "Fichiers binaires Supabase Storage (photos)",
      "Données d'autres comptes ou fermes non autorisées par RLS",
    ],
    inventory: {
      localStorageKeyCount: Object.keys(localStorageDump).length,
      indexedDbCount: indexedDbDump.length,
      indexedDbRowCount,
      supabaseTablesOk,
      supabaseTablesFailed,
      supabaseTablesSkipped,
      supabaseRowCount,
      storageExported: false,
    },
    checksums: {
      localSha256,
      supabaseSha256,
      payloadSha256,
    },
    data: fullData,
  };
}

export async function downloadBackupExport(
  options: BuildBackupExportOptions = {}
): Promise<BackupExportDownloadResult> {
  const snapshot = await buildBackupExportSnapshot(options);
  const fileName = createExportFileName(options.now ?? new Date());
  const json = serializeSafe(snapshot);
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return {
    fileName,
    completeness: snapshot.completeness,
    warnings: snapshot.warnings,
    checksumSha256: snapshot.checksums.payloadSha256,
    inventory: snapshot.inventory,
  };
}
