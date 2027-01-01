import { useCallback, useEffect, useState } from "react";
import { guardFrigoExit, guardFrigoEntry, frigoEntryHasExitRisk, validFrigoCampaign } from "@/lib/frigo-negoce-exit-guard";

export type FrigoChambreId = "grande" | "petite";
export type FrigoRoomCode = "G1" | "G2" | "G3" | "G4" | "G5" | "CH-01";
export type FrigoStackColor = "rouge" | "jaune" | "vert" | "rouge_fonce" | "bordeaux";

export type AppleVarietyId =
  | "royal_gala"
  | "gala_one"
  | "red_delicious_kabda"
  | "star_crimson"
  | "golden"
  | "granny_smith";

export interface AppleVarietySpec {
  id: AppleVarietyId;
  label: string;
  shortLabel: string;
  labelAr: string;
  color: FrigoStackColor;
  fullCls: string;
  partialCls: string;
  badgeCls: string;
  dotCls: string;
}

export const APPLE_VARIETIES: AppleVarietySpec[] = [
  {
    id: "royal_gala",
    label: "Royal Gala",
    shortLabel: "R.Gala",
    labelAr: "رويال غالا (Royal Gala)",
    color: "rouge",
    fullCls: "border-rose-700 bg-rose-600 text-white shadow-2xs",
    partialCls: "border-rose-500 bg-rose-500/55 text-white",
    badgeCls: "bg-rose-500/15 border-rose-500/30 text-rose-800 dark:text-rose-200",
    dotCls: "bg-rose-600",
  },
  {
    id: "gala_one",
    label: "Gala One",
    shortLabel: "G.One",
    labelAr: "غالا وان (Gala One)",
    color: "rouge",
    fullCls: "border-red-600 bg-red-500 text-white shadow-2xs",
    partialCls: "border-red-400 bg-red-400/60 text-white",
    badgeCls: "bg-red-500/15 border-red-500/30 text-red-800 dark:text-red-200",
    dotCls: "bg-red-500",
  },
  {
    id: "red_delicious_kabda",
    label: "Red Delicious (El Kabda / الكبدة)",
    shortLabel: "Kabda",
    labelAr: "ريد ديليشس (الكبدة)",
    color: "rouge_fonce",
    fullCls: "border-red-950 bg-red-800 text-white shadow-2xs",
    partialCls: "border-red-800 bg-red-800/60 text-white",
    badgeCls: "bg-red-900/15 border-red-900/35 text-red-900 dark:text-red-200",
    dotCls: "bg-red-800",
  },
  {
    id: "star_crimson",
    label: "Star Crimson",
    shortLabel: "StarCr",
    labelAr: "ستار كريمسون (Star Crimson)",
    color: "bordeaux",
    fullCls: "border-rose-950 bg-rose-900 text-white shadow-2xs",
    partialCls: "border-rose-800 bg-rose-900/60 text-white",
    badgeCls: "bg-rose-950/15 border-rose-900/35 text-rose-950 dark:text-rose-200",
    dotCls: "bg-rose-900",
  },
  {
    id: "golden",
    label: "Golden",
    shortLabel: "Golden",
    labelAr: "غولدن (Golden)",
    color: "jaune",
    fullCls: "border-amber-600 bg-amber-400 text-amber-950 shadow-2xs",
    partialCls: "border-amber-500 bg-amber-300/65 text-amber-950",
    badgeCls: "bg-amber-400/20 border-amber-500/40 text-amber-900 dark:text-amber-200",
    dotCls: "bg-amber-400 border border-amber-600",
  },
  {
    id: "granny_smith",
    label: "Granny Smith",
    shortLabel: "Granny",
    labelAr: "غراني سميث (Granny Smith)",
    color: "vert",
    fullCls: "border-emerald-700 bg-emerald-600 text-white shadow-2xs",
    partialCls: "border-emerald-500 bg-emerald-500/60 text-white",
    badgeCls: "bg-emerald-500/15 border-emerald-500/30 text-emerald-800 dark:text-emerald-200",
    dotCls: "bg-emerald-600",
  },
];

export const APPLE_VARIETY_BY_ID: Record<AppleVarietyId, AppleVarietySpec> = Object.fromEntries(
  APPLE_VARIETIES.map((v) => [v.id, v]),
) as Record<AppleVarietyId, AppleVarietySpec>;

export function getDefaultStackVariety(roomCode: FrigoRoomCode, colIndex: number): AppleVarietyId {
  const [left, center] = FRIGO_ROOM_SPECS[roomCode].islands;
  if (colIndex >= left && colIndex < left + center) return "golden";
  return "royal_gala";
}

export function resolveCellVarietySpec(cell: FrigoStackCell): AppleVarietySpec {
  if (cell.variety && cell.variety in APPLE_VARIETY_BY_ID) {
    return APPLE_VARIETY_BY_ID[cell.variety as AppleVarietyId];
  }
  if (cell.color === "jaune") return APPLE_VARIETY_BY_ID.golden;
  if (cell.color === "vert") return APPLE_VARIETY_BY_ID.granny_smith;
  if (cell.color === "rouge_fonce") return APPLE_VARIETY_BY_ID.red_delicious_kabda;
  if (cell.color === "bordeaux") return APPLE_VARIETY_BY_ID.star_crimson;
  return APPLE_VARIETY_BY_ID.royal_gala;
}

export interface FrigoRoomSpec {
  code: FrigoRoomCode;
  chambre: FrigoChambreId;
  labelFr: string;
  labelAr: string;
  dimensions: string;
  capacityCajous: number;
  islands: [number, number, number]; // [leftCols, centerCols, rightCols]
  totalCols: number;
  totalRows: number;
}

export const FRIGO_ROOM_SPECS: Record<FrigoRoomCode, FrigoRoomSpec> = {
  G1: {
    code: "G1",
    chambre: "grande",
    labelFr: "Chambre G1 (Grande Active)",
    labelAr: "غرفة G1 (الكبيرة النشطة)",
    dimensions: "5,25 m × 9 m",
    capacityCajous: 1890,
    islands: [3, 4, 3],
    totalCols: 10,
    totalRows: 15,
  },
  G2: {
    code: "G2",
    chambre: "grande",
    labelFr: "Chambre G2 (Grande)",
    labelAr: "غرفة G2 (كبيرة)",
    dimensions: "5,25 m × 9 m",
    capacityCajous: 1890,
    islands: [3, 4, 3],
    totalCols: 10,
    totalRows: 15,
  },
  G3: {
    code: "G3",
    chambre: "grande",
    labelFr: "Chambre G3 (Grande)",
    labelAr: "غرفة G3 (كبيرة)",
    dimensions: "5,25 m × 9 m",
    capacityCajous: 1890,
    islands: [3, 4, 3],
    totalCols: 10,
    totalRows: 15,
  },
  G4: {
    code: "G4",
    chambre: "grande",
    labelFr: "Chambre G4 (Grande)",
    labelAr: "غرفة G4 (كبيرة)",
    dimensions: "5,25 m × 9 m",
    capacityCajous: 1890,
    islands: [3, 4, 3],
    totalCols: 10,
    totalRows: 15,
  },
  G5: {
    code: "G5",
    chambre: "grande",
    labelFr: "Chambre G5 (Grande)",
    labelAr: "غرفة G5 (كبيرة)",
    dimensions: "5,25 m × 9 m",
    capacityCajous: 1890,
    islands: [3, 4, 3],
    totalCols: 10,
    totalRows: 15,
  },
  "CH-01": {
    code: "CH-01",
    chambre: "petite",
    labelFr: "Chambre CH-01 (Petite Active)",
    labelAr: "غرفة CH-01 (الصغيرة النشطة)",
    dimensions: "Petite Chambre + SAS",
    capacityCajous: 1323,
    islands: [2, 3, 2],
    totalCols: 7,
    totalRows: 15,
  },
};

export const FRIGO_ROOM_ORDER: FrigoRoomCode[] = ["G1", "G2", "G3", "G4", "G5", "CH-01"];

/** Hauteur maximale de gerbage par rangée (0-indexée, du fond vers la porte) selon DISPOSITION CAJOUS3 */
export function getRowMaxStackHeight(rowIndex: number): number {
  if (rowIndex < 4) return 14; // Rangées 1–4 (fond)
  if (rowIndex < 8) return 13; // Rangées 5–8
  if (rowIndex < 12) return 12; // Rangées 9–12
  return 11; // Rangées 13–15 (entrée)
}

/** Couleur par défaut selon l'îlot : ROUGE sur les îlots latéraux, JAUNE sur l'îlot central */
export function getDefaultStackColor(roomCode: FrigoRoomCode, colIndex: number): FrigoStackColor {
  const [left, center] = FRIGO_ROOM_SPECS[roomCode].islands;
  if (colIndex >= left && colIndex < left + center) return "jaune";
  return "rouge";
}

export function resolveRoomCode(item: { chambre: FrigoChambreId; roomCode?: FrigoRoomCode }): FrigoRoomCode {
  if (item.roomCode && FRIGO_ROOM_SPECS[item.roomCode]) return item.roomCode;
  return item.chambre === "petite" ? "CH-01" : "G1";
}

export function roomCodeToChambre(code: FrigoRoomCode): FrigoChambreId {
  return code === "CH-01" ? "petite" : "grande";
}

export interface FrigoRoomMeta {
  temperatureC: number;
  humidityPct: number;
}

export interface FrigoStackCell {
  height: number;
  color: FrigoStackColor;
  variety?: AppleVarietyId | string;
  farmer?: string;
}

export type FrigoRoomGridOverrides = Record<string, FrigoStackCell>; // key: `${row}_${col}`

export const DEFAULT_ROOM_META: Record<FrigoRoomCode, FrigoRoomMeta> = {
  G1: { temperatureC: 1.5, humidityPct: 90 },
  G2: { temperatureC: 4.0, humidityPct: 85 },
  G3: { temperatureC: 4.0, humidityPct: 85 },
  G4: { temperatureC: 4.0, humidityPct: 85 },
  G5: { temperatureC: 4.0, humidityPct: 85 },
  "CH-01": { temperatureC: 1.5, humidityPct: 90 },
};

/** Génère la disposition initiale des piles dans une chambre à partir des lots actifs */
export function buildDefaultRoomGrid(
  roomCode: FrigoRoomCode,
  entries: FrigoPurchaseEntry[],
  cajousRestants: number,
): Record<string, FrigoStackCell> {
  const spec = FRIGO_ROOM_SPECS[roomCode];
  const grid: Record<string, FrigoStackCell> = {};
  const totalEntres = entries.reduce((s, e) => s + e.nbCajous, 0);
  const ratio = totalEntres > 0 ? Math.min(1, Math.max(0, cajousRestants / totalEntres)) : 0;

  // Construire la file des fermiers avec leur quota de cajous restants
  const farmerQueue = entries
    .map((e) => ({
      farmer: e.fermierFournisseur,
      remaining: Math.round(e.nbCajous * ratio),
    }))
    .filter((f) => f.remaining > 0);

  // Ajuster le léger écart d'arrondi sur le dernier fermier
  const sumQueued = farmerQueue.reduce((s, f) => s + f.remaining, 0);
  if (farmerQueue.length > 0 && sumQueued !== Math.round(cajousRestants)) {
    const diff = Math.round(cajousRestants) - sumQueued;
    farmerQueue[farmerQueue.length - 1].remaining = Math.max(0, farmerQueue[farmerQueue.length - 1].remaining + diff);
  }

  let qIdx = 0;

  for (let r = 0; r < spec.totalRows; r++) {
    const maxH = getRowMaxStackHeight(r);
    for (let c = 0; c < spec.totalCols; c++) {
      const variety = getDefaultStackVariety(roomCode, c);
      const color = APPLE_VARIETY_BY_ID[variety].color;
      let height = 0;
      let farmer: string | undefined = undefined;

      while (qIdx < farmerQueue.length && farmerQueue[qIdx].remaining <= 0) {
        qIdx++;
      }

      if (qIdx < farmerQueue.length) {
        const cur = farmerQueue[qIdx];
        const take = Math.min(maxH, cur.remaining);
        height = take;
        farmer = cur.farmer;
        cur.remaining -= take;
      }

      grid[`${r}_${c}`] = { height, color, variety, farmer };
    }
  }

  return grid;
}

export interface FrigoPurchaseEntry {
  id: string;
  campaign: string;
  date: string;
  fermierFournisseur: string;
  chambre: FrigoChambreId;
  roomCode?: FrigoRoomCode;
  nbCajous: number;
  poidsNetKg: number;
  poidsNetArrondiKg: number;
  prixAchatKg: number;
  totalPayementDA: number;
  notes?: string;
}

export interface FrigoInstallationCharges {
  cajousDA: number;
  mainOeuvreTracteurEmballageDA: number;
  transportFermeDA: number;
  autresDA: number;
  fraisFrigoElectriciteGardiennageDA: number;
}

export interface FrigoSaleExit {
  id: string;
  /** New stock exits carry exact source lot; historical unlinked exits remain unchanged. */
  sourceEntryId?: string;
  campaign: string;
  date: string;
  chambre: FrigoChambreId;
  roomCode?: FrigoRoomCode;
  destination: "mandataire" | "direct";
  clientOuMandataire: string;
  numeroBordereau?: string;
  nbCajousSortis: number;
  poidsSortiKg: number;
  prixVenteKg: number;
  montantBrutDA: number;
  deductionsDA: number;
  montantNetDA: number;
  paymentStatus: "paye" | "en_attente";
  notes?: string;
}

export interface FrigoNegoceState {
  entries: FrigoPurchaseEntry[];
  chargesByCampaign: Record<string, Partial<FrigoInstallationCharges>>;
  exits: FrigoSaleExit[];
  roomMeta?: Partial<Record<FrigoRoomCode, FrigoRoomMeta>>;
  roomGrids?: Partial<Record<FrigoRoomCode, FrigoRoomGridOverrides>>;
}

export const SEED_FLAG_FRIGO_ACHATS_2026 = "doula_seed_frigo_achats_2026";
const STORAGE_KEY = "doula_frigo_negoce_state_v1";

export const DEFAULT_CHARGES_2026: FrigoInstallationCharges = {
  cajousDA: 959000,
  mainOeuvreTracteurEmballageDA: 122500,
  transportFermeDA: 301000,
  autresDA: 34000,
  fraisFrigoElectriciteGardiennageDA: 0,
};

export const EMPTY_CHARGES: FrigoInstallationCharges = {
  cajousDA: 0,
  mainOeuvreTracteurEmballageDA: 0,
  transportFermeDA: 0,
  autresDA: 0,
  fraisFrigoElectriciteGardiennageDA: 0,
};

export const SEED_ENTRIES_2026: FrigoPurchaseEntry[] = [
  // Chambre froide Grande (1 607 cajous · 25 407 kg · 8 229 000,00 DA)
  {
    id: "seed_frigo_2026_khaled",
    campaign: "2026",
    date: "2026-10-01",
    fermierFournisseur: "Khaled",
    chambre: "grande",
    nbCajous: 249,
    poidsNetKg: 4009,
    poidsNetArrondiKg: 4000,
    prixAchatKg: 345,
    totalPayementDA: 1374000,
  },
  {
    id: "seed_frigo_2026_abdellah",
    campaign: "2026",
    date: "2026-10-01",
    fermierFournisseur: "Abdellah",
    chambre: "grande",
    nbCajous: 151,
    poidsNetKg: 2365,
    poidsNetArrondiKg: 2360,
    prixAchatKg: 330,
    totalPayementDA: 775000,
  },
  {
    id: "seed_frigo_2026_youcef",
    campaign: "2026",
    date: "2026-10-01",
    fermierFournisseur: "Youcef",
    chambre: "grande",
    nbCajous: 1207,
    poidsNetKg: 19033,
    poidsNetArrondiKg: 19000,
    prixAchatKg: 320,
    totalPayementDA: 6080000,
  },
  // Chambre froide Petite (1 133 cajous · 18 309 kg · 6 261 600,00 DA)
  {
    id: "seed_frigo_2026_adnane",
    campaign: "2026",
    date: "2026-10-01",
    fermierFournisseur: "Adnane",
    chambre: "petite",
    nbCajous: 483,
    poidsNetKg: 7789,
    poidsNetArrondiKg: 7789,
    prixAchatKg: 360,
    totalPayementDA: 2790000,
  },
  {
    id: "seed_frigo_2026_aziz",
    campaign: "2026",
    date: "2026-10-01",
    fermierFournisseur: "Aziz",
    chambre: "petite",
    nbCajous: 650,
    poidsNetKg: 10520,
    poidsNetArrondiKg: 10520,
    prixAchatKg: 330,
    totalPayementDA: 3471600,
  },
];

let state: FrigoNegoceState = {
  entries: [],
  chargesByCampaign: {},
  exits: [],
  roomMeta: {},
  roomGrids: {},
};

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

const CHARGE_KEYS = Object.keys(EMPTY_CHARGES) as (keyof FrigoInstallationCharges)[];
const validCharge = (v:unknown):v is number => typeof v==="number" && Number.isFinite(v) && v>=0;
const objectRecord = (v:unknown):v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const stringFields = (r:Record<string,unknown>, keys:string[]) =>
  keys.every(k=>typeof r[k]==="string");
const numberFields = (r:Record<string,unknown>, keys:string[]) =>
  keys.every(k=>typeof r[k]==="number" && Number.isFinite(r[k]));
const validPlace = (r:Record<string,unknown>) =>
  (r.chambre==="grande"||r.chambre==="petite") &&
  (r.roomCode===undefined || (typeof r.roomCode==="string" && Object.hasOwn(FRIGO_ROOM_SPECS,r.roomCode)));
const optionalStringFields = (r:Record<string,unknown>, keys:string[]) =>
  keys.every(k=>r[k]===undefined||typeof r[k]==="string");
const validEntry = (r:unknown) => objectRecord(r) && validPlace(r) &&
  stringFields(r,["id","campaign","date","fermierFournisseur"]) &&
  optionalStringFields(r,["notes"]) &&
  numberFields(r,["nbCajous","poidsNetKg","poidsNetArrondiKg","prixAchatKg","totalPayementDA"]);
const validExit = (r:unknown) => objectRecord(r) && validPlace(r) &&
  stringFields(r,["id","campaign","date","clientOuMandataire"]) &&
  optionalStringFields(r,["notes","numeroBordereau"]) &&
  (r.destination==="mandataire"||r.destination==="direct") &&
  (r.paymentStatus==="paye"||r.paymentStatus==="en_attente") &&
  numberFields(r,["nbCajousSortis","poidsSortiKg","prixVenteKg","montantBrutDA","deductionsDA","montantNetDA"]);
const validMeta = (v:unknown) => objectRecord(v) &&
  ["temperatureC","humidityPct"].every(k=>v[k]===undefined||
    (typeof v[k]==="number" && Number.isFinite(v[k])));
const validGrid = (v:unknown) => objectRecord(v) && Object.values(v).every(c=>
  objectRecord(c) && numberFields(c,["height"]) &&
  ["rouge","jaune","vert","rouge_fonce","bordeaux"].includes(String(c.color)) &&
  optionalStringFields(c,["variety","farmer"]));
function validState(v:unknown):v is FrigoNegoceState {
  if(!objectRecord(v) || !Array.isArray(v.entries) || !v.entries.every(validEntry) ||
    !Array.isArray(v.exits) || !v.exits.every(validExit) || !objectRecord(v.chargesByCampaign)) return false;
  if(!Object.values(v.chargesByCampaign).every(c=>objectRecord(c) &&
    CHARGE_KEYS.every(k=>c[k]===undefined||validCharge(c[k]))))return false;
  // Older snapshots may omit the optional room sections; retain all unknown fields.
  return (v.roomMeta===undefined||(objectRecord(v.roomMeta)&&Object.values(v.roomMeta).every(validMeta))) &&
    (v.roomGrids===undefined||(objectRecord(v.roomGrids)&&Object.values(v.roomGrids).every(validGrid)));
}
let needsRecovery=false;
let lastRaw:string|null=null;
function markRecovery(){
  needsRecovery=true;
  notify();
}
function persist(next:FrigoNegoceState):boolean {
  if(needsRecovery || typeof window==="undefined")return false;
  try {
    // A change by another writer must not be overwritten by a stale snapshot.
    if(localStorage.getItem(STORAGE_KEY)!==lastRaw || !validState(next)){
      markRecovery();
      return false;
    }
    const raw=JSON.stringify(next);
    localStorage.setItem(STORAGE_KEY,raw);
    lastRaw=raw;
    state=next;
    notify();
    return true;
  } catch {
    // Keep the original storage and block further writes pending recovery.
    markRecovery();
    return false;
  }
}

function loadPersistedState() {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    lastRaw=raw;
    if(raw===null)return;
    const parsed:unknown=JSON.parse(raw);
    if(!validState(parsed)){
      needsRecovery=true;
      return;
    }
    // No normalization or pruning. Preserve unknown valid fields on later explicit edits.
    state=parsed;
  } catch {
    needsRecovery=true;
  }
}

loadPersistedState();

export function getChargesForCampaign(
  chargesByCampaign: Record<string, Partial<FrigoInstallationCharges>>,
  campaign: string,
): Partial<FrigoInstallationCharges> {
  if (campaign === "all") {
    const sum: Partial<FrigoInstallationCharges> = {};
    for (const c of Object.values(chargesByCampaign)) {
      for(const key of CHARGE_KEYS){
        const v=c?.[key];
        if(validCharge(v))sum[key]=(sum[key]??0)+v;
      }
    }
    return sum;
  }
  // Only actually recorded fields, no 2026 fallback and no synthetic zero.
  const stored=chargesByCampaign[campaign];
  if(!stored)return {};
  return Object.fromEntries(CHARGE_KEYS.filter(k=>validCharge(stored[k])).map(k=>[k,stored[k]]));
}

export function hasCompleteInstallationCharges(
  chargesByCampaign: Record<string, Partial<FrigoInstallationCharges>>,
  campaign: string,
  observedCampaigns: string[],
): boolean {
  const years = campaign === "all" ? [...new Set([...Object.keys(chargesByCampaign), ...observedCampaigns])] : [campaign];
  return years.length>0 && years.every(y=>CHARGE_KEYS.every(k=>validCharge(chargesByCampaign[y]?.[k])));
}

export function sumInstallationCharges(c: Partial<FrigoInstallationCharges>): number {
  return (
    (c.cajousDA || 0) +
    (c.mainOeuvreTracteurEmballageDA || 0) +
    (c.transportFermeDA || 0) +
    (c.autresDA || 0) +
    (c.fraisFrigoElectriciteGardiennageDA || 0)
  );
}

export function useFrigoNegoceStore() {
  const [, setTick] = useState(0);

  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  const addEntry = useCallback((entry: Omit<FrigoPurchaseEntry, "id">) => {
    if(needsRecovery||!guardFrigoEntry(entry).ok)return false;
    const item: FrigoPurchaseEntry = {
      ...entry,
      id: `frigo_entry_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };
    if(state.entries.some(e=>e.id===item.id))return false;
    return persist({ ...state, entries: [...state.entries, item] });
  }, []);

  const updateEntry = useCallback((id: string, patch: Partial<FrigoPurchaseEntry>) => {
    if(needsRecovery||state.entries.filter(e=>e.id===id).length!==1)return false;
    const linked=state.entries.some(e=>e.id===id&&(frigoEntryHasExitRisk(e,state.entries,state.exits)||!guardFrigoEntry(e).ok));
    // Once physical availability is affected, only annotation can change without reinterpreting history.
    if(linked&&Object.keys(patch).some(k=>k!=="notes"))return false;
    if(patch.notes!==undefined && typeof patch.notes!=="string")return false;
    const current=state.entries.find(e=>e.id===id)!;
    if(Object.keys(patch).some(k=>k!=="notes")){
      const required=["campaign","date","roomCode","chambre","fermierFournisseur","nbCajous","poidsNetKg","poidsNetArrondiKg","prixAchatKg","totalPayementDA"];
      if(required.some(k=>!Object.hasOwn(patch,k))||patch.campaign!==current.campaign||!guardFrigoEntry({...current,...patch,id}).ok)return false;
    }
    return persist({
      ...state,
      entries: state.entries.map((e) => (e.id === id ? { ...e, ...patch, id } : e)),
    });
  }, []);

  const removeEntry = useCallback((id: string) => {
    if(needsRecovery||state.entries.filter(e=>e.id===id).length!==1||state.entries.some(e=>e.id===id&&(frigoEntryHasExitRisk(e,state.entries,state.exits)||!guardFrigoEntry(e).ok)))return false;
    return persist({
      ...state,
      entries: state.entries.filter((e) => e.id !== id),
    });
  }, []);

  const updateCharges = useCallback((campaign: string, patch: Partial<FrigoInstallationCharges>) => {
    if(needsRecovery||!validFrigoCampaign(campaign))return false;
    const key=campaign;
    const amounts = Object.fromEntries(CHARGE_KEYS.filter(k=>validCharge(patch[k])).map(k=>[k,patch[k]]));
    if(Object.keys(amounts).length===0)return false;
    const current=state.chargesByCampaign[key]||{};
    return persist({
      ...state,
      chargesByCampaign: {
        ...state.chargesByCampaign,
        [key]: { ...current, ...amounts },
      },
    });
  }, []);

  const addExit = useCallback((exit: Omit<FrigoSaleExit, "id">) => {
    // Recheck against the authoritative current in-memory state immediately before persist.
    if(needsRecovery||!guardFrigoExit(state.entries,state.exits,exit).ok)return false;
    const item: FrigoSaleExit = {
      ...exit,
      id: `frigo_exit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };
    if(state.exits.some(e=>e.id===item.id))return false;
    return persist({ ...state, exits: [item, ...state.exits] });
  }, []);

  const removeExit = useCallback((_id: string) => {
    // A physical exit must not free stock by erasing history. A traced reversal is a later workflow.
    return false;
  }, []);

  const updateRoomMeta = useCallback((roomCode: FrigoRoomCode, patch: Partial<FrigoRoomMeta>) => {
    if(needsRecovery)return false;
    const current = state.roomMeta?.[roomCode] || DEFAULT_ROOM_META[roomCode];
    return persist({
      ...state,
      roomMeta: {
        ...(state.roomMeta || {}),
        [roomCode]: { ...current, ...patch },
      },
    });
  }, []);

  const updateRoomStackCells = useCallback(
    (roomCode: FrigoRoomCode, cellsPatch: Record<string, FrigoStackCell>) => {
      if(needsRecovery)return false;
      const current = state.roomGrids?.[roomCode] || {};
      return persist({
        ...state,
        roomGrids: {
          ...(state.roomGrids || {}),
          [roomCode]: { ...current, ...Object.fromEntries(Object.entries(cellsPatch).map(([key,cell])=>[key,{...current[key],...cell}])) },
        },
      });
    },
    [],
  );

  const resetRoomGrid = useCallback((roomCode: FrigoRoomCode) => {
    if(needsRecovery)return false;
    const nextGrids = { ...(state.roomGrids || {}) };
    delete nextGrids[roomCode];
    return persist({
      ...state,
      roomGrids: nextGrids,
    });
  }, []);

  return {
    needsRecovery,
    entries: state.entries,
    chargesByCampaign: state.chargesByCampaign,
    exits: state.exits,
    roomMeta: state.roomMeta || {},
    roomGrids: state.roomGrids || {},
    addEntry,
    updateEntry,
    removeEntry,
    updateCharges,
    addExit,
    removeExit,
    updateRoomMeta,
    updateRoomStackCells,
    resetRoomGrid,
  };
}
