/** Legacy plan: only explicitly declared whole dimensions are a usable grid. */
export const MAX_PLAN_DIM = 200;
export function declaredPlanDimension(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return Number.isInteger(n) && n > 0 && n <= MAX_PLAN_DIM ? n : null;
}
/** No conversion of historical data. New explicit measurements accept comma or dot. */
export function explicitMeasurement(value: string): number | null | undefined {
  const v = value.trim();
  if (v === '') return null;
  if (!/^\d+(?:[.,]\d+)?$/.test(v)) return undefined;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}
/** Boolean backend cannot encode a pollinator variety; do not invent one. */
export function mergeCloudPollinator(flag: boolean, local: string): string {
  return flag ? (local || 'P') : local; // legacy conflict remains for explicit reconciliation
}
export function recordedPositions<T>(trees: Record<string, T>) {
  return Object.entries(trees).flatMap(([key,tree]) => {
    const m = /^L([1-9]\d*)P([1-9]\d*)$/.exec(key);
    if (!m) return [];
    const l=Number(m[1]), p=Number(m[2]);
    return Number.isSafeInteger(l)&&Number.isSafeInteger(p)?[{l,p,tree}]:[];
  }).sort((a,b)=>a.l-b.l||a.p-b.p);
}

