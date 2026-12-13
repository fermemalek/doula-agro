import { describe, it, expect } from "vitest";
import {
  FARM_TIME_WINDOWS,
  HYDRAULIC_SECTORS,
  generateNightClearWaterSchedule,
  optimizeWeeklyFertigationSchedule,
  validateSlotAgainstFarmWindows,
  type SectorWeeklyPrescription,
} from "@/lib/fertigation-scheduler";

describe("Moteur d'optimisation hydraulique & fertigation — Ferme Doula Agro", () => {
  it("génère le planning nocturne d'eau claire 21:00–03:00 (1h12/secteur, Oliviers en dernier)", () => {
    const night = generateNightClearWaterSchedule();
    expect(night).toHaveLength(5);
    expect(night[0]).toMatchObject({ sectorId: "P5", startTime: "21:00", endTime: "22:12", durationMin: 72 });
    expect(night[1]).toMatchObject({ sectorId: "P6", startTime: "22:12", endTime: "23:24", durationMin: 72 });
    expect(night[2]).toMatchObject({ sectorId: "P7-P8", startTime: "23:24", endTime: "00:36", durationMin: 72 });
    expect(night[3]).toMatchObject({ sectorId: "P1-P2", startTime: "00:36", endTime: "01:48", durationMin: 72 });
    expect(night[4]).toMatchObject({ sectorId: "P3-P4", startTime: "01:48", endTime: "03:00", durationMin: 72 });
  });

  it("bloque strictement la pointe électrique (17:00–21:00) et le remplissage bassin (03:00–04:00)", () => {
    // 17:00–18:48 interdit
    expect(validateSlotAgainstFarmWindows(17 * 60, 108).valid).toBe(false);
    // 16:00–17:48 chevauche 17:00 -> interdit
    expect(validateSlotAgainstFarmWindows(16 * 60, 108).valid).toBe(false);
    // 03:15–04:00 chevauche remplissage bassin -> interdit
    expect(validateSlotAgainstFarmWindows(3 * 60 + 15, 45).valid).toBe(false);
    // 04:00–05:48 autorisé
    expect(validateSlotAgainstFarmWindows(4 * 60, 108).valid).toBe(true);
    // 11:12–13:00 autorisé
    expect(validateSlotAgainstFarmWindows(11 * 60 + 12, 108).valid).toBe(true);
  });

  it("Palier 1 (programme léger) : respecte <= 4 créneaux/jour ET Vendredi repos", () => {
    const lightPrescriptions: SectorWeeklyPrescription[] = [
      { sectorId: "P5", counts: { B: 2, A: 1 } },
      { sectorId: "P6", counts: { B: 2, C: 1 } },
      { sectorId: "P7-P8", counts: { B: 2, A: 1 } },
      { sectorId: "P1-P2", counts: { B: 1, C: 1 } },
      { sectorId: "P3-P4", counts: { B: 1, A: 1 } },
    ];

    const plan = optimizeWeeklyFertigationSchedule(lightPrescriptions);
    expect(plan.feasible).toBe(true);
    expect(plan.tierUsed).toBe(1);
    expect(plan.summary.fridayPassages).toBe(0);
    expect(plan.summary.maxSlotsInAnyDay).toBeLessThanOrEqual(4);
    expect(plan.summary.totalPassages).toBe(13);
  });

  it("Simulation complète 25 passages (3B·1A·1C sur les 5 secteurs) : respecte 100% des fréquences et contraintes absolues", () => {
    const fullPrescriptions: SectorWeeklyPrescription[] = HYDRAULIC_SECTORS.map((s) => ({
      sectorId: s.id,
      counts: { B: 3, A: 1, C: 1 },
    }));

    const plan = optimizeWeeklyFertigationSchedule(fullPrescriptions);
    expect(plan.feasible).toBe(true);
    expect(plan.summary.totalPassages).toBe(25);
    expect(plan.summary.totalFertigationMinutes).toBe(25 * 108); // 45 heures exactement

    // 1. Aucune fréquence prescrite n'a été modifiée
    for (const s of HYDRAULIC_SECTORS) {
      expect(plan.summary.perSectorCounts[s.id]).toEqual({ A: 1, B: 3, C: 1, D: 0 });
    }

    // 2. Vérification jour par jour : démarrage 04:00, 1 seul secteur à la fois, Oliviers en dernier, fin < 17:00
    const priorityMap = new Map(HYDRAULIC_SECTORS.map((s) => [s.id, s.priorityOrder]));
    for (const day of plan.days) {
      if (day.slots.length === 0) continue;
      expect(day.startTime).toBe("04:00");
      for (let i = 0; i < day.slots.length; i++) {
        const slot = day.slots[i];
        expect(slot.clearWaterMin).toBe(58);
        expect(slot.injectionMin).toBe(45);
        expect(slot.rinseMin).toBe(5);
        expect(slot.endMin).toBeLessThanOrEqual(FARM_TIME_WINDOWS.FORBIDDEN_PEAK_START_MIN);

        if (i > 0) {
          const prev = day.slots[i - 1];
          // Aucun chevauchement hydraulique
          expect(slot.startMin).toBeGreaterThanOrEqual(prev.endMin);
          // Ordre de priorité respecté (Oliviers toujours en dernier)
          expect(priorityMap.get(slot.sectorId)!).toBeGreaterThan(priorityMap.get(prev.sectorId)!);
        }
      }
      // Zéro B -> B -> B
      expect(day.bacOrder).not.toContain("B → B → B");
    }

    // 3. Jamais le même bac deux jours consécutifs sur un même secteur (Dimanche -> Lundi inclus)
    for (const s of HYDRAULIC_SECTORS) {
      for (let d = 0; d < 7; d++) {
        const todaySlot = plan.days[d].slots.find((sl) => sl.sectorId === s.id);
        const nextSlot = plan.days[(d + 1) % 7].slots.find((sl) => sl.sectorId === s.id);
        if (todaySlot && nextSlot) {
          expect(todaySlot.tank).not.toBe(nextSlot.tank);
        }
      }
    }
  });

  it("Simulation 35 passages (3B·2C·2A sur les 5 secteurs, 2h30 d'irrigation) : autorise 5 créneaux/jour et Vendredi sans modifier les fréquences", () => {
    // 2h30 total = 1h12 nuit + 1h18 jour (28 min eau claire + 45 min injection + 5 min rinçage)
    const heavyPrescriptions: SectorWeeklyPrescription[] = HYDRAULIC_SECTORS.map((s) => ({
      sectorId: s.id,
      counts: { B: 3, C: 2, A: 2 },
      clearWaterMin: 28,
      injectionMin: 45,
      rinseMin: 5,
    }));

    const plan = optimizeWeeklyFertigationSchedule(heavyPrescriptions);
    expect(plan.feasible).toBe(true);
    expect(plan.tierUsed).toBe(3);
    expect(plan.summary.totalPassages).toBe(35);
    expect(plan.summary.maxSlotsInAnyDay).toBe(5);
    expect(plan.summary.fridayPassages).toBe(5);

    for (const s of HYDRAULIC_SECTORS) {
      expect(plan.summary.perSectorCounts[s.id]).toEqual({ A: 2, B: 3, C: 2, D: 0 });
    }
    for (const day of plan.days) {
      expect(day.slots).toHaveLength(5);
      expect(day.startTime).toBe("04:00");
      expect(day.endTime).toBe("10:30");
      expect(day.bacOrder).not.toContain("B → B → B");
    }
  });

  it("refuse proprement une prescription impossible (4x Bac B sur 7 jours) sans jamais réduire la fréquence", () => {
    const impossible: SectorWeeklyPrescription[] = [
      { sectorId: "P5", counts: { B: 4, A: 1 } },
    ];
    const plan = optimizeWeeklyFertigationSchedule(impossible);
    expect(plan.feasible).toBe(false);
    expect(plan.errorFr).toContain("Impossible");
  });
});
