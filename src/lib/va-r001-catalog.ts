/**
 * R_AG_BESOINS_003_001 — Option B strictement contextuelle (Vision Agronomique, 27/12/2026).
 * - 17 phases VA, 3 échelles BBCH officielles distinctes (Sanz-Cortés 2002 ; Meier 1994)
 * - Eau FAO Ayers & Westcot 1985 (ECw, SAR×ECw infiltration, Cl/Na selon mode d'irrigation)
 * - Sol USDA NRCS 2017 pH 1:1 descriptif, calcaire actif non classé, ECe pâte saturée attestée
 * Aucune déduction automatique de phase, aucune prescription ni dose.
 */

export type CropScale = "olivier" | "nectarine" | "pommier";

export type BbchPhaseSpec = {
  phaseCode: string;
  crop: CropScale;
  label: string;
  contextualCodes: readonly string[];
  transitionCriterion: string;
  scaleSource: string;
};

export const VA_BBCH_CATALOG: readonly BbchPhaseSpec[] = [
  // Olivier (Sanz-Cortés 2002, JKI/OpenAgrar p.69-70) — aucun code 99
  {
    phaseCode: "OL-01",
    crop: "olivier",
    label: "Après récolte / repos relatif (feuillage persistant)",
    contextualCodes: ["00", "50"],
    transitionCriterion: "Fin réelle récolte et repos relatif constaté ; ne pas présumer chute feuilles.",
    scaleSource: "BBCH Olivier (Sanz-Cortés 2002, p.69–70)",
  },
  {
    phaseCode: "OL-02",
    crop: "olivier",
    label: "Reprise végétative / boutons → floraison",
    contextualCodes: ["01", "03", "07", "09", "11", "15", "19", "31", "33", "37", "51", "52", "54", "55", "57", "59", "60", "61", "65", "67", "68"],
    transitionCriterion: "Reprise ou développement floral réel ; 55 inflorescence déployée, 65 >=50% fleurs ouvertes ; 69 frontière OL-03 si nouaison.",
    scaleSource: "BBCH Olivier (Sanz-Cortés 2002, p.69–70)",
  },
  {
    phaseCode: "OL-03",
    crop: "olivier",
    label: "Nouaison / fruit initial → durcissement noyau",
    contextualCodes: ["69", "71", "75"],
    transitionCriterion: "75 = début lignification (~50% taille finale) ; ne prouve pas fin du durcissement.",
    scaleSource: "BBCH Olivier (Sanz-Cortés 2002, p.69–70)",
  },
  {
    phaseCode: "OL-04",
    crop: "olivier",
    label: "Grossissement / huilification → maturation",
    contextualCodes: ["75", "79", "80", "81", "85", "89"],
    transitionCriterion: "Sortie durcissement attestée ; 79 cueillette en vert possible, 89 maturité huile.",
    scaleSource: "BBCH Olivier (Sanz-Cortés 2002, p.69–70)",
  },
  {
    phaseCode: "OL-05",
    crop: "olivier",
    label: "Récolte → début post-récolte",
    contextualCodes: ["79", "80", "81", "85", "89", "92"],
    transitionCriterion: "Événement récolte puis clôture et repos observé ; 92 (fruits trop mûrs) ne clôture pas la récolte à lui seul.",
    scaleSource: "BBCH Olivier (Sanz-Cortés 2002, p.69–70)",
  },
  // Nectarinier (Fruits à noyau, Meier 1994, p.56-57) — 74 et 80 absents
  {
    phaseCode: "NE-01",
    crop: "nectarine",
    label: "Dormance",
    contextualCodes: ["00", "97"],
    transitionCriterion: "Bourgeons fermés et repos constaté ; 97 ne prouve pas besoins en froid satisfaits.",
    scaleSource: "BBCH Fruits à noyau (Meier 1994, p.56–57)",
  },
  {
    phaseCode: "NE-02",
    crop: "nectarine",
    label: "Bourgeons gonflés → floraison",
    contextualCodes: ["01", "03", "09", "51", "53", "54", "55", "56", "57", "59", "60", "61", "62", "63", "64", "65", "67", "69"],
    transitionCriterion: "69 ne suffit pas à constater nouaison.",
    scaleSource: "BBCH Fruits à noyau (Meier 1994, p.56–57)",
  },
  {
    phaseCode: "NE-03",
    crop: "nectarine",
    label: "Nouaison / croissance I",
    contextualCodes: ["69", "71", "72", "73", "75"],
    transitionCriterion: "Fruit en croissance initiale attestée ; chutes postflorales ne prouvent pas lignification.",
    scaleSource: "BBCH Fruits à noyau (Meier 1994, p.56–57)",
  },
  {
    phaseCode: "NE-04",
    crop: "nectarine",
    label: "Durcissement noyau",
    contextualCodes: ["71", "72", "73", "75", "76", "77", "78", "79"],
    transitionCriterion: "Aucun BBCH spécifique : examen endocarpe sur échantillon autorisé et courbe de calibre obligatoires.",
    scaleSource: "BBCH Fruits à noyau (Meier 1994, p.56–57)",
  },
  {
    phaseCode: "NE-05",
    crop: "nectarine",
    label: "Grossissement II/III → maturité",
    contextualCodes: ["71", "72", "73", "75", "76", "77", "78", "79", "81", "85", "87", "89"],
    transitionCriterion: "Sortie durcissement et reprise grossissement constatées ; 87 maturité cueillette ≠ récolte réelle.",
    scaleSource: "BBCH Fruits à noyau (Meier 1994, p.56–57)",
  },
  {
    phaseCode: "NE-06",
    crop: "nectarine",
    label: "Récolte / après récolte",
    contextualCodes: ["87", "89", "91", "92", "93", "95", "97", "99"],
    transitionCriterion: "Événement de récolte puis clôture et sénescence réelle (99 produit récolté uniquement).",
    scaleSource: "BBCH Fruits à noyau (Meier 1994, p.56–57)",
  },
  // Pommier (Fruits à pépins, Meier 1994, p.53-54)
  {
    phaseCode: "PO-01",
    crop: "pommier",
    label: "Dormance → débourrement",
    contextualCodes: ["00", "01", "03", "07", "51", "52"],
    transitionCriterion: "Repos puis gonflement ; 07 marque début ouverture végétative.",
    scaleSource: "BBCH Fruits à pépins (Meier 1994, p.53–54)",
  },
  {
    phaseCode: "PO-02",
    crop: "pommier",
    label: "Débourrement → floraison",
    contextualCodes: ["07", "09", "10", "11", "15", "19", "53", "54", "55", "56", "57", "59", "60"],
    transitionCriterion: "Débourrement/boutons observés ; première floraison (60) ouvre PO-03.",
    scaleSource: "BBCH Fruits à pépins (Meier 1994, p.53–54)",
  },
  {
    phaseCode: "PO-03",
    crop: "pommier",
    label: "Floraison → fin pousse",
    contextualCodes: ["31", "32", "33", "34", "35", "36", "37", "38", "39", "60", "61", "62", "63", "64", "65", "67", "69", "71", "72", "73", "74", "75", "76", "77", "78", "79"],
    transitionCriterion: "91 (bourgeon terminal formé / fin pousse) marque la transition vers PO-04 (pas PO-06).",
    scaleSource: "BBCH Fruits à pépins (Meier 1994, p.53–54)",
  },
  {
    phaseCode: "PO-04",
    crop: "pommier",
    label: "Après croissance pousses → grossissement / maturation",
    contextualCodes: ["71", "72", "73", "74", "75", "76", "77", "78", "79", "81", "85", "87", "89", "91"],
    transitionCriterion: "Fin pousse constatée après floraison ; 87 sans récolte laisse en PO-04.",
    scaleSource: "BBCH Fruits à pépins (Meier 1994, p.53–54)",
  },
  {
    phaseCode: "PO-05",
    crop: "pommier",
    label: "Récolte",
    contextualCodes: ["87", "89", "99"],
    transitionCriterion: "Cueillette réelle confirmée (99 produit récolté uniquement).",
    scaleSource: "BBCH Fruits à pépins (Meier 1994, p.53–54)",
  },
  {
    phaseCode: "PO-06",
    crop: "pommier",
    label: "Après récolte → dormance",
    contextualCodes: ["00", "91", "92", "93", "95", "97"],
    transitionCriterion: "Achèvement des cueillettes, sénescence et repos observés.",
    scaleSource: "BBCH Fruits à pépins (Meier 1994, p.53–54)",
  },
];

export function evaluateBbchContext(params: {
  crop: CropScale;
  currentPhaseCode: string;
  bbchCode: string;
  secondaryBbchCode?: string;
  endocarpExamConfirmed?: boolean;
  harvestEventConfirmed?: boolean;
}) {
  const code = params.bbchCode.trim();
  if (!/^\d{2}$/.test(code)) {
    return {
      compatible: false,
      phaseConfirmed: false,
      suggestedPhase: null as string | null,
      note: "Code BBCH doit être une chaîne discrète à 2 chiffres (ex. '55').",
    };
  }
  if (params.crop === "olivier" && code === "99") {
    return { compatible: false, phaseConfirmed: false, suggestedPhase: null, note: "Code 99 absent de l'échelle BBCH olivier." };
  }
  if (params.crop === "nectarine" && (code === "74" || code === "80")) {
    return { compatible: false, phaseConfirmed: false, suggestedPhase: null, note: `Code ${code} absent de l'échelle BBCH fruits à noyau.` };
  }

  const spec = VA_BBCH_CATALOG.find((s) => s.crop === params.crop && s.phaseCode === params.currentPhaseCode);
  if (!spec) {
    return { compatible: false, phaseConfirmed: false, suggestedPhase: null, note: "Phase VA inconnue pour cette espèce." };
  }

  // Règle explicite R001 #3 : NE-04 exige examen endocarpe
  if (params.currentPhaseCode === "NE-04" && !params.endocarpExamConfirmed) {
    return {
      compatible: spec.contextualCodes.includes(code),
      phaseConfirmed: false,
      suggestedPhase: null,
      note: "NE-04 non confirmée par BBCH seul : examen endocarpe et courbe de calibre obligatoires.",
    };
  }

  // Règle explicite R001 #4 : PO-03 + 91 pousse / 75 fruit -> suggère PO-04 (jamais PO-06)
  if (params.currentPhaseCode === "PO-03" && code === "91") {
    return {
      compatible: true,
      phaseConfirmed: false,
      suggestedPhase: "PO-04",
      note: "BBCH 91 (fin pousse) avec fruit en croissance suggère transition vers PO-04 (pas PO-06) après validation ingénieur.",
    };
  }

  // Règle explicite R001 #4 : PO-04 + 87 sans récolte reste PO-04
  if (params.currentPhaseCode === "PO-04" && code === "87" && !params.harvestEventConfirmed) {
    return {
      compatible: true,
      phaseConfirmed: true,
      suggestedPhase: "PO-04",
      note: "BBCH 87 (maturité cueillette) sans événement récolte confirmé laisse en PO-04.",
    };
  }

  // Règle explicite R001 #4 : OL-05 + 92 ne clôture pas récolte à lui seul
  if (params.currentPhaseCode === "OL-05" && code === "92" && !params.harvestEventConfirmed) {
    return {
      compatible: true,
      phaseConfirmed: false,
      suggestedPhase: null,
      note: "OL BBCH 92 (fruits trop mûrs) ne clôture pas la récolte à lui seul ; événement récolte requis.",
    };
  }

  const compatible = spec.contextualCodes.includes(code);
  return {
    compatible,
    phaseConfirmed: compatible,
    suggestedPhase: null,
    note: compatible ? `Code BBCH ${code} compatible avec ${spec.phaseCode} (${spec.scaleSource}).` : `Code BBCH ${code} hors liste contextuelle de ${spec.phaseCode}.`,
  };
}

export type FaoRestrictionClass =
  | "SANS_RESTRICTION_INDIQUEE"
  | "LEGERE_MODEREE"
  | "SEVERE"
  | "VALEUR_FRONTIERE_A_EXAMINER"
  | "HORS_DOMAINE"
  | "INCONNU"
  | "NON_APPLICABLE";

export type IrrigationMode = "surface" | "aspersion" | "goutte_a_goutte" | "inconnu";

export function evaluateFaoWaterQuality(params: {
  ecwDsM?: number | null;
  sar?: number | null;
  clMgL?: number | null;
  naMgL?: number | null;
  mode?: IrrigationMode;
}) {
  const { ecwDsM, sar, clMgL, naMgL, mode = "inconnu" } = params;

  // 1. Salinité osmotique ECw (dS/m à 25°C)
  let salinityClass: FaoRestrictionClass = "INCONNU";
  if (typeof ecwDsM === "number" && Number.isFinite(ecwDsM) && ecwDsM >= 0) {
    if (ecwDsM < 0.7) salinityClass = "SANS_RESTRICTION_INDIQUEE";
    else if (ecwDsM <= 3.0) salinityClass = "LEGERE_MODEREE";
    else salinityClass = "SEVERE";
  }

  // 2. Infiltration SAR × ECw (convention prudente aux frontières 3/6/12/20 -> bande supérieure, 40 inclus, >40 hors domaine)
  let infiltrationClass: FaoRestrictionClass = "INCONNU";
  if (typeof sar === "number" && Number.isFinite(sar) && sar >= 0) {
    if (sar > 40) {
      infiltrationClass = "HORS_DOMAINE";
    } else if (typeof ecwDsM === "number" && Number.isFinite(ecwDsM) && ecwDsM >= 0) {
      const band: [number, number] =
        sar < 3 ? [0.2, 0.7]
        : sar < 6 ? [0.3, 1.2]
        : sar < 12 ? [0.5, 1.9]
        : sar < 20 ? [1.3, 2.9]
        : [2.9, 5.0];
      if (ecwDsM > band[1]) infiltrationClass = "SANS_RESTRICTION_INDIQUEE";
      else if (ecwDsM >= band[0]) infiltrationClass = "LEGERE_MODEREE";
      else infiltrationClass = "SEVERE";
    }
  }

  // 3. Toxicité Cl / Na selon mode d'irrigation
  const clMeqL =
    typeof clMgL === "number" && Number.isFinite(clMgL) && clMgL >= 0
      ? Number((clMgL / 35.45).toFixed(3))
      : null;
  const naMeqL =
    typeof naMgL === "number" && Number.isFinite(naMgL) && naMgL >= 0
      ? Number((naMgL / 22.99).toFixed(3))
      : null;

  let clClass: FaoRestrictionClass = "INCONNU";
  let clNote = "";
  if (clMeqL !== null) {
    if (mode === "surface") {
      clClass = clMeqL < 4 ? "SANS_RESTRICTION_INDIQUEE" : clMeqL <= 10 ? "LEGERE_MODEREE" : "SEVERE";
      clNote = `Surface Cl = ${clMeqL} meq/L (FAO Table 1).`;
    } else if (mode === "aspersion") {
      clClass = clMeqL < 3 ? "SANS_RESTRICTION_INDIQUEE" : clMeqL === 3 ? "VALEUR_FRONTIERE_A_EXAMINER" : "LEGERE_MODEREE";
      clNote = `Aspersion mouillant feuilles Cl = ${clMeqL} meq/L (repère 3 meq/L).`;
    } else if (mode === "goutte_a_goutte") {
      clClass = "NON_APPLICABLE";
      clNote = `Goutte-à-goutte : Cl = ${clMeqL} meq/L (information de contexte ; ne pas appliquer les seuils foliaires aux racines).`;
    } else {
      clClass = "NON_APPLICABLE";
      clNote = "Mode d'irrigation inconnu : référence Cl FAO non applicable.";
    }
  }

  return {
    salinityClass,
    infiltrationClass,
    clMeqL,
    naMeqL,
    clClass,
    clNote,
    source: "FAO Ayers & Westcot 1985 (Irrigation & Drainage 29 Rev.1, Table 1)",
    prescription: null as null,
  };
}

export function classifyUsdaSoilPh(ph: number | null | undefined, method: "1:1_eau" | "1:5_eau" | "inconnue") {
  if (typeof ph !== "number" || !Number.isFinite(ph) || ph < 0 || ph > 14) {
    return { rawPh: null, roundedPh: null, label: "INCONNU", classified: false, prescription: null as null };
  }
  if (method !== "1:1_eau") {
    return {
      rawPh: ph,
      roundedPh: null,
      label: "NON_CLASSE_SUR_GRILLE_USDA_1_1",
      classified: false,
      note: `Méthode ${method} : pas de transfert automatique des classes USDA 1:1.`,
      prescription: null as null,
    };
  }
  const r = Number(ph.toFixed(1));
  let label = "INCONNU";
  if (r < 3.5) label = "Ultra-acide";
  else if (r <= 4.4) label = "Extrêmement acide";
  else if (r <= 5.0) label = "Très fortement acide";
  else if (r <= 5.5) label = "Fortement acide";
  else if (r <= 6.0) label = "Modérément acide";
  else if (r <= 6.5) label = "Légèrement acide";
  else if (r <= 7.3) label = "Neutre";
  else if (r <= 7.8) label = "Légèrement alcalin";
  else if (r <= 8.4) label = "Modérément alcalin";
  else if (r <= 9.0) label = "Fortement alcalin";
  else label = "Très fortement alcalin";

  return {
    rawPh: ph,
    roundedPh: r,
    label,
    classified: true,
    note: "Classe descriptive USDA NRCS 2017 (méthode 1:1 eau), pas une cible ni une prescription.",
    prescription: null as null,
  };
}

export function evaluateActiveLimestone(params: {
  activeCaCO3Pct?: number | null;
  totalCaCO3Pct?: number | null;
}) {
  const { activeCaCO3Pct, totalCaCO3Pct } = params;
  if (typeof activeCaCO3Pct === "number" && Number.isFinite(activeCaCO3Pct) && activeCaCO3Pct >= 0) {
    return {
      status: "VALEUR_MESUREE_RISQUE_NON_CLASSE" as const,
      activePct: activeCaCO3Pct,
      note: `Calcaire actif mesuré = ${activeCaCO3Pct} % ; aucun seuil universel validé localement (vigilance qualitative avec pH, bicarbonates, fer et porte-greffe).`,
      prescription: null as null,
    };
  }
  if (typeof totalCaCO3Pct === "number" && Number.isFinite(totalCaCO3Pct) && totalCaCO3Pct >= 0) {
    return {
      status: "ACTIF_INCONNU" as const,
      activePct: null,
      note: `Calcaire total = ${totalCaCO3Pct} % sans mesure de calcaire actif : calcaire actif INCONNU (total ≠ actif).`,
      prescription: null as null,
    };
  }
  return {
    status: "INCONNU" as const,
    activePct: null,
    note: "Calcaire actif non renseigné (absent ≠ zéro).",
    prescription: null as null,
  };
}

export function evaluateSoilEce(params: {
  crop: CropScale;
  eceDsM?: number | null;
  saturatedPasteAttested: boolean;
}) {
  const { crop, eceDsM, saturatedPasteAttested } = params;
  if (!saturatedPasteAttested) {
    return {
      status: "COMPARAISON_ECE_INTERDITE" as const,
      yieldLossComputed: false as const,
      note: "CE sol non attestée comme extrait de pâte saturée (ECe à 25°C) : comparaison ECe interdite.",
      prescription: null as null,
    };
  }
  if (typeof eceDsM !== "number" || !Number.isFinite(eceDsM) || eceDsM < 0) {
    return {
      status: "INCONNU" as const,
      yieldLossComputed: false as const,
      note: "ECe non renseignée ou invalide.",
      prescription: null as null,
    };
  }
  if (crop === "nectarine") {
    const exceeded = eceDsM > 1.7;
    return {
      status: exceeded ? ("DEPASSEMENT_REPERE_ANALOGIQUE_PECHER" as const) : ("SOUS_REPERE_ANALOGIQUE_PECHER" as const),
      yieldLossComputed: false as const,
      note: exceeded
        ? `ECe = ${eceDsM} dS/m > repère analogique pêcher FAO 1,7 dS/m (aucun calcul de perte de rendement locale).`
        : `ECe = ${eceDsM} dS/m <= repère analogique pêcher FAO 1,7 dS/m (non validé localement).`,
      prescription: null as null,
    };
  }
  if (crop === "pommier") {
    return {
      status: "QUALITATIF_SENSIBLE" as const,
      yieldLossComputed: false as const,
      note: `Pommier : sensible (FAO Table 14, aucun seuil numérique inventé ; ECe mesurée = ${eceDsM} dS/m).`,
      prescription: null as null,
    };
  }
  return {
    status: "QUALITATIF_MODEREMENT_TOLERANT" as const,
    yieldLossComputed: false as const,
    note: `Olivier : modérément tolérant (FAO Table 14, aucun seuil numérique inventé ; ECe mesurée = ${eceDsM} dS/m).`,
    prescription: null as null,
  };
}
