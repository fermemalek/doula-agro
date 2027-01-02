import {describe,it,expect,vi} from 'vitest';
import {createVaultReconnectGuard} from '@/lib/offline/vault-reconnect';
import {probeVaultFixtureReachability} from '@/lib/offline/vault-mode';
const setup=()=>{let record:string|null='old-ciphertext';let resolve!: (v:boolean)=>void;const lock=vi.fn(),purge=vi.fn((marker:string)=>{if(record===marker)record=null;});const probe=vi.fn((_signal:AbortSignal)=>new Promise<boolean>(r=>{resolve=r;}));return {guard:createVaultReconnectGuard({lock,purge,probe,marker:()=>record}),lock,purge,probe,resolve:(r:boolean)=>resolve(r),replace:()=>{record='new-ciphertext';}};};
describe('false online pulse and real reachability must differ',()=>{
 it('locks synchronously during a false online pulse and preserves ciphertext if no response',async()=>{const t=setup();const pending=t.guard.possibleOnline();expect(t.lock).toHaveBeenCalledOnce();t.guard.offline();expect(t.probe.mock.calls[0][0].aborted).toBe(true);t.resolve(false);await pending;expect(t.purge).not.toHaveBeenCalled();});
 it('actual response purges same old ciphertext even if network cuts again immediately',async()=>{const t=setup();const pending=t.guard.possibleOnline();t.resolve(true);t.guard.offline();await pending;expect(t.purge).toHaveBeenCalledWith('old-ciphertext');});
 it('late response cannot erase newer explicitly verified enrollment',async()=>{const t=setup();const pending=t.guard.possibleOnline();t.replace();t.resolve(true);await pending;expect(t.purge).not.toHaveBeenCalled();});
 it('times out a hung probe and never purges on a late post-timeout response',async()=>{vi.useFakeTimers();try{const t=setup();const pending=t.guard.possibleOnline();await vi.advanceTimersByTimeAsync(3001);expect(t.probe.mock.calls[0][0].aborted).toBe(true);t.resolve(true);await pending;expect(t.purge).not.toHaveBeenCalled();}finally{vi.useRealTimers();}});
 it('uses real HTTP response for reachability, even 401/403, no bearer, no redirect, no authority; network failure false',async()=>{
  vi.stubEnv('VITE_ENABLE_LOCAL_VAULT_POC','true');vi.stubEnv('VITE_SUPABASE_URL','https://ag-webfix.invalid');vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY','sb_publishable_fictitious');try{
   for(const status of [200,401,403,503]){const fetcher=vi.fn(async(req:Request)=>{expect(req.method).toBe('GET');expect(req.url).toContain('/auth/v1/user');expect(req.headers.get('authorization')).toBeNull();expect(req.cache).toBe('no-store');expect(req.redirect).toBe('error');return new Response(null,{status});});expect(await probeVaultFixtureReachability(new AbortController().signal,fetcher as typeof fetch)).toBe(true);}
   expect(await probeVaultFixtureReachability(new AbortController().signal,vi.fn(async()=>{throw new TypeError('offline');}))).toBe(false);
  }finally{vi.unstubAllEnvs();}
 });
});
