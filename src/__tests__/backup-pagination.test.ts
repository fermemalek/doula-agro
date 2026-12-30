import { describe, it, expect, vi } from "vitest";
import { buildBackupExportSnapshot, type ReadOnlySupabaseClient } from "../lib/backup-export";

const fixture = Array.from({length:1205}, (_, i) => ({id: String(i).padStart(5,"0"), value: "fiction"}));

function mockTable(rows: typeof fixture, opts: {cap?:number; failOffset?:number; changedCountAt?: number; duplicateAt?:number; earlyEmptyAt?:number; missingCount?:boolean; missingId?:boolean} = {}) {
  const calls: {start:number; end:number}[] = [];
  const cap = opts.cap ?? 1000;
  const select = vi.fn((_cols:string, _options?:unknown) => {
    const page = async (start:number,end:number) => {
      calls.push({start,end});
      if (start === opts.failOffset) return {data:null,error:{message:"interruption fictive"},count:null};
      let data = start === opts.earlyEmptyAt ? [] : rows.slice(start,Math.min(end+1,start+cap));
      if (start === opts.duplicateAt && data.length) data = [rows[0], ...data.slice(1)];
      if (opts.missingId) data = data.map(r => ({...r,id: ""}));
      return {data,error:null,count:opts.missingCount ? null : rows.length + (start === opts.changedCountAt ? 1:0)};
    };
    return {order: (_key:string, _options:unknown) => ({range:page})};
  });
  const client = {auth: {getSession: async()=>({data:{session:{user:{id:"test"}}}})},from:()=>({select})} as unknown as ReadOnlySupabaseClient;
  return {client, calls, select};
}

async function exported(client: ReadOnlySupabaseClient) {
  return buildBackupExportSnapshot({storage:{length:0,key:()=>null,getItem:()=>null},readIndexedDB:async()=>[],supabaseClient:client,tables:["parcel_predictions"]});
}

describe("FM-EXPORT-009: pagination des tables",()=>{
  it("exporte 1 205 identifiants uniques malgré plafond 1 000", async()=>{
    const {client, calls} = mockTable(fixture);
    const result = await exported(client);
    const table = result.data.supabase.tables[0];
    expect(table.status).toBe("ok");
    expect(table.rowCount).toBe(1205);
    expect(new Set(table.rows.map((r:any)=>r.id)).size).toBe(1205);
    expect(table.rows).toEqual(fixture);
    expect(table.expectedRowCount).toBe(1205);
    expect(calls.map(c=>c.start)).toEqual([0,500,1000]);
  });
  it("avance selon la taille réelle si le plafond serveur vaut 143", async()=>{
    const {client,calls} = mockTable(fixture,{cap:143});
    const result=await exported(client);
    expect(result.data.supabase.tables[0].rows).toEqual(fixture);
    expect(calls.map(c=>c.start)).toEqual([0,143,286,429,572,715,858,1001,1144]);
  });
  it("autorise une table réellement vide", async()=>{
    const {client}=mockTable([]);
    const result=await exported(client);
    expect(result.data.supabase.tables[0]).toMatchObject({status:"ok",expectedRowCount:0,rowCount:0});
  });
  it.each([
    [{failOffset:500},"Erreur de lecture paginée"],
    [{changedCountAt:500},"modifié"],
    [{duplicateAt:500},"doublonné"],
    [{earlyEmptyAt:500},"Page vide"],
    [{missingCount:true},"indisponible"],
    [{missingId:true},"Identifiant"],
  ])("signale explicitement une table non vérifiable %j",async(options, expected)=>{
    const {client}=mockTable(fixture,options);
    const result=await exported(client);
    expect(result.data.supabase.tables[0].status).toBe("error");
    expect(result.data.supabase.tables[0].rowCount).toBe(0);
    expect(result.data.supabase.tables[0].error).toContain(expected);
    expect(result.missingResources).toContain("supabase:parcel_predictions");
    expect(result.warnings.some(w=>w.includes("parcel_predictions"))).toBe(true);
    expect(result.completeness).toBe("partial");
  });

});
