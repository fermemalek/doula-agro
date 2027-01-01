// Net measured kg only. Undefined/ambiguous historical values never become 15 kg per crate.
type Lot = {nature?: string; colis?: unknown; poidsNetKg?: unknown};
type Exit = {qty?: unknown; mode?: string; bordereau?: {lines?: Lot[]}; directLines?: Lot[]};
type WeightRecord = {
  schemaVersion?: number; unit?: string; qty?: unknown; totalKg?: unknown;
  harvestLots?: Lot[]; frigoBlocks?: {lots?: Lot[]}[]; frigoQty?: unknown;
  destination?: string; frigoExits?: Exit[]; bordereaux?: {lines?: Lot[]}[]; directBlocks?: {lines?: Lot[]}[]; mandataireQty?: unknown; directQty?: unknown;
};
const present = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== "";
export const recordedNonnegative = (v: unknown): number | null => {
  if (typeof v !== "number" && typeof v !== "string") return null;
  if (typeof v === "string" && !/^\d+(?:[.,]\d+)?$/.test(v.trim())) return null;
  const n = Number(typeof v === "string" ? v.trim().replace(",", ".") : v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const finiteSum = (ns: number[]) => {const n=ns.reduce((a,b)=>a+b,0);return Number.isFinite(n) ? n : null;};
const same = (a:number,b:number) => Math.abs(a-b) <= 0.00500001; // existing two-decimal record summary
export const isFreshFruitV2 = (r:WeightRecord) =>
  r.schemaVersion===2 || Array.isArray(r.bordereaux) || Array.isArray(r.directBlocks);
export const isCrateUnit = (unit?:string) => unit === "Caisses" || unit === "Caisse/Colis";
export const hasWeightLot = (l:Lot) => Boolean(l.nature?.trim()) || present(l.colis) || present(l.poidsNetKg);

// Empty placeholder rows have no quantity; non-empty rows require actual positive net kg,
// not an implicit conversion from count. Zero count is allowed for a weight-only lot.
export function measuredLotsKg(lots:Lot[]|undefined):number|null {
  if(!Array.isArray(lots))return null;
  const active=lots.filter(hasWeightLot);
  const values:number[]=[];
  for(const l of active){
    const kg=recordedNonnegative(l.poidsNetKg);
    const count=present(l.colis)?recordedNonnegative(l.colis):null;
    if(kg===null||kg<=0||(present(l.colis)&&(count===null||!Number.isSafeInteger(count))))return null;
    values.push(kg);
  }
  return finiteSum(values);
}

export function recordedHarvestKg(r:WeightRecord):number|null{
  if(isFreshFruitV2(r)){
    if(!Array.isArray(r.harvestLots)||!r.harvestLots.some(hasWeightLot))return null;
    const measured=measuredLotsKg(r.harvestLots);
    if(measured===null||measured<=0)return null;
    if(present(r.totalKg)){const total=recordedNonnegative(r.totalKg);if(total===null||!same(total,measured))return null;}
    return measured;
  }
  // No V1 net-weight provenance for a crate quantity or an unknown unit, even with a historic average.
  const q=recordedNonnegative(r.qty);
  if(q===null||q<=0||!(r.unit==="Kg"||r.unit==="Quintal"))return null;
  const kg=q*(r.unit==="Quintal"?100:1);
  if(!Number.isFinite(kg))return null;
  if(present(r.totalKg)){const total=recordedNonnegative(r.totalKg);if(total===null||!same(total,kg))return null;}
  return kg;
}

export function recordedStoredKg(r:WeightRecord):number|null{
  if(Array.isArray(r.frigoBlocks)&&r.frigoBlocks.length>0){
    const sums=r.frigoBlocks.map(b=>measuredLotsKg(b.lots));
    if(sums.some(n=>n===null))return null;
    const s=finiteSum(sums as number[]);
    if(s===null)return null;
    if(isFreshFruitV2(r)&&present(r.frigoQty)){
      const q=recordedNonnegative(r.frigoQty);if(q===null||!same(q,s))return null;
    }else if(!isFreshFruitV2(r)&&present(r.frigoQty)){
      const q=recordedNonnegative(r.frigoQty);
      if(q===null||!(r.unit==="Kg"||r.unit==="Quintal")||!same(q*(r.unit==="Quintal"?100:1),s))return null;
    }
    return s;
  }
  const q=present(r.frigoQty)?recordedNonnegative(r.frigoQty):0;
  if(q===null)return null;
  if(q===0)return 0;
  if(isFreshFruitV2(r))return null; // V2 positive qty without measured fridge lot is unsupported.
  if(r.unit!=="Kg"&&r.unit!=="Quintal")return null;
  const kg=q*(r.unit==="Quintal"?100:1);
  return Number.isFinite(kg)?kg:null;
}

export function recordedExitKg(e:Exit):number|null{
  // Older qty explicitly has uncertain unit; new measured lines must agree with stored kg.
  const l=e.mode==="mandataire"&&!e.directLines?e.bordereau?.lines:
    e.mode==="direct"&&!e.bordereau?e.directLines:undefined;
  const total=measuredLotsKg(l),qty=recordedNonnegative(e.qty);
  if(total===null||total<=0||qty===null||qty<=0||!same(total,qty))return null;
  // Deduct the measured lines, not a possibly rounded-down legacy qty.
  return total;
}
export function recordedExitedKg(exits:Exit[]|undefined):number|null{
  if(exits===undefined||exits===null)return 0;
  if(!Array.isArray(exits))return null;
  const values=exits.map(recordedExitKg);
  return values.some(v=>v===null)?null:finiteSum(values as number[]);
}
export function remainingWeightKg(stored:number|null,exited:number|null):number|null{
  if(stored===null||exited===null||!Number.isFinite(stored)||!Number.isFinite(exited)||stored<0||exited<0||exited>stored+1e-8)return null;
  return Math.max(0,stored-exited);
}
export function canExitMeasuredKg(remaining:number|null,requested:number|null):boolean{
  if(remaining===null||requested===null||!Number.isFinite(remaining)||!Number.isFinite(requested)||requested<=0||remaining<=0)return false;
  const rounded=Number(requested.toFixed(2));
  return rounded>0&&requested<=remaining+1e-8&&rounded<=remaining+1e-8;
}
export function completeWeightSum(values:(number|null)[]):number|null{
  return values.some(v=>v===null)?null:finiteSum(values as number[]);
}

// Initial fridge stock is an allocation of this harvest, not an independent
// quantity that can exceed the confirmed production plus explicit non-fridge allocations.
export function recordedOtherAllocationsKg(r:WeightRecord):number|null{
  if(isFreshFruitV2(r)){
    if((r.bordereaux!==undefined&&!Array.isArray(r.bordereaux)) ||
       (r.directBlocks!==undefined&&!Array.isArray(r.directBlocks)))return null;
    const mandataire=completeWeightSum((r.bordereaux||[]).map(b=>measuredLotsKg(b.lines)));
    const direct=completeWeightSum((r.directBlocks||[]).map(b=>measuredLotsKg(b.lines)));
    if(mandataire===null||direct===null)return null;
    // These optional V1 summary fields survive historical edits. Unlike frigoQty,
    // the V2 form never writes mandataireQty/directQty in a canonical new unit.
    // Only unambiguously labelled Kg summaries agreeing with measured lines can qualify.
    for(const [raw,measured] of [[r.mandataireQty,mandataire],[r.directQty,direct]] as const){
      if(!present(raw))continue;
      const quantity=recordedNonnegative(raw);
      if(r.unit!=="Kg"||quantity===null||Math.abs(quantity-measured)>1e-8)return null;
    }
    return completeWeightSum([mandataire,direct]);
  }
  const raw=[r.mandataireQty,r.directQty];
  // A historical mixed allocation without recorded non-fridge quantities is not reconcilable.
  if((r.destination==="mixte"&&!raw.some(present)) ||
     (r.destination==="mandataire"&&!present(r.mandataireQty)) ||
     (r.destination==="direct"&&!present(r.directQty)))return null;
  const quantities:number[]=[];
  for(const q of raw){
    if(!present(q))continue;
    const n=recordedNonnegative(q);
    if(n===null||!(r.unit==="Kg"||r.unit==="Quintal"))return null;
    quantities.push(n*(r.unit==="Quintal"?100:1));
  }
  return finiteSum(quantities);
}
export function hasReconciledInitialAllocation(r:WeightRecord):boolean{
  const harvested=recordedHarvestKg(r),stored=recordedStoredKg(r),other=recordedOtherAllocationsKg(r);
  return harvested!==null&&stored!==null&&other!==null&&stored+other<=harvested+1e-8;
}
export function recordedRemainingFrigoKg(r:WeightRecord):number|null{
  const stored=recordedStoredKg(r),exited=recordedExitedKg(r.frigoExits);
  if(stored===null||exited===null)return null;
  // No positive stock/exit evidence: no stock to authorize; independent harvest provenance.
  if(stored===0&&exited===0)return 0;
  if(!hasReconciledInitialAllocation(r))return null;
  return remainingWeightKg(stored,exited);
}
