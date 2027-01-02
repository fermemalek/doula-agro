import { describe,it,expect,vi } from 'vitest';
import { requireVaultFixture,vaultReadOnlyFetch,isVaultTestEnabled } from '@/lib/offline/vault-mode';
const fixture='https://ag-webfix.invalid',key='sb_publishable_fictitious';
describe('explicit fixture-only gate',()=>{
 it('fails closed absent or wrong backend/key, no implicit test mode',()=>{vi.stubEnv('VITE_ENABLE_LOCAL_VAULT_POC','false');expect(isVaultTestEnabled()).toBe(false);vi.stubEnv('VITE_ENABLE_LOCAL_VAULT_POC','true');expect(isVaultTestEnabled()).toBe(true);vi.unstubAllEnvs();expect(()=>requireVaultFixture('',key)).toThrow();expect(()=>requireVaultFixture('https://example.com',key)).toThrow();expect(()=>requireVaultFixture(fixture,'other')).toThrow();});
 it('allows only three exact GET projections, forbids DML, RPC, storage, unknown origins and redirects',async()=>{
  const underlying=vi.fn(async(req:Request)=>{expect(req.redirect).toBe('error');expect(req.credentials).toBe('omit');return new Response('{}');});const guard=vaultReadOnlyFetch(fixture,key,underlying as typeof fetch);
  const good=['/auth/v1/user','/rest/v1/user_roles?select=role&user_id=eq.fixture','/rest/v1/parcels?select=id,farm_id,name,type,status,rows_count,trees_per_row&farm_id=eq.00000000-0000-0000-0000-000000000001&order=position.asc'];for(const p of good)expect((await guard(fixture+p)).status).toBe(200);
  for(const p of ['/rest/v1/parcels?select=*',good[2]+'&farm_id=eq.other',good[1]+'&select=*',good[2].replace('position.asc','name.desc'),'/rest/v1/user_roles?select=*','/rest/v1/rpc/x','/storage/v1/object/x','/auth/v1/token','/rest/v1/inventory'])expect((await guard(fixture+p)).status).toBe(403);
  for(const method of ['POST','PATCH','DELETE','PUT'])expect((await guard(fixture+good[2],{method})).status).toBe(403);
  expect((await guard('https://example.com/auth/v1/user')).status).toBe(403);expect(underlying).toHaveBeenCalledTimes(3);
 });
});
