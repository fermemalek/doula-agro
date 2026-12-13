export interface FertigationDurationValidation {
  valid: boolean;
  totalMin: number;
  injectionMin: number;
  rinsingMin: number;
  wettingMin: number;
  errorFr?: string;
  errorAr?: string;
}

export interface BacDissolutionItemDetail {
  name: string;
  kg: number;
  solubilityGL: number | null;
  waterL: number | null;
}

export interface BacDissolutionSummary {
  totalKg: number;
  minWaterLiters: number | null;
  details: BacDissolutionItemDetail[];
}

export function parseDurationToMinutes(label: string): number {
  const s = (label || "").trim().toLowerCase();
  if (s === "1h") return 60;
  if (s === "1h30") return 90;
  if (s === "2h") return 120;
  if (s === "2h30") return 150;
  if (s === "3h") return 180;
  const match = s.match(/^(\d+)\s*h(?:\s*(\d+))?$/);
  if (match) {
    const hours = parseInt(match[1], 10);
    const mins = match[2] ? parseInt(match[2], 10) : 0;
    return hours * 60 + mins;
  }
  const num = parseFloat(s);
  if (Number.isFinite(num) && num > 0) return Math.round(num);
  return 90;
}

/**
 * Vérifie la cohérence des durées de fertigation :
 * mouillage + injection + rinçage doit être <= durée totale (soit injection + rinçage <= durée totale).
 * Aucune marge non documentée n'est ajoutée : seuls les nombres négatifs ou un dépassement du total sont bloqués.
 */
export function validateFertigationDurations(
  irrigationTime: string,
  injectionMin: number,
  rinsingMin: number
): FertigationDurationValidation {
  const totalMin = parseDurationToMinutes(irrigationTime);
  const inj = Number.isFinite(injectionMin) ? injectionMin : 0;
  const rins = Number.isFinite(rinsingMin) ? rinsingMin : 0;

  if (inj < 0 || rins < 0) {
    return {
      valid: false,
      totalMin,
      injectionMin: inj,
      rinsingMin: rins,
      wettingMin: 0,
      errorFr: "Les durées d'injection et de rinçage ne peuvent pas être négatives.",
      errorAr: "لا يمكن أن تكون مدة الحقن أو الشطف سالبة.",
    };
  }

  const rawWetting = totalMin - inj - rins;
  if (rawWetting < 0) {
    return {
      valid: false,
      totalMin,
      injectionMin: inj,
      rinsingMin: rins,
      wettingMin: rawWetting,
      errorFr: `Durées incohérentes : injection (${inj} min) + rinçage (${rins} min) = ${inj + rins} min dépasse la durée totale d'irrigation (${totalMin} min).`,
      errorAr: `مدد غير متناسقة: الحقن (${inj} د) + الشطف (${rins} د) = ${inj + rins} د يتجاوز المدة الإجمالية للري (${totalMin} د).`,
    };
  }

  return {
    valid: true,
    totalMin,
    injectionMin: inj,
    rinsingMin: rins,
    wettingMin: rawWetting,
  };
}

/**
 * Calcule le volume d'eau minimal théorique (en litres) pour dissoudre une masse donnée (en kg)
 * selon la solubilité catalogue (g/L) : V_min_théorique = (qtyKg * 1000) / solubilityGL.
 * Aucune marge de sécurité arbitraire n'est ajoutée.
 */
export function computeTheoreticalDissolutionWaterL(
  qtyKg: number,
  solubilityGL: number | null | undefined
): number | null {
  if (!Number.isFinite(qtyKg) || qtyKg <= 0) return null;
  if (solubilityGL === null || solubilityGL === undefined || !Number.isFinite(solubilityGL) || solubilityGL <= 0) {
    return null;
  }
  // Valeurs >= 5000 dans le catalogue représentent les acides/liquides déjà miscibles
  if (solubilityGL >= 5000) return null;
  return Math.round(((qtyKg * 1000) / solubilityGL) * 10) / 10;
}

/**
 * Calcule le besoin en eau théorique minimal par bac à partir des doses/ha saisies et de la surface totale ciblée (ha).
 */
export function computeBacTheoreticalWaterSummary(
  items: Array<{ name?: string; qty?: string | number; unit?: string; solubility?: number }>,
  totalHa: number
): BacDissolutionSummary {
  const effectiveHa = Number.isFinite(totalHa) && totalHa > 0 ? totalHa : 1;
  let totalKg = 0;
  let totalWater = 0;
  let hasWaterCalc = false;
  const details: BacDissolutionItemDetail[] = [];

  for (const item of items) {
    const rawQty = typeof item.qty === "number" ? item.qty : parseFloat(String(item.qty || "").replace(",", "."));
    if (!Number.isFinite(rawQty) || rawQty <= 0) continue;
    const isLiquid = (item.unit || "").toLowerCase().startsWith("l");
    const kg = Math.round(rawQty * effectiveHa * 100) / 100;
    if (!isLiquid) {
      totalKg += kg;
    }
    const sol = typeof item.solubility === "number" ? item.solubility : null;
    const waterL = isLiquid ? null : computeTheoreticalDissolutionWaterL(kg, sol);
    if (waterL !== null) {
      totalWater += waterL;
      hasWaterCalc = true;
    }
    details.push({
      name: item.name || "",
      kg,
      solubilityGL: sol,
      waterL,
    });
  }

  return {
    totalKg: Math.round(totalKg * 100) / 100,
    minWaterLiters: hasWaterCalc ? Math.round(totalWater * 10) / 10 : null,
    details,
  };
}

export {
  FARM_TIME_WINDOWS,
  HYDRAULIC_SECTORS,
  PHYSICAL_TANKS,
  validateSlotAgainstFarmWindows,
  generateNightClearWaterSchedule,
  optimizeWeeklyFertigationSchedule,
} from "./fertigation-scheduler";
