// Physical stock guard for legacy négoce. No migration, no inferred lot/room or kg/crate conversion.
const ROOM_CODES = ["G1","G2","G3","G4","G5","CH-01"] as const;
type Room = typeof ROOM_CODES[number];
type Raw = Record<string, unknown>;
const raw = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const exactText = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.trim() === v;
export const isExplicitFrigoRoom = (v: unknown): v is Room => typeof v === "string" && (ROOM_CODES as readonly string[]).includes(v);
const chamber = (code: Room) => code === "CH-01" ? "petite" : "grande";
export const validFrigoCampaign = (v: unknown): v is string => typeof v === "string" && /^[1-9]\d{3}$/.test(v);
export function validFrigoDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === v;
}
export function frigoTodayAlgeria(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Algiers",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  return ["year","month","day"].map(k=>parts.find(p=>p.type===k)?.value??"").join("-");
}
export function strictFrigoInput(v: unknown, decimals: number): number | null {
  if (typeof v !== "string") return null;
  const text = v.trim();
  const pattern = decimals === 0 ? /^\d+$/ : new RegExp("^\\d+(?:[.,]\\d{1,"+decimals+"})?$");
  if (!pattern.test(text)) return null;
  const n=Number(text.replace(",","."));
  const scaled=Math.round(n*10**decimals);
  return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(scaled) ? n : null;
}
const positiveCrates = (v: unknown): v is number => typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
function grams(v: unknown): number | null {
  if(typeof v!=="number"||!Number.isFinite(v)||v<=0)return null;
  const g=Math.round(v*1000);
  return Number.isSafeInteger(g)&&g>0&&g/1000===v?g:null;
}
const money = (v: unknown): v is number => typeof v==="number"&&Number.isFinite(v)&&v>=0&&Number.isSafeInteger(Math.round(v*100))&&Math.round(v*100)/100===v;
const rounded = (v:number) => Number(v.toFixed(2));
const inRoom = (r: Raw, code: Room) => r.roomCode===code && r.chambre===chamber(code);
// Missing/contradictory room can belong to any room in its declared category.
const potentiallyInRoom = (r: Raw, code: Room) => {
  if (r.roomCode===code) return true;
  if (isExplicitFrigoRoom(r.roomCode)&&r.chambre===chamber(r.roomCode)) return false;
  return r.chambre===chamber(code) || !["petite","grande"].includes(String(r.chambre));
};
const validEntryPhysical = (r: Raw, today:string) =>
  exactText(r.id)&&exactText(r.fermierFournisseur)&&validFrigoCampaign(r.campaign)&&isExplicitFrigoRoom(r.roomCode)&&inRoom(r,r.roomCode)&&
  validFrigoDate(r.date)&&r.date<=today&&positiveCrates(r.nbCajous)&&grams(r.poidsNetKg)!==null;
// New or physically revised purchase must be fully declared. Existing historical rows are not rewritten.
export function guardFrigoEntry(draft: unknown, today=frigoTodayAlgeria()): {ok:true}|{ok:false;reason:"scope"|"date"|"units"|"price"|"provenance"} {
  if(!raw(draft)||!validFrigoCampaign(draft.campaign)||!isExplicitFrigoRoom(draft.roomCode)||!inRoom(draft,draft.roomCode))return {ok:false,reason:"scope"};
  if(!validFrigoDate(today)||!validFrigoDate(draft.date)||draft.date>today)return {ok:false,reason:"date"};
  if(!exactText(draft.fermierFournisseur))return {ok:false,reason:"provenance"};
  if(!positiveCrates(draft.nbCajous)||grams(draft.poidsNetKg)===null||grams(draft.poidsNetArrondiKg)===null)return {ok:false,reason:"units"};
  if(!money(draft.prixAchatKg)||!money(draft.totalPayementDA))return {ok:false,reason:"price"};
  return {ok:true};
}
export type FrigoExitGuard =
  | {ok:true;remainingCrates:number;remainingKg:number}
  | {ok:false;reason:"scope"|"date"|"units"|"price"|"lot"|"history"|"insufficient"|"dimension"};

export function guardFrigoExit(entries: readonly unknown[], exits: readonly unknown[], draft: unknown, today = frigoTodayAlgeria()): FrigoExitGuard {
  const fail = (reason: Extract<FrigoExitGuard,{ok:false}>["reason"]): FrigoExitGuard => ({ok:false,reason});
  if(!raw(draft)||!validFrigoCampaign(draft.campaign)||!isExplicitFrigoRoom(draft.roomCode)||!inRoom(draft,draft.roomCode))return fail("scope");
  if(!validFrigoDate(today)||!validFrigoDate(draft.date)||draft.date>today)return fail("date");
  const kg=grams(draft.poidsSortiKg), crates=draft.nbCajousSortis;
  if(kg===null||!positiveCrates(crates))return fail("units");
  if(!money(draft.prixVenteKg)||!money(draft.deductionsDA)||!money(draft.montantBrutDA)||!money(draft.montantNetDA)||
     draft.montantBrutDA!==rounded((kg/1000)*draft.prixVenteKg)||draft.deductionsDA>draft.montantBrutDA||
     draft.montantNetDA!==rounded(draft.montantBrutDA-draft.deductionsDA))return fail("price");
  if(!exactText(draft.sourceEntryId)||entries.some(e=>!raw(e))||exits.some(e=>!raw(e)))return fail("lot");
  const allEntries=entries as Raw[],allExits=exits as Raw[];
  const selected=allEntries.filter(e=>e.id===draft.sourceEntryId);
  if(selected.length!==1)return fail("lot");
  const source=selected[0], code=draft.roomCode;
  if(!validEntryPhysical(source,today)||source.campaign!==draft.campaign||!inRoom(source,code))return fail("lot");
  if(draft.date < String(source.date))return fail("date");
  let leftKg=grams(source.poidsNetKg)!;
  let leftCrates=source.nbCajous as number;
  const balances=new Map<string,{crates:number;kg:number}>();
  const exitIds=new Map<string,number>();
  for(const x of allExits)if(exactText(x.id))exitIds.set(x.id,(exitIds.get(x.id)??0)+1);
  for(const x of allExits){
    const lots=exactText(x.sourceEntryId)?allEntries.filter(e=>e.id===x.sourceEntryId):[];
    const overlaps=(r:Raw)=>(r.campaign===draft.campaign||!validFrigoCampaign(r.campaign))&&potentiallyInRoom(r,code);
    const mightOverlap=x.sourceEntryId===draft.sourceEntryId||overlaps(x)||lots.some(overlaps);
    if(!mightOverlap)continue;
    if(!exactText(x.id)||exitIds.get(x.id)!==1||!exactText(x.sourceEntryId)||
       !validFrigoCampaign(x.campaign)||!isExplicitFrigoRoom(x.roomCode)||!inRoom(x,x.roomCode)||
       !validFrigoDate(x.date)||x.date>today||!positiveCrates(x.nbCajousSortis)||grams(x.poidsSortiKg)===null)return fail("history");
    if(lots.length!==1||!validEntryPhysical(lots[0],today)||lots[0].campaign!==x.campaign||
       !inRoom(lots[0],x.roomCode)||x.date<String(lots[0].date))return fail("history");
    const balance=balances.get(x.sourceEntryId)??{crates:lots[0].nbCajous as number,kg:grams(lots[0].poidsNetKg)!};
    balance.crates-=x.nbCajousSortis;balance.kg-=grams(x.poidsSortiKg)!;
    if(balance.crates<0||balance.kg<0)return fail("history");
    balances.set(x.sourceEntryId,balance);
    if(x.sourceEntryId!==draft.sourceEntryId)continue;
    if(x.campaign!==draft.campaign||!inRoom(x,code))return fail("history");
    leftCrates-=x.nbCajousSortis; leftKg-=grams(x.poidsSortiKg)!;
    if(leftKg<0||leftCrates<0)return fail("history");
  }
  if([...balances.values()].some(b=>(b.kg===0)!==(b.crates===0)))return fail("history");
  // The model doesn't represent loose fruit or empty reused crates. Never infer conversion.
  if((leftKg===0)!==(leftCrates===0))return fail("dimension");
  if(kg>leftKg||crates>leftCrates)return fail("insufficient");
  if((leftKg-kg===0)!==(leftCrates-crates===0))return fail("dimension");
  return {ok:true,remainingCrates:leftCrates-crates,remainingKg:(leftKg-kg)/1000};
}

// Entry edits/deletes cannot evade an unallocated exit by moving a lot to a different room.
export function frigoEntryHasExitRisk(entry: unknown, entries: readonly unknown[], exits: readonly unknown[]): boolean {
  if(!raw(entry)||!exactText(entry.id))return true;
  const allEntries=entries.filter(raw);
  return exits.some(value=>{
    if(!raw(value))return true;
    if(value.sourceEntryId===entry.id)return true;
    const source=exactText(value.sourceEntryId)?allEntries.filter(r=>r.id===value.sourceEntryId):[];
    // A concordant explicit link to a distinct lot does not constrain this entry.
    if(source.length===1&&isExplicitFrigoRoom(source[0].roomCode)&&inRoom(source[0],source[0].roomCode)&&
      source[0].campaign===value.campaign&&value.roomCode===source[0].roomCode&&inRoom(value,source[0].roomCode))return false;
    const overlaps=(r:Raw)=>{
      if(validFrigoCampaign(entry.campaign)&&validFrigoCampaign(r.campaign)&&entry.campaign!==r.campaign)return false;
      if(isExplicitFrigoRoom(entry.roomCode)&&inRoom(entry,entry.roomCode))return potentiallyInRoom(r,entry.roomCode);
      return ROOM_CODES.some(code=>potentiallyInRoom(entry,code)&&potentiallyInRoom(r,code));
    };
    return overlaps(value)||source.some(overlaps);
  });
}
