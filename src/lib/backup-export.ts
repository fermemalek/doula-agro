import { supabase, IS_ISOLATED_TEST_MODE } from "@/integrations/supabase/client";

/**
 * FM-EXPORT-009 — Export seul, strictement en lecture seule et non destructif.
 * Aucune écriture, aucune suppression, aucune restauration, aucune migration,
 * aucune synchronisation automatique déclenchée.
 */

export const BACKUP_EXPORT_FORMAT = "doula-agro-backup-export-v2";
export const BACKUP_EXPORT_VERSION = "2.2.0";

// Source: code AG, migrations public.* et diagnostic du 30/12/2026.
// « observed » signifie table exposée lors du diagnostic, pas exhaustivité RLS.
// Les programmes sont des module_records ; farms/farm_members/programs ne
// sont pas des tables de cette application. Les jetons push sont exclus.
export const TABLE_SCHEMA = {
  parcels: "observed",
  trees: "observed",
  module_records: "observed",
  recommendations: "observed",
  tasks: "observed",
  task_executions: "observed",
  alerts: "observed",
  supplier_purchases: "observed",
  profiles: "migration_unverified",
  user_roles: "migration_unverified",
  conflict_log: "migration_unverified",
  weather_alert_settings: "migration_unverified",
  parcel_predictions: "optional_not_exposed",
  parcel_sections_config: "optional_not_exposed",
} as const;
type ExportTable = keyof typeof TABLE_SCHEMA;
export const SUPABASE_EXPORT_TABLES = Object.keys(TABLE_SCHEMA) as ExportTable[];
const TABLE_SET = new Set<string>(SUPABASE_EXPORT_TABLES);

// Clés réellement utilisées par AG, pas de préfixe "doula" générique.
// Les caches d'identité/rôles de session, alarmes natives et jetons sont exclus.
const AG_LOCAL_KEYS = new Set([
  "doula-config", "doula_seed_bordereau_36387", "doula-agrimax-seeded-v1",
  "doula-suppliers", "doula-last-sync-at", "doula_harvest_dates",
  "doula-sequential-schedules", "doula-reminders", "doula_frigo_negoce_state_v1",
  "doula-products", "doula-weather-cooldown-frost", "doula-weather-cooldown-heat",
  "doula-modules", "doula-parcels", "doula_seed_bordereau_001_2026",
  "doula_seed_frigo_achats_2026", "doula-weather-alert-settings-v2",
  "doula_seed_bordereau_002_2026", "doula-meteo-max-temp",
  "doula_team_members_migrated_real_7_v1", "doula_seed_bordereau_2026_03",
  "doula_team_members_v1", "doula-alerts", "doula-anomalies", "doula-ops",
  "doula-trees", "doula-sections-config", "doula-predictions",
  "doula_deleted_recos", "doula_recos_status_overrides",
  "doula_dismissed_phyto_history", "doula-external-workers", "doula-engineer-phone",
  "doula_chill_hours_settings", "doula_custom_avatars_v1", "doula_varieties_catalog",
  "doula_olive_campaign_charges_v1", "doula_olive_campaign_charges_by_year_v2",
  "doula_olive_engineer_fees_v1", "doula_rendement_autres_frais_v1",
  "doula_negoce_lots_v1",
]);
const AG_DB = "ff_offline_v1";
const AG_STORES = new Set(["outbox", "photos_outbox", "conflict_log"]);

function isSensitiveKey(key: string) {
  const k = key.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g, "");
  return /token|secret|password|passwd|credential|jwt|apikey|privatekey|recoverykey|encryptionkey|cryptokey|keymaterial|bearer|authorization|seedphrase|mnemonic|session|authenticator|recoverycode|recoveryphrase|signingkey|masterkey|accesskey|refreshkey|securitykey|servicekey/.test(k)
    || /^(auth|authentication|oauth|pin|passphrase|recovery|encryption|decryption)$/.test(k);
}
function allowLocalKey(key: string, userId?: string) {
  if (isSensitiveKey(key)) return false;
  if (AG_LOCAL_KEYS.has(key)) return true;
  if (/^doula-needs-draft-v1:[a-zA-Z0-9_-]+:(?:[^:\x00-\x1f]{1,100}:)?[0-9]{4}$/.test(key)) return true;
  if (/^doula_observed_stage_v1_[a-z0-9_-]+$/.test(key)) return true;
  if (/^prevision-unit-[a-zA-Z0-9_-]+$/.test(key)) return true;
  // Les brouillons de recommandations sont propres à un compte, et ne
  // doivent pas être confondus avec le cache partagé de ce navigateur.
  if (userId) {
    const safe = userId.trim().toLowerCase().replace(/[^a-z0-9@._-]/g, "_");
    const env = IS_ISOLATED_TEST_MODE ? "isolated" : "prod";
    return key === `doula_reco_draft_v2_${env}_${safe}`;
  }
  return false;
}

type ScrubStats = { redactions: number; binaries: number; unsupported: number };
const REDACTED = "[EXCLU_DE_L_EXPORT]";
function looksLikeCredential(value: string) {
  return /(?:^|\s)Bearer\s+[^\s]+/i.test(value) ||
    /(?:^|[^a-z0-9_-])eyJ[a-z0-9_-]{5,}\.[a-z0-9_-]+\.[a-z0-9_-]+/i.test(value) ||
    /(?:^|[^a-z0-9_])sb_(?:secret|publishable)_[a-z0-9_-]+/i.test(value) ||
    /(?:recovery[_. -]?key|encryption[_. -]?key|private[_. -]?key|api[_. -]?key|access[_. -]?token|refresh[_. -]?token|password|secret|credential|passphrase)["']?\s*[:=]/i.test(value) ||
    /[?&](?:access[_-]?token|refresh[_-]?token|token|apikey|api[_-]?key|key|signature|sig|x-amz-signature|x-goog-signature)=/i.test(value);
}

/** Purge à toutes les frontières : localStorage, objets DB injectés/réels et tables.
 * Ne conserve ni clé secrète ni contenu binaire ; signale toute omission.
 * Préserve les chaînes métier intactes, sauf JSON incorporé contenant un secret.
 */
function scrub(value: unknown, stats: ScrubStats, depth = 0, active = new WeakSet<object>()): unknown {
  if (depth > 64) { stats.unsupported++; return REDACTED; }
  if (value === undefined || typeof value === "number" && !Number.isFinite(value)) {
    stats.unsupported++; return null;
  }
  if (value === null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") {
    // Les JSON imbriqués peuvent être eux-mêmes encodés en chaîne.
    const trimmed = value.trim();
    if (/^[{["]/.test(trimmed)) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        const before = stats.redactions + stats.binaries + stats.unsupported;
        const clean = scrub(parsed, stats, depth + 1, active);
        if (stats.redactions + stats.binaries + stats.unsupported !== before)
          return JSON.stringify(clean);
      } catch { /* texte ordinaire, ou JSON non valide */ }
    }
    if (looksLikeCredential(value)) { stats.redactions++; return REDACTED; }
    return value;
  }
  if (typeof value !== "object") { stats.unsupported++; return REDACTED; }
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    stats.binaries++;
    return { __type: "Blob", size: value.size, mime: value.type, note: "Contenu binaire non inclus" };
  }
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    stats.binaries++;
    return { __type: "Binary", note: "Contenu binaire non inclus" };
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (active.has(value)) { stats.unsupported++; return REDACTED; }
  const proto = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) {
    stats.unsupported++;
    return REDACTED;
  }
  active.add(value);
  try {
    if (Array.isArray(value)) return value.map(v => scrub(v, stats, depth + 1, active));
    const cleaned = Object.create(null) as Record<string, unknown>;
    for (const [k, v] of Object.entries(value)) {
      if (isSensitiveKey(k) || /^(?:__proto__|constructor|prototype)$/.test(k)) {
        stats.redactions++;
        continue;
      }
      cleaned[k] = scrub(v, stats, depth + 1, active);
    }
    return cleaned;
  } finally { active.delete(value); }
}

export type ExportCompleteness = "complete" | "partial";

export type TableExportEntry = {
  table: string;
  status: "ok" | "error" | "skipped_unauthenticated";
  rowCount: number;
  expectedRowCount?: number;
  schema: (typeof TABLE_SCHEMA)[ExportTable];
  countScope: "visible_to_session_not_atomic";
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
  sensitiveFieldsExcluded: number;
  binaryValuesExcluded: number;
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
  scope: { application: "Doula Agro"; rlsLimited: true; atomicSnapshot: false; restorationValidated: false; schemaValidated: false; draftAccountVerified: boolean };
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
    getUser?: () => Promise<{ data: { user: { id?: unknown } | null }; error?: unknown }>;
  };
  from: (table: string) => {
    select: (columns: string, options: { count: "exact" }) => {
      order: (column: string, options: { ascending: boolean }) => {
        range: (from: number, to: number) => PromiseLike<{
          data: unknown[] | null;
          error: { message?: string; code?: string } | null;
          count: number | null;
        }>;
      };
    };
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

async function exportSingleIndexedDb(): Promise<IndexedDbExportEntry> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(AG_DB);
    // A listing/open race must never create an empty DB (write).
    request.onupgradeneeded = () => {
      request.transaction?.abort();
      reject(new Error("Base AG absente à l’ouverture ; aucune création."));
    };
    request.onerror = () => reject(new Error("Base AG non accessible"));
    request.onblocked = () => reject(new Error("Base AG bloquée"));
    request.onsuccess = () => {
      const db = request.result;
      const stores: Record<string, unknown[]> = Object.create(null);
      const storeNames = Array.from(db.objectStoreNames).filter(name => AG_STORES.has(name));
      if (!storeNames.length) {
        db.close(); resolve({ name: AG_DB, stores, rowCount: 0 }); return;
      }
      const tx = db.transaction(storeNames, "readonly");
      const fail = () => { db.close(); reject(new Error("Lecture IndexedDB interrompue.")); };
      tx.onerror = fail;
      tx.onabort = fail;
      tx.oncomplete = () => {
        db.close();
        resolve({ name: AG_DB, stores, rowCount: Object.values(stores).reduce((sum, rows) => sum + rows.length, 0) });
      };
      for (const name of storeNames) {
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => { stores[name] = Array.isArray(req.result) ? req.result : []; };
        req.onerror = () => fail();
      }
    };
  });
}

async function readBrowserIndexedDb(): Promise<IndexedDbExportEntry[]> {
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function")
    throw new Error("Inventaire IndexedDB indisponible ; aucune ouverture à l’aveugle.");
  const infos = await indexedDB.databases();
  if (!infos.some(info => info.name === AG_DB)) return [];
  return [await exportSingleIndexedDb()];
}

/** Même allowlist au retour d'une dépendance injectée, pas seulement au niveau DB. */
function scopeIndexedDb(entries: IndexedDbExportEntry[], stats: ScrubStats): IndexedDbExportEntry[] {
  if (!Array.isArray(entries)) throw new Error("Inventaire IndexedDB invalide");
  const allowed = entries.filter(db => db && db.name === AG_DB);
  if (allowed.length > 1) throw new Error("Base AG doublonnée dans l’inventaire");
  if (!allowed.length) return [];
  const db = allowed[0];
  const stores: Record<string, unknown[]> = Object.create(null);
  for (const [name, rows] of Object.entries(db.stores ?? {})) {
    if (!AG_STORES.has(name)) { stats.unsupported++; continue; }
    if (!Array.isArray(rows)) throw new Error("Store AG illisible");
    stores[name] = rows.map(row => scrub(row, stats));
  }
  if ([...AG_STORES].some(store => !Object.prototype.hasOwnProperty.call(stores, store)))
    stats.unsupported++;
  return [{ name: AG_DB, stores, rowCount: Object.values(stores).reduce((sum, rows) => sum + rows.length, 0) }];
}

/**
 * Read table by stable unique id. Never mark a table verified if exact count
 * is unavailable, changes between pages, or returned identifiers are invalid.
 * Advance by actual page length (server cap may be lower than requested).
 * This verifies counts/IDs, not an atomic transaction across pages/tables.
 * Unknown or inaccessible id columns fail closed in the table-level warning.
 */
async function readCountedTable(client: ReadOnlySupabaseClient, table: string) {
  const pageSize = 500;
  const rows: unknown[] = [];
  const ids = new Set<string>();
  let expected: number | undefined;
  while (true) {
    const { data, error, count } = await client.from(table)
      .select("*", { count: "exact" })
      .order("id", { ascending: true })
      .range(rows.length, rows.length + pageSize - 1);
    if (error) {
      if (["PGRST205", "42P01", "PGRST204"].includes(error.code ?? ""))
        throw new Error("Table/colonne non exposée dans le schéma courant (à vérifier).");
      if (error.code === "42501") throw new Error("Lecture refusée : autorisations/RLS à vérifier.");
      throw new Error("Erreur de lecture paginée ; aucun résultat partiel de cette table conservé.");
    }
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
      throw new Error("Nombre exact de lignes autorisées indisponible.");
    if (count > 250_000) throw new Error("Table trop volumineuse pour cet export JSON navigateur.");
    if (expected === undefined) expected = count;
    if (count !== expected) throw new Error("Nombre de lignes modifié pendant l’export.");
    if (!Array.isArray(data)) throw new Error("Réponse de page invalide.");
    if (data.length > pageSize || rows.length + data.length > expected)
      throw new Error("Nombre de lignes exportées incohérent.");
    if (data.length === 0 && rows.length < expected)
      throw new Error("Page vide avant la fin attendue.");
    for (const row of data) {
      const id = row && typeof row === "object" ? (row as Record<string, unknown>).id : undefined;
      if (!(typeof id === "string" && id.length > 0) && !(typeof id === "number" && Number.isSafeInteger(id)))
        throw new Error("Identifiant de ligne absent ou invalide.");
      const key = JSON.stringify([typeof id, id]);
      if (ids.has(key)) throw new Error("Identifiant doublonné : pagination non vérifiable.");
      ids.add(key);
      rows.push(row);
    }
    if (rows.length === expected) return { rows, expectedRowCount: expected };
  }
}

export async function buildBackupExportSnapshot(
  options: BuildBackupExportOptions = {}
): Promise<BackupExportSnapshot> {
  const now = options.now ?? new Date();
  const warnings: string[] = [];
  const missingResources: string[] = [];
  const stats: ScrubStats = { redactions: 0, binaries: 0, unsupported: 0 };

  // Déterminer la portée de session avant les brouillons liés à un compte.
  // Aucun jeton ou objet session ne sera copié dans le snapshot.
  const client = options.supabaseClient ?? (supabase as unknown as ReadOnlySupabaseClient);
  let authenticated = false;
  let userId: string | undefined;
  try {
    const { data: sessionData } = await client.auth.getSession();
    authenticated = Boolean(sessionData?.session);
    const session = sessionData?.session as { user?: { id?: unknown } } | null;
    // Une session locale seule ne suffit pas à autoriser un brouillon
    // par compte : comparer son identité à la lecture serveur getUser.
    if (typeof session?.user?.id === "string" && client.auth.getUser) {
      const verified = await client.auth.getUser();
      if (!verified.error && verified.data?.user?.id === session.user.id)
        userId = session.user.id;
    }
  } catch {
    warnings.push("Impossible de vérifier la session Supabase.");
  }

  const localStorageDump: Record<string, string> = Object.create(null);
  const storageRef = options.storage !== undefined ? options.storage :
    typeof localStorage !== "undefined" ? localStorage : null;

  if (storageRef) {
    try {
      const keys = Array.from({ length: storageRef.length }, (_, i) => storageRef.key(i));
      let otherDraft = false;
      for (const key of keys) {
        if (!key) continue;
        if (!allowLocalKey(key, userId)) {
          if (key.startsWith("doula_reco_draft_v2_")) otherDraft = true;
          continue; // ne lit jamais la valeur d’une autre application/session
        }
        const raw = storageRef.getItem(key);
        if (raw === null) throw new Error("Clé retirée pendant la lecture");
        localStorageDump[key] = scrub(raw, stats) as string;
      }
      if (otherDraft) {
        warnings.push("Brouillons d’autres comptes ou compte non vérifié : exclus.");
        missingResources.push("account_scoped_drafts_not_verified");
      }
    } catch {
      warnings.push("localStorage partiellement ou non accessible.");
      missingResources.push("localStorage");
    }
  } else {
    warnings.push("localStorage indisponible dans cet environnement.");
    missingResources.push("localStorage");
  }

  // Une seule base AG, seules ses trois structures métier connues.
  let indexedDbDump: IndexedDbExportEntry[] = [];
  try {
    const read = options.readIndexedDB ?? readBrowserIndexedDb;
    indexedDbDump = scopeIndexedDb(await read(), stats);
    if (!indexedDbDump.length) {
      warnings.push("Base IndexedDB AG absente ou non initialisée ; contenu hors ligne non confirmé.");
      missingResources.push("indexedDB_ag_not_verified");
    }
  } catch {
    warnings.push("Base IndexedDB AG incomplète ou inaccessible ; aucun contenu incertain conservé.");
    missingResources.push("indexedDB");
  }

  const requested = options.tables ?? SUPABASE_EXPORT_TABLES;
  const tablesToRead = [...new Set(requested)].filter((t): t is ExportTable => TABLE_SET.has(t));
  if (tablesToRead.length !== requested.length) {
    warnings.push("Une table hors périmètre AG ou doublonnée a été exclue.");
    missingResources.push("table_scope_rejected");
  }
  if (tablesToRead.length !== SUPABASE_EXPORT_TABLES.length) {
    warnings.push("Inventaire de tables limité à un sous-ensemble.");
    missingResources.push("table_scope_subset");
  }
  const supabaseTables: TableExportEntry[] = [];
  const descriptor = (table: ExportTable) => ({
    table, schema: TABLE_SCHEMA[table], countScope: "visible_to_session_not_atomic" as const,
  });
  if (!authenticated) {
    warnings.push("Session Supabase absente ou hors ligne : les tables distantes n’ont pas été exportées.");
    missingResources.push("supabase_tables");
    for (const table of tablesToRead)
      supabaseTables.push({ ...descriptor(table), status: "skipped_unauthenticated", rowCount: 0, rows: [] });
  } else {
    for (const table of tablesToRead) {
      try {
        const { rows, expectedRowCount } = await readCountedTable(client, table);
        supabaseTables.push({
          ...descriptor(table), status: "ok", rowCount: rows.length, expectedRowCount,
          rows: rows.map(row => scrub(row, stats)),
        });
      } catch (err) {
        // Ne recopier ni erreurs HTTP brutes, ni URL/jeton/message non maîtrisé.
        const safe = err instanceof Error && [
          "Table/colonne non exposée dans le schéma courant (à vérifier).",
          "Lecture refusée : autorisations/RLS à vérifier.",
          "Erreur de lecture paginée ; aucun résultat partiel de cette table conservé.",
          "Nombre exact de lignes autorisées indisponible.",
          "Table trop volumineuse pour cet export JSON navigateur.",
          "Nombre de lignes modifié pendant l’export.",
          "Réponse de page invalide.",
          "Nombre de lignes exportées incohérent.",
          "Page vide avant la fin attendue.",
          "Identifiant de ligne absent ou invalide.",
          "Identifiant doublonné : pagination non vérifiable.",
        ].includes(err.message) ? err.message : "Lecture interrompue ou inaccessible.";
        supabaseTables.push({ ...descriptor(table), status: "error", rowCount: 0, rows: [], error: safe });
        warnings.push(`Table AG '${table}' (${TABLE_SCHEMA[table]}) non exportée : ${safe}`);
        missingResources.push(`supabase:${table}`);
      }
    }
  }

  // Même si le nombre visible de lignes est exact, cela n’établit ni
  // exhaustivité du compte/RLS, ni cohérence transactionnelle, ni restauration.
  warnings.push("Les nombres attestent seulement les lignes visibles par la session ; droits/RLS, schéma réel et cohérence transactionnelle restent à vérifier.");
  missingResources.push("supabase_rls_scope_not_verified", "supabase_atomic_snapshot_not_verified", "supabase_schema_not_verified");
  warnings.push("Les photos, pièces jointes et fichiers Supabase Storage ne sont pas inclus ni vérifiés.");
  missingResources.push("supabase_storage_files", "restoration_not_validated");
  if (stats.redactions) {
    warnings.push("Des champs ou valeurs sensibles ont été exclus, y compris dans des JSON imbriqués.");
    missingResources.push("sensitive_fields_excluded");
  }
  if (stats.binaries || stats.unsupported) {
    warnings.push("Des contenus binaires, stores manquants ou types non pris en charge ont été détectés/exclus.");
    missingResources.push("local_or_remote_binary_or_unsupported_values");
  }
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
    scope: { application: "Doula Agro", rlsLimited: true, atomicSnapshot: false, restorationValidated: false, schemaValidated: false, draftAccountVerified: Boolean(userId) },
    exclusions: [
      "Autres applications, comptes non vérifiés, clés de session et bases/stores hors liste AG",
      "Clés et champs sensibles (sessions, jetons, mots de passe, clés API, récupération/chiffrement)",
      "device_push_tokens, secrets et objets d’authentification",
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
      sensitiveFieldsExcluded: stats.redactions,
      binaryValuesExcluded: stats.binaries,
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
