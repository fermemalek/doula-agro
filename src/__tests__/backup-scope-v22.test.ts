import { describe, expect, it, vi } from "vitest";
import { buildBackupExportSnapshot, sha256Hex, SUPABASE_EXPORT_TABLES, type ReadOnlySupabaseClient, type IndexedDbExportEntry } from "../lib/backup-export";

import { IS_ISOLATED_TEST_MODE } from "../integrations/supabase/client";
const id="test-account";
const env=IS_ISOLATED_TEST_MODE ? "isolated" : "prod";
const otherEnv=IS_ISOLATED_TEST_MODE ? "prod" : "isolated";
const currentDraftKey=`doula_reco_draft_v2_${env}_${id}`;
const wrongEnvDraftKey=`doula_reco_draft_v2_${otherEnv}_${id}`;
const wrongAccountDraftKey=`doula_reco_draft_v2_${env}_other-account`;
const fixture = (table: string, rows: unknown[] = [{id:"fixture"}]) => ({
  select: vi.fn((_fields:string, _options:unknown) => ({
    order: vi.fn((_column:string,_direction:unknown) => ({
      range: vi.fn(async (from:number,to:number) => ({
        data: rows.slice(from,to+1), count: rows.length, error: null,
      })),
    })),
  })),
});
function fakeStorage(entries: Record<string,string>) {
  const keys=Object.keys(entries);
  return {length:keys.length,key:vi.fn((i:number)=>keys[i]??null),
    getItem:vi.fn((k:string)=>entries[k]??null),setItem:vi.fn(()=>{throw Error("unexpected write")}),
    removeItem:vi.fn(()=>{throw Error("unexpected write")})};
}
const cleanDB=()=>({name:"ff_offline_v1",stores:{outbox:[],photos_outbox:[],conflict_log:[]},rowCount:0});
const auth = {getSession: vi.fn(async()=>({data:{session:{user:{id},access_token:"CANARY_SESSION_VALUE"}}})), getUser: vi.fn(async()=>({data:{user:{id}},error:null}))};
const noData = {auth,from:vi.fn((t:string)=>fixture(t,[]))} as ReadOnlySupabaseClient;

describe("FM-EXPORT-009 V2.2 — périmètre AG et confidentialité", ()=>{
  it("n'interroge que les 14 tables justifiées et distingue le schéma non confirmé",async()=>{
    const absent=new Set(["parcel_predictions","parcel_sections_config"]);
    const from=vi.fn((table:string)=>{
      if(absent.has(table)) return {select:()=>({order:()=>({range:async()=>({
        data:null,count:null,error:{code:"PGRST205",message:"CANARY_RAW_ERROR"}})})})};
      return fixture(table,[{id:"p1",table}]);
    });
    const result=await buildBackupExportSnapshot({
      storage:fakeStorage({}),readIndexedDB:async()=>[cleanDB()],supabaseClient:{auth,from}
    });
    expect(from.mock.calls.map(([t])=>t)).toEqual(SUPABASE_EXPORT_TABLES);
    expect(from.mock.calls.flat()).not.toContain("farms");
    expect(from.mock.calls.flat()).not.toContain("farm_members");
    expect(from.mock.calls.flat()).not.toContain("programs");
    expect(from.mock.calls.flat()).not.toContain("device_push_tokens");
    expect(result.data.supabase.tables).toHaveLength(14);
    expect(result.data.supabase.tables.find(r=>r.table==="profiles")).toMatchObject({
      schema:"migration_unverified",status:"ok",rowCount:1,expectedRowCount:1,countScope:"visible_to_session_not_atomic"});
    expect(result.data.supabase.tables.find(r=>r.table==="parcel_predictions")).toMatchObject({
      schema:"optional_not_exposed",status:"error",rowCount:0,rows:[]});
    expect(JSON.stringify(result)).not.toContain("CANARY_RAW_ERROR");
    expect(JSON.stringify(result)).not.toContain("CANARY_SESSION_VALUE");
    expect(result.completeness).toBe("partial");
    expect(result.scope).toMatchObject({rlsLimited:true,atomicSnapshot:false,restorationValidated:false,schemaValidated:false});
    expect(result.missingResources).toContain("supabase_storage_files");
    expect(result.missingResources).toContain("supabase_rls_scope_not_verified");
  });

  it("refuse les noms de tables injectés, y compris les jetons, et ne lit chacune qu'une fois",async()=>{
    const from=vi.fn(t=>fixture(t,[]));
    const result=await buildBackupExportSnapshot({storage:fakeStorage({}),readIndexedDB:async()=>[cleanDB()],
      supabaseClient:{auth,from},tables:["parcels","device_push_tokens","farms","parcels","supabase_auth","programs"]});
    expect(from.mock.calls).toEqual([["parcels"]]);
    expect(result.missingResources).toContain("table_scope_rejected");
    expect(result.missingResources).toContain("table_scope_subset");
  });

  it("préserve les clés AG exactes, les brouillons métier et uniquement le compte courant",async()=>{
    const allowed = [
      "doula-config","doula_seed_bordereau_36387","doula-agrimax-seeded-v1","doula-suppliers",
      "doula-last-sync-at","doula_harvest_dates","doula-sequential-schedules","doula-reminders",
      "doula_frigo_negoce_state_v1","doula-products","doula-weather-cooldown-frost","doula-modules","doula-parcels",
      "doula_seed_bordereau_001_2026","doula_seed_frigo_achats_2026","doula-weather-alert-settings-v2",
      "doula_seed_bordereau_002_2026","doula-meteo-max-temp","doula_team_members_migrated_real_7_v1",
      "doula_seed_bordereau_2026_03","doula_team_members_v1",
      "doula-needs-draft-v1:p3:2027","doula-needs-draft-v1:p3:Secteur Nord:2027",
      "doula_observed_stage_v1_olivier","prevision-unit-p3",currentDraftKey
    ];
    const denied=[
      "doula-ovin-stock","doula-ovin-animals","assistant-memoire-recovery-key","assistant-memoire",
      "firebaseLocalStorage","doula-role:test-account","doula-last-uid","doula-device-id","doula-active-role",
      "doula-users-cache","sb-test-auth-token","arbitrary-recovery-key","doula-recovery-key",
      wrongEnvDraftKey,wrongAccountDraftKey,"doula-needs-draft-v1:evil:session-token"
    ];
    const data=Object.fromEntries([...allowed.map(k=>[k,'{"business":"fic"}']),...denied.map(k=>[k,"CANARY_OTHER_APP"])]);
    const storage=fakeStorage(data);
    const result=await buildBackupExportSnapshot({storage,readIndexedDB:async()=>[cleanDB()],supabaseClient:noData,tables:[]});
    expect(Object.keys(result.data.local.localStorage).sort()).toEqual([...allowed].sort());
    expect(storage.getItem.mock.calls.map(([k])=>k).sort()).toEqual([...allowed].sort());
    expect(JSON.stringify(result)).not.toContain("CANARY_OTHER_APP");
    expect(storage.setItem).not.toHaveBeenCalled();expect(storage.removeItem).not.toHaveBeenCalled();
    expect(result.missingResources).toContain("account_scoped_drafts_not_verified");
  });

  it("décontamine les secrets imbriqués dans le JSON local, les stores injectés et les tables",async()=>{
    const storage=fakeStorage({
      "doula-suppliers":JSON.stringify([{id:"s1", name:"Genuine", nested:{recovery_key:"CANARY_RECOVERY",apiKey:"CANARY_API"},
        nestedString:JSON.stringify({quantity:12,encryptionKey:"CANARY_ENCRYPT",access_token:"CANARY_TOKEN"}),
        array:[{credential:"CANARY_CREDENTIAL",value:4}],url:"https://example.invalid/file?token=CANARY_SIGNED"}]),
    });
    const rows=[{client_id:"op1",payload:{quantity:3,recoveryKey:"CANARY_IDB",embedded:JSON.stringify({session:"CANARY_EMBEDDED",field:"business"})}}];
    const injected: IndexedDbExportEntry[]=[
      {name:"assistant-memoire",stores:{outbox:[{value:"CANARY_WRONG_DB"}]},rowCount:1},
      {name:"doula-ovin",stores:{animals:[{value:"CANARY_OVIN"}]},rowCount:1},
      {name:"firebaseLocalStorageDb",stores:{firebase:[{value:"CANARY_FIREBASE"}]},rowCount:1},
      {name:"ff_offline_v1",stores:{outbox:rows,photos_outbox:[{id:"p1",blob:new Blob(["CANARY_BINARY"])}],conflict_log:[],
        credentials:[{value:"CANARY_WRONG_STORE"}]},rowCount:99}
    ];
    const from=vi.fn(t=>fixture(t,[{id:"one",payload:{business:"record",refresh_token:"CANARY_REMOTE_TOKEN",
      json:JSON.stringify({private_key:"CANARY_REMOTE_PRIVATE",count:19})}}]));
    const result=await buildBackupExportSnapshot({storage,readIndexedDB:async()=>injected,
      supabaseClient:{auth,from},tables:["module_records"]});
    expect(result.data.local.indexedDB).toHaveLength(1);
    expect(Object.keys(result.data.local.indexedDB[0].stores).sort()).toEqual(["conflict_log","outbox","photos_outbox"]);
    expect(result.data.local.indexedDB[0].rowCount).toBe(2);
    expect(result.inventory.indexedDbRowCount).toBe(2);
    expect(result.inventory.binaryValuesExcluded).toBe(1);
    expect(result.inventory.sensitiveFieldsExcluded).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(result)).not.toContain("CANARY_");
    expect(JSON.stringify(result)).toContain("Genuine");
    expect(JSON.stringify(result)).toContain("business");
    expect(JSON.stringify(result)).toContain("quantity");
    expect(result.missingResources).toContain("sensitive_fields_excluded");
    expect(result.missingResources).toContain("local_or_remote_binary_or_unsupported_values");
    const local=JSON.parse(result.data.local.localStorage["doula-suppliers"]);
    expect(local[0].name).toBe("Genuine");
    expect(JSON.parse(local[0].nestedString)).toEqual({quantity:12});
    expect(await sha256Hex(JSON.stringify(result.data,null,2))).toBe(result.checksums.payloadSha256);
    // Source not mutated.
    expect(rows[0].payload.recoveryKey).toBe("CANARY_IDB");
  });

  it("ne lit aucune table sans session et exclut les brouillons compte non vérifié",async()=>{
    const from=vi.fn(t=>fixture(t,[]));
    const storage=fakeStorage({"doula-reminders":"[]",[currentDraftKey]:"CANARY_OTHER_ACCOUNT"});
    const result=await buildBackupExportSnapshot({storage,readIndexedDB:async()=>[cleanDB()],
      supabaseClient:{auth:{getSession:async()=>({data:{session:null}})},from}});
    expect(from).not.toHaveBeenCalled();
    expect(result.inventory.supabaseTablesSkipped).toBe(14);
    expect(JSON.stringify(result)).not.toContain("CANARY_OTHER_ACCOUNT");
    expect(result.data.local.localStorage["doula-reminders"]).toBe("[]");
  });

  it("désavoue un compte de session différent du compte vérifié et un JSON malformé contenant un secret",async()=>{
    const storage=fakeStorage({
      [currentDraftKey]:"CANARY_WRONG_SESSION",
      "doula-suppliers":'{"recovery-key":"CANARY_MALFORMED"',
    });
    const result=await buildBackupExportSnapshot({storage,readIndexedDB:async()=>[cleanDB()],
      supabaseClient:{auth:{...auth,getUser:async()=>({data:{user:{id:"other-account"}}})},from:vi.fn(t=>fixture(t,[]))},tables:[]});
    expect(result.scope.draftAccountVerified).toBe(false);
    expect(JSON.stringify(result)).not.toContain("CANARY_");
    expect(result.data.local.localStorage["doula-suppliers"]).toBe("[EXCLU_DE_L_EXPORT]");
    expect(storage.getItem).not.toHaveBeenCalledWith(currentDraftKey);
  });

  it("ne prétend pas qu'une base AG absente ou un store manquant soit prouvé vide",async()=>{
    const absent=await buildBackupExportSnapshot({storage:fakeStorage({}),readIndexedDB:async()=>[],supabaseClient:noData,tables:[]});
    expect(absent.missingResources).toContain("indexedDB_ag_not_verified");
    const partial=await buildBackupExportSnapshot({storage:fakeStorage({}),readIndexedDB:async()=>[{name:"ff_offline_v1",
      stores:{outbox:[{client_id:"op"}]},rowCount:1}],supabaseClient:noData,tables:[]});
    expect(partial.data.local.indexedDB[0].rowCount).toBe(1);
    expect(partial.missingResources).toContain("local_or_remote_binary_or_unsupported_values");
  });

  it("rejette les objets DB dupliqués au lieu de compter des doublons",async()=>{
    const result=await buildBackupExportSnapshot({storage:fakeStorage({}),readIndexedDB:async()=>[cleanDB(),cleanDB()],
      supabaseClient:noData,tables:[]});
    expect(result.data.local.indexedDB).toEqual([]);
    expect(result.missingResources).toContain("indexedDB");
  });
});
