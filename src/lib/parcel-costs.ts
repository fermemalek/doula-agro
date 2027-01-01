import type { SupplierPurchase } from "@/lib/suppliers-store";
import type { FertilizerProduct } from "@/data/fertilizers";

/** Read-only calculation: a missing value is never a default measurement. */
export function explicitCostNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d+)?$/.test(raw)) return null;
  const n = Number(raw.replace(/[ \u00a0\u202f]/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}
const positive = (value: unknown): number | null => {
  const n = explicitCostNumber(value);
  return n !== null && n > 0 ? n : null;
};
const blank = (value: unknown) => value == null || (typeof value === "string" && value.trim() === "");
const normal = (value: unknown) => typeof value === "string" ? value.trim().toLocaleLowerCase("fr") : "";
type CostUnit = "kg" | "litres";
function unitOf(value: unknown): CostUnit | null {
  const u = normal(value);
  return u === "kg" ? "kg" : ["l", "litre", "litres"].includes(u) ? "litres" : null;
}

/** Current stock/catalog price is an estimate, not the historical price of a consumed lot.
 * Match exact product name AND unit; no fuzzy family matching or kg/L conversion. */
export function resolveProductUnitPrice(
  productName: string | undefined,
  suppliers: SupplierPurchase[],
  products: FertilizerProduct[],
  unit?: CostUnit,
): number {
  const name = normal(productName);
  if (!name || !unit) return 0;
  const matched = suppliers.filter(s => normal(s.productName) === name && s.unit === unit);
  const priced = matched.filter(s => positive(s.pricePerUnit) !== null && positive(s.quantity) !== null);
  const totalQty = priced.reduce((t,s) => t + (positive(s.quantity) ?? 0), 0);
  const totalValue = priced.reduce((t,s) => t + (positive(s.quantity) ?? 0) * (positive(s.pricePerUnit) ?? 0), 0);
  if (matched.length > 0) return priced.length === matched.length && totalQty > 0 && Number.isFinite(totalQty) && Number.isFinite(totalValue)
    ? Number((totalValue / totalQty).toFixed(2)) : 0;
  const catalogue = products.filter(p => normal(p.name) === name && p.unit === unit);
  return catalogue.length === 1 ? positive(catalogue[0].price) ?? 0 : 0;
}

/** Cost-only strict parser; does not change historic agronomic/stock parser.
 * No dose range averaging, catalogue fallback, 1 ha, 1000 L or 1 unit invented. */
export function explicitPhytoQuantity(
  dosage: unknown, volume: unknown, hectares: unknown,
): {quantity:number; unit:CostUnit} | null {
  if (typeof dosage !== "string") return null;
  const m = dosage.trim().toLowerCase().match(/^(\d+(?:[.,]\d+)?)\s*(kg|g|l|litre[s]?|ml|cc)\s*\/\s*(ha|hl|100\s*l(?:itre[s]?)?)$/);
  if (!m) return null;
  const dose=positive(m[1]),basis=m[3]==="ha"?positive(hectares):positive(volume);
  if (dose===null||basis===null) return null;
  const unit:CostUnit=m[2]==="kg"||m[2]==="g"?"kg":"litres";
  const conversion=["g","ml","cc"].includes(m[2])?1000:1;
  const q=dose/conversion*basis/(m[3]==="ha"?1:100);
  return q>0&&Number.isFinite(q)?{quantity:q,unit}:null;
}

export interface ParcelCostResult {
  /** Montant enregistré ou sous-total calculable; jamais une preuve de coût complet. */
  total:number;
  estimatedFromStock:boolean;
  incomplete:boolean;
}
function result(sum:number, estimatedFromStock:boolean, incomplete:boolean):ParcelCostResult {
  return Number.isFinite(sum) ? {total:Number(sum.toFixed(2)),estimatedFromStock,incomplete} :
    {total:0,estimatedFromStock:false,incomplete:true};
}
function finish(record:any,sum:number,usedStock:boolean,incomplete:boolean,active:number):ParcelCostResult {
  const saved=explicitCostNumber(record?.total);
  // Historical stored totals remain visible, even if underlying details are missing.
  // No automatic write or inference about how the amount was originally established.
  if(saved!==null)return result(saved,false,saved===0||incomplete||active===0||Math.abs(saved-sum)>0.01);
  return result(sum,usedStock,incomplete||active===0||!blank(record?.total));
}

export function computePulverisationRecordTotal(record:any,suppliers:SupplierPurchase[],products:FertilizerProduct[]):ParcelCostResult{
  const items=Array.isArray(record?.items)?record.items:[];
  const saved=explicitCostNumber(record?.total);
  let sum=0,usedStock=false,incomplete=false,active=0;
  for(const it of items){
    // Default name-only placeholders in the foliar form are not product applications.
    if(blank(it?.qty)&&blank(it?.price))continue;
    if(explicitCostNumber(it?.qty)===0&&blank(it?.price))continue;
    active++;
    const qty=positive(it?.qty),unit=unitOf(it?.unit);
    if(qty===null||!unit||!normal(it?.name)){incomplete=true;continue}
    const line=positive(it?.price);
    if(line!==null){sum+=qty*line;continue}
    if(!blank(it?.price)){incomplete=true;continue}
    const price=blank(record?.total)?resolveProductUnitPrice(it?.name,suppliers,products,unit):0;
    if(price>0){sum+=qty*price;usedStock=true}else incomplete=true;
  }
  return finish(record,sum,usedStock,incomplete,active);
}

export function computePhytosanitaireRecordTotal(record:any,suppliers:SupplierPurchase[],products:FertilizerProduct[]):ParcelCostResult{
  const items=Array.isArray(record?.products)?record.products:[];
  const saved=explicitCostNumber(record?.total);
  let sum=0,usedStock=false,incomplete=false,active=0;
  for(const it of items){
    if(blank(it?.product)&&blank(it?.price)&&blank(it?.dosage)&&blank(it?.volume))continue;
    active++;
    // In this legacy form, price is the TOTAL of a line, not a unit price.
    const line=positive(it?.price);
    if(line!==null){if(!normal(it?.product))incomplete=true;sum+=line;continue}
    if(!blank(it?.price)){incomplete=true;continue}
    const qty=explicitPhytoQuantity(it?.dosage,it?.volume,record?.hectares);
    const price=qty&&blank(record?.total)?resolveProductUnitPrice(it?.product,suppliers,products,qty.unit):0;
    if(qty&&price>0){sum+=qty.quantity*price;usedStock=true}else incomplete=true;
  }
  return finish(record,sum,usedStock,incomplete,active);
}

export function computeFertilisationRecordTotal(record:any,suppliers:SupplierPurchase[],products:FertilizerProduct[]):ParcelCostResult {
  const entries=Array.isArray(record?.entries)?record.entries:[];
  const ha=positive(record?.hectares),freq=positive(record?.frequency),saved=explicitCostNumber(record?.total);
  let perPass=0,usedStock=false,incomplete=ha===null||freq===null,active=0;
  for(const entry of entries){
    if(!Array.isArray(entry?.items)){incomplete=true;continue}
    for(const it of entry.items){
      active++;
      const dose=positive(it?.qty),unit=unitOf(it?.unit);
      if(dose===null||ha===null||freq===null||!unit||!normal(it?.name)){incomplete=true;continue}
      const line=positive(it?.price);
      if(line!==null){perPass+=dose*ha*line;continue}
      if(!blank(it?.price)){incomplete=true;continue}
    const price=blank(record?.total)?resolveProductUnitPrice(it?.name,suppliers,products,unit):0;
      if(price>0){perPass+=dose*ha*price;usedStock=true}else incomplete=true;
    }
  }
  // This remains the legacy weekly subtotal (not actual executed passages).
  return finish(record,perPass*(freq??0),usedStock,incomplete,active);
}
export function sumParcelCosts(values:ParcelCostResult[]):ParcelCostResult {
 return result(values.reduce((s,x)=>s+x.total,0),values.some(x=>x.estimatedFromStock),values.length===0||values.some(x=>x.incomplete));
}

/** Strict calendar date for cost reporting; no automatic allocation. */
export function validLegacyCostDate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if(!m)return false;
  const year=Number(m[1]),month=Number(m[2]),day=Number(m[3]);
  if(year<1900||year>9999||month<1||month>12||day<1)return false;
  return day<=new Date(Date.UTC(year,month,0)).getUTCDate();
}

/** Detail display only: do not generate historical totals, preparation or units. */
export function archivedFertigationAmounts(hectares: unknown, items: any[]) {
  const ha=positive(hectares);
  const rows=items.map(it=>{
    const dose=positive(it?.qty),unit=unitOf(it?.unit),price=positive(it?.price);
    const q=ha!==null&&dose!==null&&unit&&normal(it?.name)?ha*dose:null;
    return { quantity:q!==null&&Number.isFinite(q)?q:null, price, unit, solubility:positive(it?.solubility), time:positive(it?.time) };
  });
  const costsComplete=rows.length>0&&rows.every(r=>r.quantity!==null&&r.price!==null);
  const subtotal=rows.reduce((n,r)=>n+(r.quantity!==null&&r.price!==null?r.quantity*r.price:0),0);
  const preparationQualified=rows.length>0&&rows.every(r=>r.quantity!==null&&r.unit==='kg'&&r.solubility!==null&&r.time!==null);
  return {rows,subtotal:Number.isFinite(subtotal)?subtotal:0,costsComplete:costsComplete&&Number.isFinite(subtotal),preparationQualified};
}
