import { describe, it, expect } from "vitest";
import {
  classifyUsdaSoilPh,
  evaluateActiveLimestone,
  evaluateBbchContext,
  evaluateFaoWaterQuality,
  evaluateSoilEce,
  VA_BBCH_CATALOG,
} from "../lib/va-r001-catalog";
import { computeWaterSAR } from "../lib/va-strategy-engine";

describe("R_AG_BESOINS_003_001 — 7 exemples de recette fictive (Option B contextuelle)", () => {
  it("Catalogue BBCH contient exactement 17 phases VA (5 OL + 6 NE + 6 PO)", () => {
    expect(VA_BBCH_CATALOG.length).toBe(17);
  });

  it("Exemple 1: P1 OL-02 BBCH55 compatible ; ECw 0,98/SAR 0,94 ; Cl 110 mg/L = 3,103 meq/L ; goutte-à-goutte contexte ; Na absent inconnu", () => {
    const bbch = evaluateBbchContext({ crop: "olivier", currentPhaseCode: "OL-02", bbchCode: "55" });
    expect(bbch.compatible).toBe(true);

    const wSurf = evaluateFaoWaterQuality({ ecwDsM: 0.98, sar: 0.94, clMgL: 110, mode: "surface" });
    expect(wSurf.salinityClass).toBe("LEGERE_MODEREE");
    expect(wSurf.infiltrationClass).toBe("SANS_RESTRICTION_INDIQUEE");
    expect(wSurf.clMeqL).toBeCloseTo(3.103, 3);
    expect(wSurf.clClass).toBe("SANS_RESTRICTION_INDIQUEE");

    const wAsp = evaluateFaoWaterQuality({ ecwDsM: 0.98, sar: 0.94, clMgL: 110, mode: "aspersion" });
    expect(wAsp.clClass).toBe("LEGERE_MODEREE");

    const wDrip = evaluateFaoWaterQuality({ ecwDsM: 0.98, sar: 0.94, clMgL: 110, naMgL: null, mode: "goutte_a_goutte" });
    expect(wDrip.clClass).toBe("NON_APPLICABLE");
    expect(wDrip.naMeqL).toBeNull();
  });

  it("Exemple 2: ECw 0,15/SAR 0,94 -> infiltration sévère ; ECw 0,7/SAR 3 -> intermédiaires ; SAR 41 -> hors domaine ; Ca/Mg manquants -> null", () => {
    const lowEc = evaluateFaoWaterQuality({ ecwDsM: 0.15, sar: 0.94, mode: "goutte_a_goutte" });
    expect(lowEc.salinityClass).toBe("SANS_RESTRICTION_INDIQUEE");
    expect(lowEc.infiltrationClass).toBe("SEVERE");

    const border = evaluateFaoWaterQuality({ ecwDsM: 0.7, sar: 3, mode: "goutte_a_goutte" });
    expect(border.salinityClass).toBe("LEGERE_MODEREE");
    expect(border.infiltrationClass).toBe("LEGERE_MODEREE");

    const out = evaluateFaoWaterQuality({ ecwDsM: 2.0, sar: 41, mode: "goutte_a_goutte" });
    expect(out.infiltrationClass).toBe("HORS_DOMAINE");

    expect(computeWaterSAR({ naMgL: 40, caMgL: 80, mgMgL: 35 })?.sar).toBeCloseTo(0.94, 2);
    expect(computeWaterSAR({ naMgL: 40, caMgL: 0, mgMgL: 0 })).toBeNull();
  });

  it("Exemple 3: NE-04 BBCH75 sans observation noyau -> non confirmée ; NE-03 BBCH75 compatible avant preuve", () => {
    const ne04 = evaluateBbchContext({
      crop: "nectarine",
      currentPhaseCode: "NE-04",
      bbchCode: "75",
      endocarpExamConfirmed: false,
    });
    expect(ne04.phaseConfirmed).toBe(false);

    const ne03 = evaluateBbchContext({ crop: "nectarine", currentPhaseCode: "NE-03", bbchCode: "75" });
    expect(ne03.compatible).toBe(true);
  });

  it("Exemple 4: PO-03 BBCH91 suggère PO-04 (pas PO-06) ; PO-04 BBCH87 sans récolte reste PO-04 ; OL-05 BBCH92 seul ne clôture pas", () => {
    const po03 = evaluateBbchContext({ crop: "pommier", currentPhaseCode: "PO-03", bbchCode: "91" });
    expect(po03.suggestedPhase).toBe("PO-04");

    const po04 = evaluateBbchContext({
      crop: "pommier",
      currentPhaseCode: "PO-04",
      bbchCode: "87",
      harvestEventConfirmed: false,
    });
    expect(po04.suggestedPhase).toBe("PO-04");

    const ol05 = evaluateBbchContext({
      crop: "olivier",
      currentPhaseCode: "OL-05",
      bbchCode: "92",
      harvestEventConfirmed: false,
    });
    expect(ol05.phaseConfirmed).toBe(false);
  });

  it("Exemple 5: pH 8,6 à 1:1 -> Fortement alcalin descriptif ; 1:5 non classé sur même grille ; zéro dose", () => {
    const ph11 = classifyUsdaSoilPh(8.6, "1:1_eau");
    expect(ph11.classified).toBe(true);
    expect(ph11.label).toBe("Fortement alcalin");
    expect(ph11.prescription).toBeNull();

    const ph15 = classifyUsdaSoilPh(8.6, "1:5_eau");
    expect(ph15.classified).toBe(false);
    expect(ph15.label).toBe("NON_CLASSE_SUR_GRILLE_USDA_1_1");
  });

  it("Exemple 6: Calcaire actif 7% -> mesuré/risque non classé ; calcaire total 7% sans actif -> actif inconnu", () => {
    const actif = evaluateActiveLimestone({ activeCaCO3Pct: 7 });
    expect(actif.status).toBe("VALEUR_MESUREE_RISQUE_NON_CLASSE");
    expect(actif.prescription).toBeNull();

    const totalOnly = evaluateActiveLimestone({ totalCaCO3Pct: 7 });
    expect(totalOnly.status).toBe("ACTIF_INCONNU");
    expect(totalOnly.activePct).toBeNull();
  });

  it("Exemple 7: ECe 2,1 dS/m pâte saturée nectarine -> dépassement analogique sans perte chiffrée ; olive/pomme qualitatif ; CE 2100 µS/cm non attestée interdite", () => {
    const nec = evaluateSoilEce({ crop: "nectarine", eceDsM: 2.1, saturatedPasteAttested: true });
    expect(nec.status).toBe("DEPASSEMENT_REPERE_ANALOGIQUE_PECHER");
    expect(nec.yieldLossComputed).toBe(false);

    expect(evaluateSoilEce({ crop: "olivier", eceDsM: 2.1, saturatedPasteAttested: true }).status).toBe(
      "QUALITATIF_MODEREMENT_TOLERANT"
    );
    expect(evaluateSoilEce({ crop: "pommier", eceDsM: 2.1, saturatedPasteAttested: true }).status).toBe(
      "QUALITATIF_SENSIBLE"
    );

    const unattested = evaluateSoilEce({ crop: "nectarine", eceDsM: 2.1, saturatedPasteAttested: false });
    expect(unattested.status).toBe("COMPARAISON_ECE_INTERDITE");
  });
});
