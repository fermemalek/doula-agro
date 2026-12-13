/**
 * Moteur d'optimisation hydraulique et de fertigation — Ferme Doula Agro
 *
 * Principes fondamentaux :
 * 1. La prescription de l'ingénieur est sacrée : aucune dose ni fréquence prescrite
 *    n'est jamais modifiée ou inventée pour faciliter le calcul.
 * 2. Contraintes absolues (dures — jamais violées) :
 *    - 1 seul secteur hydraulique actif à la fois (aucun chevauchement).
 *    - Ordre journalier : P5 -> P6 -> P7-P8 -> P1-P2 (Oliviers S1) -> P3-P4 (Oliviers S2).
 *    - Fenêtre électrique interdite : 17 h 00 – 21 h 00 (zéro irrigation/fertigation).
 *    - Remplissage bassin : 03 h 00 – 04 h 00 (arrêt station).
 *    - 1 seul programme d'engrais par jour et par secteur.
 *    - Jamais le même bac deux jours consécutifs sur un même secteur (Dimanche -> Lundi inclus).
 * 3. Préférences d'organisation (souples — relâchées par paliers si programme chargé) :
 *    - Palier 1 (idéal) : <= 4 passages/jour ET Vendredi repos fertigation.
 *    - Palier 2 (chargé) : autorise exceptionnellement la fertigation le Vendredi (<= 4 passages/jour).
 *    - Palier 3 (très chargé) : autorise exceptionnellement le Vendredi ET jusqu'à 5 passages sur une journée
 *      (en privilégiant le Samedi, fin <= 17 h 00) afin d'équilibrer le programme et minimiser les B -> B.
 */

export type HydraulicSectorId = "P5" | "P6" | "P7-P8" | "P1-P2" | "P3-P4";
export type PhysicalTankId = "A" | "B" | "C" | "D";

export interface HydraulicSectorConfig {
  id: HydraulicSectorId;
  label: string;
  labelAr: string;
  parcelIds: string[];
  priorityOrder: number; // 1..5 (Oliviers toujours en dernier : 4 et 5)
  isOlive: boolean;
}

export const HYDRAULIC_SECTORS: readonly HydraulicSectorConfig[] = [
  {
    id: "P5",
    label: "P5 Nablara",
    labelAr: "P5 نابلارا",
    parcelIds: ["nablara"],
    priorityOrder: 1,
    isOlive: false,
  },
  {
    id: "P6",
    label: "P6 Redix 25",
    labelAr: "P6 ريديكس 25",
    parcelIds: ["redix25"],
    priorityOrder: 2,
    isOlive: false,
  },
  {
    id: "P7-P8",
    label: "P7–P8 Pommier",
    labelAr: "P7–P8 تفاح",
    parcelIds: ["pommier1", "pommier2"],
    priorityOrder: 3,
    isOlive: false,
  },
  {
    id: "P1-P2",
    label: "P1–P2 Olivier",
    labelAr: "P1–P2 زيتون",
    parcelIds: ["olivier1", "olivier2"],
    priorityOrder: 4,
    isOlive: true,
  },
  {
    id: "P3-P4",
    label: "P3–P4 Olivier",
    labelAr: "P3–P4 زيتون",
    parcelIds: ["olivier3", "olivier4"],
    priorityOrder: 5,
    isOlive: true,
  },
] as const;

export interface PhysicalTankSpec {
  id: PhysicalTankId;
  name: string;
  contents: string;
  slowDissolution: boolean;
}

export const PHYSICAL_TANKS: Record<PhysicalTankId, PhysicalTankSpec> = {
  A: {
    id: "A",
    name: "Bac A",
    contents: "Nitrate de calcium",
    slowDissolution: false,
  },
  B: {
    id: "B",
    name: "Bac B",
    contents: "Nitrates, sulfates de potassium, magnésium et urée",
    slowDissolution: true,
  },
  C: {
    id: "C",
    name: "Bac C",
    contents: "Fer, engrais organique, acides humique et fulvique",
    slowDissolution: false,
  },
  D: {
    id: "D",
    name: "Bac D",
    contents: "Acides citrique, nitrique, phosphorique et ascorbique",
    slowDissolution: false,
  },
};

export const FARM_TIME_WINDOWS = {
  /** Eau claire nocturne : 21 h 00 – 03 h 00 (360 min = 5 × 72 min) */
  NIGHT_CLEAR_WATER_START_MIN: 21 * 60, // 1260
  NIGHT_CLEAR_WATER_END_MIN: 3 * 60, // 180 (lendemain)
  NIGHT_SECTOR_DURATION_MIN: 72, // 1 h 12 par secteur

  /** Remplissage bassin : 03 h 00 – 04 h 00 */
  BASIN_REFILL_START_MIN: 3 * 60, // 180
  BASIN_REFILL_END_MIN: 4 * 60, // 240

  /** Fertigation diurne : démarrage 04 h 00, fenêtre préférée jusqu'à 11 h 12, prolongation jusqu'à 17 h 00 */
  FERTIGATION_START_MIN: 4 * 60, // 240
  FERTIGATION_PREFERRED_END_MIN: 11 * 60 + 12, // 672
  FERTIGATION_MAX_END_MIN: 17 * 60, // 1020

  /** Zone électrique strictement interdite : 17 h 00 – 21 h 00 */
  FORBIDDEN_PEAK_START_MIN: 17 * 60, // 1020
  FORBIDDEN_PEAK_END_MIN: 21 * 60, // 1260

  /** Séquence standard de fertigation : 58 min eau claire + 45 min injection + 5 min rinçage = 108 min (1 h 48) */
  REFERENCE_TOTAL_IRRIGATION_MIN: 180, // 3 h 00 (72 min nuit + 108 min jour)
  DEFAULT_CLEAR_WATER_COMPLEMENT_MIN: 58,
  DEFAULT_INJECTION_MIN: 45,
  DEFAULT_RINSE_MIN: 5,
  DEFAULT_SLOT_DURATION_MIN: 108, // 1 h 48
  BAC_B_MIN_PREP_MIN: 60, // 1 h 00 (couvert par 5 min rinçage + 58 min eau claire = 63 min)
} as const;

export const WEEK_DAYS_FR = [
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
  "Dimanche",
] as const;

export type WeekDayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Lundi ... 4 = Vendredi, 5 = Samedi, 6 = Dimanche

export interface SectorWeeklyPrescription {
  sectorId: HydraulicSectorId;
  /** Fréquences hebdomadaires prescrites par l'ingénieur — jamais modifiées par le planificateur */
  counts: Partial<Record<PhysicalTankId, number>>;
  /** Durée personnalisée d'un passage diurne en minutes (défaut : 108 min = 58 + 45 + 5) */
  clearWaterMin?: number;
  injectionMin?: number;
  rinseMin?: number;
}

export interface OptimizerOptions {
  /** Heure de début de la fertigation en minutes depuis minuit (défaut : 240 = 04 h 00) */
  startMin?: number;
  /** Insérer une pause confort (ex. 60 min) entre deux Bac B sur une journée légère (<= 2 passages) */
  comfortPauseOnLightBBMin?: number;
  /** Jour préféré si un 5e créneau est nécessaire (défaut : 5 = Samedi) */
  preferredFiveSlotDay?: WeekDayIndex;
}

export interface NightClearWaterSlot {
  sectorId: HydraulicSectorId;
  sectorLabel: string;
  startTime: string;
  endTime: string;
  durationMin: number;
}

export interface FertigationSlotDetail {
  sectorId: HydraulicSectorId;
  sectorLabel: string;
  tank: PhysicalTankId;
  startMin: number;
  endMin: number;
  startTime: string;
  endTime: string;
  clearWaterRange: string;
  injectionRange: string;
  rinseRange: string;
  clearWaterMin: number;
  injectionMin: number;
  rinseMin: number;
  /** Pause de préparation insérée avant ce créneau (en minutes), le cas échéant */
  prepPauseBeforeMin?: number;
  prepPauseRange?: string;
}

export interface DayFertigationSchedule {
  dayIndex: WeekDayIndex;
  dayName: string;
  slots: FertigationSlotDetail[];
  startTime: string | null;
  endTime: string | null;
  totalMinutes: number;
  bacOrder: string;
  consecutiveBBCount: number;
  usesFridayException: boolean;
  usesFiveSlotsException: boolean;
}

export interface WeeklyFertigationPlan {
  feasible: boolean;
  errorFr?: string;
  tierUsed: 1 | 2 | 3;
  relaxationNotes: string[];
  days: DayFertigationSchedule[];
  nightClearWater: NightClearWaterSlot[];
  summary: {
    totalPassages: number;
    totalFertigationMinutes: number;
    totalConsecutiveBB: number;
    maxSlotsInAnyDay: number;
    fridayPassages: number;
    perSectorCounts: Record<HydraulicSectorId, Record<PhysicalTankId, number>>;
  };
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Vérifie qu'un créneau horaire respecte les fenêtres électriques et le remplissage bassin.
 */
export function validateSlotAgainstFarmWindows(
  startMin: number,
  durationMin: number
): { valid: boolean; reasonFr?: string; reasonAr?: string } {
  if (!Number.isFinite(startMin) || !Number.isFinite(durationMin) || durationMin <= 0) {
    return {
      valid: false,
      reasonFr: "Horaire ou durée invalide.",
      reasonAr: "التوقيت أو المدة غير صالحة.",
    };
  }
  const endMin = startMin + durationMin;

  // Vérification zone électrique interdite 17 h 00 – 21 h 00
  if (
    startMin < FARM_TIME_WINDOWS.FORBIDDEN_PEAK_END_MIN &&
    endMin > FARM_TIME_WINDOWS.FORBIDDEN_PEAK_START_MIN
  ) {
    return {
      valid: false,
      reasonFr: `Créneau ${formatMinutesToHHMM(startMin)}–${formatMinutesToHHMM(endMin)} interdit : chevauche la pointe électrique (17:00–21:00).`,
      reasonAr: `الفترة ${formatMinutesToHHMM(startMin)}–${formatMinutesToHHMM(endMin)} ممنوعة: تتداخل مع ذروة الكهرباء (17:00–21:00).`,
    };
  }

  // Vérification arrêt station & remplissage bassin 03 h 00 – 04 h 00
  if (
    startMin < FARM_TIME_WINDOWS.BASIN_REFILL_END_MIN &&
    endMin > FARM_TIME_WINDOWS.BASIN_REFILL_START_MIN
  ) {
    return {
      valid: false,
      reasonFr: `Créneau ${formatMinutesToHHMM(startMin)}–${formatMinutesToHHMM(endMin)} interdit : chevauche le remplissage du bassin (03:00–04:00).`,
      reasonAr: `الفترة ${formatMinutesToHHMM(startMin)}–${formatMinutesToHHMM(endMin)} ممنوعة: تتداخل مع ملء الحوض (03:00–04:00).`,
    };
  }

  return { valid: true };
}

/**
 * Génère le planning fixe d'irrigation nocturne à l'eau claire (21 h 00 – 03 h 00, 1 h 12 / secteur).
 */
export function generateNightClearWaterSchedule(): NightClearWaterSlot[] {
  let cursor = FARM_TIME_WINDOWS.NIGHT_CLEAR_WATER_START_MIN;
  return HYDRAULIC_SECTORS.map((sector) => {
    const start = cursor;
    const end = cursor + FARM_TIME_WINDOWS.NIGHT_SECTOR_DURATION_MIN;
    cursor = end;
    return {
      sectorId: sector.id,
      sectorLabel: sector.label,
      startTime: formatMinutesToHHMM(start),
      endTime: formatMinutesToHHMM(end),
      durationMin: FARM_TIME_WINDOWS.NIGHT_SECTOR_DURATION_MIN,
    };
  });
}

type GridMatrix = Record<HydraulicSectorId, (PhysicalTankId | null)[]>;

function countConsecutiveBBInDay(grid: GridMatrix, day: number): number {
  let prevTank: PhysicalTankId | null = null;
  let bb = 0;
  for (const sector of HYDRAULIC_SECTORS) {
    const tank = grid[sector.id][day];
    if (!tank) continue;
    if (tank === "B" && prevTank === "B") bb++;
    prevTank = tank;
  }
  return bb;
}

function hasTripleBInDay(grid: GridMatrix, day: number): boolean {
  let streak = 0;
  for (const sector of HYDRAULIC_SECTORS) {
    const tank = grid[sector.id][day];
    if (!tank) continue;
    if (tank === "B") {
      streak++;
      if (streak >= 3) return true;
    } else {
      streak = 0;
    }
  }
  return false;
}

/**
 * Recherche par backtracking avec scoring pour trouver le meilleur planning respectant
 * 100 % des fréquences prescrites et toutes les contraintes absolues.
 */
function solveWeeklyGrid(
  prescriptions: SectorWeeklyPrescription[],
  allowFriday: boolean,
  maxSlotsNormalDay: number,
  allowOneFiveSlotDay: boolean,
  preferredFiveSlotDay: WeekDayIndex
): GridMatrix | null {
  const sectorMap = new Map<HydraulicSectorId, SectorWeeklyPrescription>();
  for (const p of prescriptions) sectorMap.set(p.sectorId, p);

  // Construire la liste des affectations à placer : (sectorId, tank)
  // On place d'abord tous les Bac B (les plus contraints), puis A, C, D.
  interface Task {
    sectorId: HydraulicSectorId;
    tank: PhysicalTankId;
  }
  const tasks: Task[] = [];
  const tankOrder: PhysicalTankId[] = ["B", "A", "C", "D"];
  for (const tank of tankOrder) {
    for (const sector of HYDRAULIC_SECTORS) {
      const presc = sectorMap.get(sector.id);
      const count = presc?.counts[tank] ?? 0;
      for (let i = 0; i < count; i++) {
        tasks.push({ sectorId: sector.id, tank });
      }
    }
  }

  // Vérification préliminaire : impossible si un secteur a > 7 passages/semaine
  for (const sector of HYDRAULIC_SECTORS) {
    const presc = sectorMap.get(sector.id);
    const totalSector =
      (presc?.counts.A ?? 0) +
      (presc?.counts.B ?? 0) +
      (presc?.counts.C ?? 0) +
      (presc?.counts.D ?? 0);
    if (totalSector > 7) return null;
    // Impossible d'éviter 2 jours consécutifs identiques si un même bac est prescrit > 3 fois sur 7 jours
    for (const t of tankOrder) {
      if ((presc?.counts[t] ?? 0) > 3) return null;
    }
  }

  const grid: GridMatrix = {
    P5: Array(7).fill(null),
    P6: Array(7).fill(null),
    "P7-P8": Array(7).fill(null),
    "P1-P2": Array(7).fill(null),
    "P3-P4": Array(7).fill(null),
  };
  const dayCounts = [0, 0, 0, 0, 0, 0, 0];
  const dayBCounts = [0, 0, 0, 0, 0, 0, 0];

  let bestGrid: GridMatrix | null = null;
  let bestScore = Infinity;
  let nodesVisited = 0;
  const MAX_NODES = 80000;

  function cloneGrid(): GridMatrix {
    return {
      P5: [...grid.P5],
      P6: [...grid.P6],
      "P7-P8": [...grid["P7-P8"]],
      "P1-P2": [...grid["P1-P2"]],
      "P3-P4": [...grid["P3-P4"]],
    };
  }

  function evaluateGrid(): number {
    let totalBB = 0;
    let tripleB = 0;
    let fiveSlotDays = 0;
    let fiveSlotNotPreferred = 0;
    let fridayLoad = dayCounts[4];

    for (let d = 0; d < 7; d++) {
      totalBB += countConsecutiveBBInDay(grid, d);
      if (hasTripleBInDay(grid, d)) tripleB++;
      if (dayCounts[d] > maxSlotsNormalDay) {
        fiveSlotDays++;
        if (d !== preferredFiveSlotDay) fiveSlotNotPreferred++;
      }
    }

    // Score : zéro B->B->B prioritaire, puis minimiser B->B, puis 5 créneaux sur Samedi, puis Vendredi léger
    return (
      tripleB * 10000 +
      totalBB * 100 +
      fiveSlotDays * 20 +
      fiveSlotNotPreferred * 10 +
      fridayLoad * 2
    );
  }

  function canPlace(sectorId: HydraulicSectorId, tank: PhysicalTankId, day: number): boolean {
    if (!allowFriday && day === 4) return false;
    if (grid[sectorId][day] !== null) return false;

    // Pas le même bac sur deux jours consécutifs (y compris Dimanche 6 -> Lundi 0)
    const prevDay = (day + 6) % 7;
    const nextDay = (day + 1) % 7;
    if (grid[sectorId][prevDay] === tank || grid[sectorId][nextDay] === tank) {
      return false;
    }

    // Plafond journalier
    const currentDayLoad = dayCounts[day];
    if (currentDayLoad >= maxSlotsNormalDay) {
      if (!allowOneFiveSlotDay || currentDayLoad >= 5) return false;
      // Autoriser au plus 1 journée à 5 créneaux
      let alreadyHasFive = false;
      for (let d = 0; d < 7; d++) {
        if (d !== day && dayCounts[d] > maxSlotsNormalDay) {
          alreadyHasFive = true;
          break;
        }
      }
      if (alreadyHasFive) return false;
    }

    // Limiter les Bac B par jour (max 2 sur journée <= 4 créneaux, max 3 sur journée à 5 créneaux) pour éliminer B -> B -> B
    if (tank === "B") {
      const isFiveSlotCandidate = allowOneFiveSlotDay && day === preferredFiveSlotDay;
      const maxBForDay = isFiveSlotCandidate ? 3 : 2;
      if (dayBCounts[day] >= maxBForDay) return false;
      // Sur la journée à 5 créneaux, les 3 Bac B doivent occuper les secteurs pairs (P5, P7-P8, P3-P4) pour garantir B -> X -> B -> X -> B
      if (isFiveSlotCandidate && (sectorId === "P6" || sectorId === "P1-P2")) return false;
    }

    return true;
  }

  function backtrack(idx: number): void {
    if (nodesVisited >= MAX_NODES) return;
    nodesVisited++;

    if (idx === tasks.length) {
      const score = evaluateGrid();
      if (score < bestScore) {
        bestScore = score;
        bestGrid = cloneGrid();
      }
      return;
    }

    const task = tasks[idx];
    // Ordre des jours : éviter symétries pour un même (sectorId, tank)
    let startDay = 0;
    if (idx > 0 && tasks[idx - 1].sectorId === task.sectorId && tasks[idx - 1].tank === task.tank) {
      // Trouver le dernier jour placé pour ce même (sectorId, tank)
      for (let d = 6; d >= 0; d--) {
        if (grid[task.sectorId][d] === task.tank) {
          startDay = d + 2; // +2 car jour consécutif interdit
          break;
        }
      }
    }

    for (let d = startDay; d < 7; d++) {
      if (!canPlace(task.sectorId, task.tank, d)) continue;
      grid[task.sectorId][d] = task.tank;
      dayCounts[d]++;
      if (task.tank === "B") dayBCounts[d]++;
      backtrack(idx + 1);
      grid[task.sectorId][d] = null;
      dayCounts[d]--;
      if (task.tank === "B") dayBCounts[d]--;
      if (bestScore === 0) return; // Solution parfaite trouvée
    }
  }

  backtrack(0);
  return bestGrid;
}

/**
 * Optimise le planning hebdomadaire de fertigation pour la ferme Doula Agro
 * sans jamais modifier les doses ni les fréquences prescrites par l'ingénieur.
 */
export function optimizeWeeklyFertigationSchedule(
  prescriptions: SectorWeeklyPrescription[],
  options: OptimizerOptions = {}
): WeeklyFertigationPlan {
  const startMin = options.startMin ?? FARM_TIME_WINDOWS.FERTIGATION_START_MIN;
  const comfortPauseOnLightBBMin = options.comfortPauseOnLightBBMin ?? 60;
  const preferredFiveSlotDay: WeekDayIndex = options.preferredFiveSlotDay ?? 5; // Samedi

  const nightClearWater = generateNightClearWaterSchedule();
  const sectorMap = new Map<HydraulicSectorId, SectorWeeklyPrescription>();
  for (const p of prescriptions) sectorMap.set(p.sectorId, p);

  // Palier 1 : <= 4 créneaux/jour ET Vendredi repos
  let tierUsed: 1 | 2 | 3 = 1;
  const relaxationNotes: string[] = [];
  let solvedGrid = solveWeeklyGrid(prescriptions, false, 4, false, preferredFiveSlotDay);

  // Palier 2 : autoriser Vendredi (<= 4 créneaux/jour)
  if (!solvedGrid) {
    tierUsed = 2;
    solvedGrid = solveWeeklyGrid(prescriptions, true, 4, false, preferredFiveSlotDay);
    if (solvedGrid) {
      relaxationNotes.push(
        "Programme chargé : fertigation exceptionnellement autorisée le Vendredi pour respecter intégralement les fréquences prescrites."
      );
    }
  }

  // Palier 3 : autoriser Vendredi ET 5 créneaux sur 1 journée (Samedi privilégié)
  if (!solvedGrid) {
    tierUsed = 3;
    solvedGrid = solveWeeklyGrid(prescriptions, true, 4, true, preferredFiveSlotDay);
    if (solvedGrid) {
      relaxationNotes.push(
        "Programme très chargé : fertigation autorisée le Vendredi et 5 créneaux autorisés sur une journée (fin <= 13 h 00, bien avant 17 h 00) pour respecter les fréquences sans modifier les doses."
      );
    }
  }

  const emptyCounts = (): Record<PhysicalTankId, number> => ({ A: 0, B: 0, C: 0, D: 0 });
  const perSectorCounts: Record<HydraulicSectorId, Record<PhysicalTankId, number>> = {
    P5: emptyCounts(),
    P6: emptyCounts(),
    "P7-P8": emptyCounts(),
    "P1-P2": emptyCounts(),
    "P3-P4": emptyCounts(),
  };

  if (!solvedGrid) {
    return {
      feasible: false,
      errorFr:
        "Impossible de générer un planning conforme aux contraintes absolues (1 secteur à la fois, pas de répétition consécutive d'un même bac, fenêtre électrique 17:00–21:00) sans modifier les fréquences prescrites.",
      tierUsed,
      relaxationNotes,
      days: WEEK_DAYS_FR.map((dayName, i) => ({
        dayIndex: i as WeekDayIndex,
        dayName,
        slots: [],
        startTime: null,
        endTime: null,
        totalMinutes: 0,
        bacOrder: "—",
        consecutiveBBCount: 0,
        usesFridayException: false,
        usesFiveSlotsException: false,
      })),
      nightClearWater,
      summary: {
        totalPassages: 0,
        totalFertigationMinutes: 0,
        totalConsecutiveBB: 0,
        maxSlotsInAnyDay: 0,
        fridayPassages: 0,
        perSectorCounts,
      },
    };
  }

  // Construire les créneaux horaires exacts jour par jour (démarrage 04 h 00)
  const days: DayFertigationSchedule[] = [];
  let totalPassages = 0;
  let totalFertigationMinutes = 0;
  let totalConsecutiveBB = 0;
  let maxSlotsInAnyDay = 0;
  let fridayPassages = 0;

  for (let d = 0; d < 7; d++) {
    const dayIdx = d as WeekDayIndex;
    const rawDayItems: Array<{ sector: HydraulicSectorConfig; tank: PhysicalTankId }> = [];
    for (const sector of HYDRAULIC_SECTORS) {
      const tank = solvedGrid[sector.id][d];
      if (tank) {
        rawDayItems.push({ sector, tank });
        perSectorCounts[sector.id][tank]++;
      }
    }

    let cursor = startMin;
    const slots: FertigationSlotDetail[] = [];
    let prevTank: PhysicalTankId | null = null;
    let consecutiveBB = 0;

    for (const item of rawDayItems) {
      const presc = sectorMap.get(item.sector.id);
      const cwMin = presc?.clearWaterMin ?? FARM_TIME_WINDOWS.DEFAULT_CLEAR_WATER_COMPLEMENT_MIN;
      const injMin = presc?.injectionMin ?? FARM_TIME_WINDOWS.DEFAULT_INJECTION_MIN;
      const rinseMin = presc?.rinseMin ?? FARM_TIME_WINDOWS.DEFAULT_RINSE_MIN;
      const slotDur = cwMin + injMin + rinseMin;

      let prepPauseBeforeMin: number | undefined;
      let prepPauseRange: string | undefined;

      if (item.tank === "B" && prevTank === "B") {
        consecutiveBB++;
        // Sur une journée légère (<= 2 passages), on peut insérer la pause confort de préparation (ex. 1 h le Dimanche)
        if (comfortPauseOnLightBBMin > 0 && rawDayItems.length <= 2) {
          const pauseStart = cursor;
          const pauseEnd = cursor + comfortPauseOnLightBBMin;
          if (pauseEnd + slotDur <= FARM_TIME_WINDOWS.FERTIGATION_MAX_END_MIN) {
            prepPauseBeforeMin = comfortPauseOnLightBBMin;
            prepPauseRange = `${formatMinutesToHHMM(pauseStart)}–${formatMinutesToHHMM(pauseEnd)}`;
            cursor = pauseEnd;
          }
        }
      }

      const slotStart = cursor;
      const cwEnd = slotStart + cwMin;
      const injEnd = cwEnd + injMin;
      const slotEnd = injEnd + rinseMin;

      // Vérification fenêtre électrique 17:00–21:00
      const winCheck = validateSlotAgainstFarmWindows(slotStart, slotDur);
      if (!winCheck.valid) {
        return {
          feasible: false,
          errorFr: `${WEEK_DAYS_FR[d]} (${item.sector.label}) : ${winCheck.reasonFr}`,
          tierUsed,
          relaxationNotes,
          days: [],
          nightClearWater,
          summary: {
            totalPassages: 0,
            totalFertigationMinutes: 0,
            totalConsecutiveBB: 0,
            maxSlotsInAnyDay: 0,
            fridayPassages: 0,
            perSectorCounts,
          },
        };
      }

      slots.push({
        sectorId: item.sector.id,
        sectorLabel: item.sector.label,
        tank: item.tank,
        startMin: slotStart,
        endMin: slotEnd,
        startTime: formatMinutesToHHMM(slotStart),
        endTime: formatMinutesToHHMM(slotEnd),
        clearWaterRange: `${formatMinutesToHHMM(slotStart)}–${formatMinutesToHHMM(cwEnd)}`,
        injectionRange: `${formatMinutesToHHMM(cwEnd)}–${formatMinutesToHHMM(injEnd)}`,
        rinseRange: `${formatMinutesToHHMM(injEnd)}–${formatMinutesToHHMM(slotEnd)}`,
        clearWaterMin: cwMin,
        injectionMin: injMin,
        rinseMin,
        prepPauseBeforeMin,
        prepPauseRange,
      });

      cursor = slotEnd;
      totalFertigationMinutes += slotDur;
      prevTank = item.tank;
    }

    totalPassages += slots.length;
    totalConsecutiveBB += consecutiveBB;
    if (slots.length > maxSlotsInAnyDay) maxSlotsInAnyDay = slots.length;
    if (d === 4) fridayPassages = slots.length;

    days.push({
      dayIndex: dayIdx,
      dayName: WEEK_DAYS_FR[d],
      slots,
      startTime: slots.length > 0 ? slots[0].startTime : null,
      endTime: slots.length > 0 ? slots[slots.length - 1].endTime : null,
      totalMinutes: slots.length > 0 ? slots[slots.length - 1].endMin - slots[0].startMin : 0,
      bacOrder: slots.length > 0 ? slots.map((s) => s.tank).join(" → ") : "—",
      consecutiveBBCount: consecutiveBB,
      usesFridayException: d === 4 && slots.length > 0,
      usesFiveSlotsException: slots.length > 4,
    });
  }

  return {
    feasible: true,
    tierUsed,
    relaxationNotes,
    days,
    nightClearWater,
    summary: {
      totalPassages,
      totalFertigationMinutes,
      totalConsecutiveBB,
      maxSlotsInAnyDay,
      fridayPassages,
      perSectorCounts,
    },
  };
}
