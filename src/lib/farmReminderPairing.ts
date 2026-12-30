import { supabase } from '@/integrations/supabase/client';
import { publishFarmReminder } from './farmReminderOutbox';
import { FarmRevisionQueue } from './farmRevisionQueue';
import { FarmReminderQueue } from './farmReminderQueue';
export const FARM_LINK_ENABLED = import.meta.env.VITE_FARM_LINK_CANDIDATE === 'true' && import.meta.env.VITE_ISOLATED_TEST_MODE === 'true';
const client=()=>supabase as any;
export async function farmQueueForSession(expectedUid:string|null) {
  if(!FARM_LINK_ENABLED) return null;
  // Offline session only identifies local queue; server rechecks admin on every write.
  const {data}=await supabase.auth.getSession();
  return data.session?.user?.id === expectedUid && expectedUid ? new FarmReminderQueue(localStorage,expectedUid) : null;
}
export async function flushFarmQueue(queue:FarmReminderQueue) {
  return queue.flush(p=>publishFarmReminder(p,queue.uid),async source=>{
    const {data,error}=await client().from('fm_reminder_ack').select('source_id').eq('owner_id',queue.uid).eq('source_id',source).maybeSingle();
    if(error) throw new Error('ACK non confirmé');
    return Boolean(data);
  });
}
export async function pairFarmDevice(){
  if(!FARM_LINK_ENABLED) throw new Error('Liaison désactivée');
  const code=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  const {error}=await client().rpc('fm_reminder_pair',{p_code:code});
  if(error) throw new Error('Jumelage administrateur refusé');
  return code;
}
export async function revokeFarmDevice(){
  if(!FARM_LINK_ENABLED) throw new Error('Liaison désactivée');
  const {error}=await client().rpc('fm_reminder_revoke');
  if(error) throw new Error('Révocation non confirmée');
}

export async function flushFarmRevisions(queue:FarmRevisionQueue){
 const check=async()=>{const {data,error}=await supabase.auth.getUser();if(error||data.user?.id!==queue.uid)throw Error('Compte changé');};
 return queue.flush(async e=>{await check();const {error}=await client().rpc('fm_reminder_request_revision',{p_source:e.oldPacket.sourceId,p_request:e.requestId,p_revision:e.revision,p_action:e.action,p_old:e.oldPacket,p_new:e.newPacket});if(error)throw Error('Révision non transmise');},async id=>{await check();const {data,error}=await client().from('fm_reminder_revision').select('decision').eq('owner_id',queue.uid).eq('request_id',id).maybeSingle();if(error||!data)throw Error('Décision inconnue');return data.decision==='accepted'||data.decision==='rejected'?data.decision:null;});
}
