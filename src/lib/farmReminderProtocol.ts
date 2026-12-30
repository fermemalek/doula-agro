// FM-AG-AM-001 — deterministic transport contract. No network or production data here.
export const FARM_PROTOCOL = 'ferme-malek.farm-reminder.v1' as const;
export const FARM_TASK_PREFIX = 'farm-ag-pruning:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_-]{1,80}$/;
export type PruningPacket = {
  version: typeof FARM_PROTOCOL;
  kind: 'post-pruning';
  sourceId: string;
  parcelId: string;
  sector: string;
  endDate: string;
  endTime: string;
  timezone: 'Africa/Algiers';
};

function boundedText(v: unknown, max: number): string {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max || /[\x00-\x1f\x7f]/.test(v)) throw new Error('Texte manquant ou invalide');
  return v.trim();
}
export function algeriaInstant(date: string, time: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error('Date et heure de fin réelles requises (HH:mm)');
  }
  const ms = Date.parse(date + 'T' + time + ':00+01:00');
  if (!Number.isFinite(ms) || new Date(ms + 3600000).toISOString().slice(0, 16) !== date + 'T' + time) {
    throw new Error('Date invalide');
  }
  return ms;
}
export function algeriaParts(ms: number): { date: string; time: string } {
  const local = new Date(ms + 3600000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}
export function validatePruningPacket(raw: unknown, now = Date.now()): PruningPacket {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Fichier rappel invalide');
  const r = raw as Record<string, unknown>;
  if (r.version !== FARM_PROTOCOL || r.kind !== 'post-pruning' || r.timezone !== 'Africa/Algiers') throw new Error('Format de rappel non pris en charge');
  if (typeof r.sourceId !== 'string' || !UUID.test(r.sourceId) || typeof r.parcelId !== 'string' || !ID.test(r.parcelId)) throw new Error('Identifiant intervention/parcelle invalide');
  if (typeof r.endDate !== 'string' || typeof r.endTime !== 'string') throw new Error('Date/heure manquante');
  const end = algeriaInstant(r.endDate, r.endTime);
  if (end > now) throw new Error('La taille doit être réellement terminée, pas planifiée');
  return { version: FARM_PROTOCOL, kind: 'post-pruning', sourceId: r.sourceId.toLowerCase(),
    parcelId: r.parcelId, sector: boundedText(r.sector, 100), endDate: r.endDate, endTime: r.endTime, timezone: 'Africa/Algiers' };
}
export function createPruningPacket(input: Pick<PruningPacket, 'sourceId'|'parcelId'|'sector'|'endDate'|'endTime'>, now = Date.now()): PruningPacket {
  return validatePruningPacket({ ...input, version: FARM_PROTOCOL, kind: 'post-pruning', timezone: 'Africa/Algiers' }, now);
}
export function pruningSchedule(p: PruningPacket) {
  const endMs = algeriaInstant(p.endDate, p.endTime);
  const warningMs = endMs + 4 * 3600000;
  const deadlineMs = endMs + 6 * 3600000;
  const due = algeriaParts(deadlineMs);
  return { taskId: FARM_TASK_PREFIX + p.sourceId, endMs, warningMs, deadlineMs, due,
    title: 'Protection plaies de taille · ' + p.parcelId + ' · ' + p.sector,
    instruction: 'Vérifier autorisation du produit, stade et météo avant traitement. Ne pas traiter automatiquement.' };
}
export function linkedFarmSchedule(id: string, dueDate: string, dueTime?: string) {
  if (!id.startsWith(FARM_TASK_PREFIX) || !UUID.test(id.slice(FARM_TASK_PREFIX.length)) || !dueTime) return null;
  try {
    const deadlineMs = algeriaInstant(dueDate, dueTime);
    return { warningMs: deadlineMs - 2 * 3600000, deadlineMs };
  } catch { return null; }
}
