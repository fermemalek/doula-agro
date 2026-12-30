import { supabase } from '@/integrations/supabase/client';
import { validatePruningPacket, type PruningPacket } from './farmReminderProtocol';

// Candidate not connected to UI until the dedicated RLS schema is qualified.
// This code cannot write to the legacy supplier_purchases reminder container.
const FARM_ID = '00000000-0000-0000-0000-000000000001';
const TABLE = 'fm_farm_reminder_outbox';
export async function publishFarmReminder(raw: PruningPacket, expectedUid?: string) {
  const packet = validatePruningPacket(raw);
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error('Connexion Doula Agro requise');
  const uid = data.user.id;
  if (expectedUid && uid !== expectedUid) throw new Error("Changement de compte : transmission refusée");
  const client = supabase as any; // candidate DB types generated after migration validation
  const row = { source_id: packet.sourceId, recipient_id: uid, created_by: uid, farm_id: FARM_ID, parcel_id: packet.parcelId, packet };
  const { error: insertError } = await client.from(TABLE).insert(row);
  if (!insertError) return 'published' as const;
  if (insertError.code !== '23505') throw new Error('Transmission refusée ou indisponible : conserver le rappel en attente');
  const { data: existing, error: readError } = await client.from(TABLE).select('packet').eq('recipient_id',uid).eq('source_id',packet.sourceId).maybeSingle();
  if (readError || !existing) throw new Error('Transmission non confirmée');
  const current = validatePruningPacket(existing.packet);
  if (JSON.stringify(current) !== JSON.stringify(packet)) throw new Error('Conflit de rappel : révision à valider par le responsable');
  return 'duplicate' as const;
}
