// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from 'vitest';
const mock=vi.hoisted(()=>{const chain={equals:vi.fn(),anyOf:vi.fn(),filter:vi.fn(),toArray:vi.fn(async()=>[]),sortBy:vi.fn(async()=>[]),count:vi.fn(async()=>0)};chain.equals.mockReturnValue(chain);chain.anyOf.mockReturnValue(chain);chain.filter.mockReturnValue(chain);return {chain,where:vi.fn(()=>chain),del:vi.fn(),update:vi.fn(),upload:vi.fn()};});
vi.mock('@/integrations/supabase/client',()=>({supabase:{storage:{from:()=>({upload:mock.upload})}}}));
vi.mock('@/lib/offline/db',()=>({offlineDB:{outbox:{where:mock.where,delete:mock.del,update:mock.update},photos_outbox:{where:mock.where,delete:mock.del,update:mock.update}},nextRetryAt:()=>0,MAX_PENDING_AGE_MS:100000}));
import {runSync,scheduleSync,startSyncEngine} from '@/lib/offline/sync-engine';
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.clearAllMocks();});
describe('separate vault TEST replay gate',()=>{
 it('blocks direct, scheduled, boot, online and periodic replay before touching DB',async()=>{
  vi.stubEnv('VITE_ENABLE_LOCAL_VAULT_POC','true');vi.useFakeTimers();Object.defineProperty(navigator,'onLine',{configurable:true,value:true});startSyncEngine();scheduleSync();window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));await vi.advanceTimersByTimeAsync(65000);await runSync();expect(mock.where).not.toHaveBeenCalled();expect(mock.del).not.toHaveBeenCalled();expect(mock.update).not.toHaveBeenCalled();expect(mock.upload).not.toHaveBeenCalled();
 });
 it('ordinary mode retains existing explicit replay path (empty synthetic journal)',async()=>{
  vi.stubEnv('VITE_ENABLE_LOCAL_VAULT_POC','false');Object.defineProperty(navigator,'onLine',{configurable:true,value:true});await runSync();expect(mock.where).toHaveBeenCalled();expect(mock.del).not.toHaveBeenCalled();expect(mock.update).not.toHaveBeenCalled();expect(mock.upload).not.toHaveBeenCalled();
 });
});
