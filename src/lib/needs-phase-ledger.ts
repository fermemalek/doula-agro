import { computeFourBooksBalance, type Interval } from "./va-strategy-engine";
import type { DraftBookBContribution } from "./needs-draft-store";
import { canonicalPhaseCodes } from "./needs-view";
import { phaseProvenanceValid, zeroProvenanceValid, type PhaseObservation, type ProofScope, type PhaseNeedProvenance, type ZeroPhaseJustification, qualificationKey, validScope, observationScopeKey } from "./va-phase-evidence";
export type { PhaseNeedProvenance, ZeroPhaseJustification } from "./va-phase-evidence";

/**
 * Agrégation stricte par phase et annuelle du Livre B (AG-BESOINS-003).
 * - Valide TOUTES les entrées Book B (y compris sur phase à besoin 0) avant tout calcul :
 *   négatif, NaN, unité non canonique, gross < high, preuve/lot manquants, ou !qualified bloquent.
 * - Calendrier canonique par culture et sources minimales obligatoires, jamais réductibles par appelant.
 * - Les preuves de contexte et d’exécution s’appliquent à toute contribution, y compris zéro.
 * - Distingue strictement :
 *   - BILAN_QUALIFIE : uniquement si annualNeedReferenceId est renseigné ET chaque phase positive
 *     possède une provenance explicite (sourceRef, referenceId identique, observedStageValidated=true).
 *   - SIMULATION_MANUELLE : saisie manuelle sans provenance/stade observé qualifié (jamais BILAN_QUALIFIE, sans décision).
 */

export type LedgerStatus =
  | "BILAN_QUALIFIE"
  | "SIMULATION_MANUELLE"
  | "EQUILIBRE_CONDITIONNEL"
  | "INDETERMINE_CHEVAUCHE_ZERO"
  | "INCONNU_BLOQUE";

export type PhaseLedgerResult = {
  phaseCode: string;
  phaseNeedKgPerHa: number | null;
  status: LedgerStatus;
  diagnostic: string;
  remainingInterval: Interval | null;
  surplusInterval: Interval | null;
  validEntriesCount: number;
  provenanceQualified: boolean;
};

export type AnnualLedgerResult = {
  annualNeedKgPerHa: number | null;
  status: LedgerStatus;
  diagnostic: string;
  remainingInterval: Interval | null;
  surplusInterval: Interval | null;
  phaseResults: Record<string, PhaseLedgerResult>;
  provenanceQualified: boolean;
};

export function isCanonicalElementUnit(unit: string | undefined | null): boolean {
  if (!unit) return false;
  const norm = unit.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return norm === "kg element/ha";
}

export function validateBookBEntry(entry: DraftBookBContribution): { valid: boolean; reason: string | null } {
  const phase = (entry.phaseCode ?? "").trim();
  if (!phase || phase.toUpperCase() === "ALL" || phase !== entry.phaseCode) {
    return { valid: false, reason: "PHASE_EXPLICITE_REQUISE_PAS_ALL" };
  }
  if (!["eau","sol","fertilisant","organique"].includes(entry.sourceType)) return {valid:false,reason:"TYPE_SOURCE_INCONNU"};
  if (!entry.proofRef?.trim() || !entry.dateOrLot?.trim()) {
    return { valid: false, reason: "PREUVE_ET_DATE_LOT_OBLIGATOIRES" };
  }
  if (!isCanonicalElementUnit(entry.unit)) {
    return { valid: false, reason: "UNITE_NON_CANONIQUE_CONVERSION_REQUISE" };
  }
  if (!Number.isFinite(entry.low) || !Number.isFinite(entry.high) || entry.low < 0 || entry.low > entry.high) {
    return { valid: false, reason: "INTERVALLE_ASSIMILABLE_INVALIDE" };
  }
  if (typeof entry.grossValue !== "number" || !Number.isFinite(entry.grossValue) || entry.grossValue < entry.high) {
    return { valid: false, reason: "VALEUR_BRUTE_DOIT_ETRE_SUP_EGALE_ASSIMILABLE_MAX" };
  }
  if (entry.low === 0 && entry.high === 0 && !entry.zeroJustification?.trim()) {
    return { valid: false, reason: "JUSTIFICATION_ZERO_OBLIGATOIRE" };
  }
  return { valid: true, reason: null };
}

const MIN_SOURCES=["eau","sol","fertilisant","organique"] as const;
const GENERIC_SOURCES=["eau","sol","fertilisant"] as const;
/** Toute ligne, y compris quantité assimilable nulle, doit avoir la même
 * portée et identité physique, et une preuve du bon TYPE de fait.
 * Une absence attestée exige masse brute et assimilation toutes nulles.
 * Une masse brute positive dont l'assimilabilité vaut zéro exige une
 * exécution (engrais/amendement) ou une mesure (eau/sol) et une justification.
 */
function executionMatches(e:DraftBookBContribution):boolean {
  if(e.grossValue===0 && e.low===0 && e.high===0) return e.executionStatus==="ABSENCE_ATTESTEE";
  return e.sourceType==="fertilisant"||e.sourceType==="organique"
    ?e.executionStatus==="EXECUTE_VERIFIE":e.executionStatus==="MESURE_VERIFIEE";
}
function entryEvidenceMatches(e:DraftBookBContribution,s:ProofScope|undefined):boolean {
  return Boolean(s&&e.unitScopeKey===observationScopeKey(s)&&e.element===s.element&&
    e.physicalFluxId?.trim()&&executionMatches(e)&&!e.isInternalRemobilization);
}

export function computePhaseAndAnnualBooks(params: {
  annualNeedKgPerHa: number | null;
  annualNeedReferenceId?: string | null;
  phaseNeeds: Record<string, number>;
  phaseNeedProvenance?: Record<string, PhaseNeedProvenance>;
  proofScope?: ProofScope;
  phaseObservations?: Record<string, PhaseObservation>;
  foreignProofRefs?: readonly string[];
  foreignFluxIds?: readonly string[];
  entries: readonly DraftBookBContribution[];
  blockedByConflict: boolean;
  expectedPhaseCodes?: readonly string[];
  justifiedZeroPhaseNeeds?: Record<string, ZeroPhaseJustification>;
  requiredSources?: string[];
}): AnnualLedgerResult {
  const {
    annualNeedKgPerHa,
    annualNeedReferenceId,
    phaseNeeds,
    phaseNeedProvenance = {},
    proofScope,
    phaseObservations = {},
    foreignProofRefs = [],
    foreignFluxIds = [],
    entries,
    blockedByConflict,
    expectedPhaseCodes,
    justifiedZeroPhaseNeeds = {},
    requiredSources: callerRequiredSources,
  } = params;

  const rawNeedKeys = Object.keys(phaseNeeds);
  const canonical = proofScope ? canonicalPhaseCodes(proofScope.cropType) : [];
  const scopedCalendar=canonical.length>0;
  const requestedCalendar=expectedPhaseCodes??[];
  const hasExpectedCalendar=scopedCalendar||requestedCalendar.length>0;
  const allTargetCodes=scopedCalendar?[...canonical]:requestedCalendar.length?[...requestedCalendar]:rawNeedKeys;
  const expectedSet=new Set(allTargetCodes);
  // A calling layer may require additional source categories but cannot waive
  // one of the four minimum categories on a real crop campaign.
  const requiredSources=[...new Set([...(scopedCalendar?MIN_SOURCES:GENERIC_SOURCES),...(callerRequiredSources??[])])];
  let globalError:string|null=null;
  if(scopedCalendar && expectedPhaseCodes!==undefined &&
    (requestedCalendar.length!==canonical.length||requestedCalendar.some((code,i)=>code!==canonical[i]))) {
    globalError="CALENDRIER_CANONIQUE_NON_RESPECTE";
  } else if(expectedSet.size!==allTargetCodes.length){
    globalError="CALENDRIER_PHASES_DUPLIQUEES";
  }

  // 1. Vérifier toutes les clés et valeurs de phaseNeeds
  for (const key of rawNeedKeys) {
    if(globalError)break;
    const val = phaseNeeds[key];
    if (!key.trim() || key.toUpperCase() === "ALL") {
      globalError = "PHASE_BESOIN_INVALIDE_OU_ALL";
      break;
    }
    if (hasExpectedCalendar && !expectedSet.has(key)) {
      globalError = "PHASE_BESOIN_HORS_CALENDRIER";
      break;
    }
    if (!Number.isFinite(val) || val < 0) {
      globalError = "BESOIN_PHASE_NEGATIF_OU_NON_FINI";
      break;
    }
  }

  // 2. Valider TOUTES les contributions AVANT tout traitement (y compris sur phase à besoin 0)
  const seenProofLot = new Set<string>();
  const seenPhysicalFlux = new Set<string>();
  if (!globalError) {
    for (const e of entries) {
      const p = (e.phaseCode ?? "").trim();
      if (!p || p.toUpperCase() === "ALL") {
        globalError = "DOUBLON_PREUVE_LOT_OU_ENTREE_ALL";
        break;
      }
      if (!expectedSet.has(p) || !(p in phaseNeeds)) {
        globalError = "PHASE_INCONNUE_OU_HORS_CALENDRIER";
        break;
      }
      const check = validateBookBEntry(e);
      if (!check.valid) {
        globalError = `ENTREE_LIVRE_B_INVALIDE_${check.reason}`;
        break;
      }
      if (!e.qualified) {
        globalError = "ENTREE_LIVRE_B_NON_QUALIFIEE";
        break;
      }
      const sig = `${e.proofRef.trim().toLowerCase()}::${(e.dateOrLot ?? "").trim().toLowerCase()}`;
      if (seenProofLot.has(sig)) {
        globalError = "DOUBLON_PREUVE_LOT_OU_ENTREE_ALL";
        break;
      }
      seenProofLot.add(sig);
      const flux = (e.physicalFluxId || e.key || "").trim().toLowerCase();
      if (!flux || seenPhysicalFlux.has(flux) || foreignFluxIds.some(id=>id.trim().toLowerCase()===flux)) {
        globalError = "DOUBLON_CONTRIBUTION_PHYSIQUE";
        break;
      }
      seenPhysicalFlux.add(flux);
      if(e.executionStatus && !executionMatches(e)) {
        globalError="SOURCE_NON_EXECUTEE_OU_NON_MESUREE";
        break;
      }
      if(e.isInternalRemobilization) {
        globalError="DOUBLE_DEDUCTION_REMOBILISATION_INTERDITE";
        break;
      }
      // Scope explicitly foreign is a conflict, not a credit in a simulation.
      // Legacy entries without scoped provenance remain readable as simulation.
      if(proofScope && ((e.unitScopeKey!==undefined&&e.unitScopeKey!==observationScopeKey(proofScope))||
        (e.element!==undefined&&e.element!==proofScope.element))) {
        globalError="SOURCE_HORS_CONTEXTE_UNITE_ELEMENT";
        break;
      }
    }
  }

  // 3. Modèle annuel qualifié requis
  const missingAnnualModel = annualNeedKgPerHa === null || !Number.isFinite(annualNeedKgPerHa) || annualNeedKgPerHa <= 0;
  const hasAnnualRef = Boolean(annualNeedReferenceId?.trim());
  const scopeOK=scopedCalendar&&validScope(proofScope)&&proofScope.annualRef===annualNeedReferenceId?.trim() && proofScope.annualNeed===annualNeedKgPerHa;
  const phaseResults: Record<string, PhaseLedgerResult> = {};

  for (const code of allTargetCodes) {
    const hasKey = Object.prototype.hasOwnProperty.call(phaseNeeds, code);
    const phaseNeed = hasKey ? phaseNeeds[code] : null;
    const phaseEntries = entries.filter((e) => e.phaseCode === code);

    if (blockedByConflict || globalError || missingAnnualModel) {
      phaseResults[code] = {
        phaseCode: code,
        phaseNeedKgPerHa: phaseNeed,
        status: "INCONNU_BLOQUE",
        diagnostic: blockedByConflict
          ? "CONFLIT_BLOQUANT"
          : globalError
            ? globalError
            : "MODELE_ABSORPTION_ANNUEL_NON_VALIDE",
        remainingInterval: null,
        surplusInterval: null,
        validEntriesCount: 0,
        provenanceQualified: false,
      };
      continue;
    }

    if (!hasKey || phaseNeed === null) {
      phaseResults[code] = {
        phaseCode: code,
        phaseNeedKgPerHa: null,
        status: "INCONNU_BLOQUE",
        diagnostic: "PHASE_ATTENDUE_MANQUANTE",
        remainingInterval: null,
        surplusInterval: null,
        validEntriesCount: 0,
        provenanceQualified: false,
      };
      continue;
    }

    // Phase à besoin 0 : toutes les entrées ont déjà été validées en étape 2
    if (phaseNeed === 0) {
      const j = justifiedZeroPhaseNeeds[code];
      const hasValidJustif = Boolean(j?.justification?.trim() && j?.sourceRef?.trim());
      const hasPositiveContrib = phaseEntries.some((e) => e.low > 0 || e.high > 0);
      if (!hasValidJustif || hasPositiveContrib) {
        phaseResults[code] = {
          phaseCode: code,
          phaseNeedKgPerHa: 0,
          status: "INCONNU_BLOQUE",
          diagnostic: hasPositiveContrib
            ? "CONTRIBUTION_POSITIVE_SUR_PHASE_BESOIN_ZERO"
            : "BESOIN_PHASE_ZERO_NON_JUSTIFIE",
          remainingInterval: null,
          surplusInterval: null,
          validEntriesCount: 0,
          provenanceQualified: false,
        };
      } else {
        const qualified=Boolean(scopeOK && zeroProvenanceValid(j,code,proofScope)&&phaseEntries.every(e=>entryEvidenceMatches(e,proofScope)));
        phaseResults[code] = {
          phaseCode: code,
          phaseNeedKgPerHa: 0,
          status: qualified?"EQUILIBRE_CONDITIONNEL":"SIMULATION_MANUELLE",
          diagnostic: qualified?"BESOIN_PHASE_ZERO_JUSTIFIE":"ZERO_NON_QUALIFIE_SANS_DECISION",
          remainingInterval: { low: 0, high: 0 },
          surplusInterval: { low: 0, high: 0 },
          validEntriesCount: phaseEntries.length,
          provenanceQualified: qualified,
        };
      }
      continue;
    }

    const res = computeFourBooksBalance({
      bookAExternalNeed: { low: phaseNeed, high: phaseNeed },
      bookAOfferAlreadyExternalAbsorption: true,
      requiredSources,
      bookBContributions: phaseEntries.map((e) => ({
        key: e.key,
        sourceType: e.sourceType,
        label: e.label,
        interval: { low: e.low, high: e.high },
        qualified: Boolean(e.qualified),
        isInternalRemobilization: Boolean(e.isInternalRemobilization),
      })),
      bookCReservesMeasured: false,
    });

    const prov = phaseNeedProvenance[code];
    const provenanceQualified = Boolean(
      scopeOK && phaseProvenanceValid(prov,code,proofScope,phaseObservations,phaseNeed) &&
      !foreignProofRefs.some(ref=>ref.trim().toLowerCase()===prov?.observationProofRef?.trim().toLowerCase()) &&
      phaseEntries.every(e=>entryEvidenceMatches(e,proofScope))
    );

    const effectiveStatus: LedgerStatus =
      res.status !== "INCONNU_BLOQUE" && !provenanceQualified
        ? "SIMULATION_MANUELLE"
        : res.status;

    const effectiveDiag =
      res.status !== "INCONNU_BLOQUE" && !provenanceQualified
        ? "SIMULATION_NON_QUALIFIEE_SANS_DECISION"
        : res.diagnostic;

    phaseResults[code] = {
      phaseCode: code,
      phaseNeedKgPerHa: phaseNeed,
      status: effectiveStatus,
      diagnostic: effectiveDiag,
      remainingInterval: res.remainingInterval,
      surplusInterval: res.surplusInterval,
      validEntriesCount: phaseEntries.length,
      provenanceQualified,
    };
  }

  // 4. Agrégation annuelle
  if (blockedByConflict || globalError || missingAnnualModel || allTargetCodes.length === 0) {
    return {
      annualNeedKgPerHa,
      status: "INCONNU_BLOQUE",
      diagnostic: blockedByConflict
        ? "CONFLIT_BLOQUANT"
        : globalError
          ? globalError
          : missingAnnualModel
            ? "MODELE_ABSORPTION_ANNUEL_NON_VALIDE"
            : "PHASES_OU_BESOIN_ANNUEL_INCOMPLETS",
      remainingInterval: null,
      surplusInterval: null,
      phaseResults,
      provenanceQualified: false,
    };
  }

  const allPhasesComplete = allTargetCodes.every(
    (c) => phaseResults[c].status !== "INCONNU_BLOQUE" && phaseResults[c].remainingInterval !== null
  );
  if (!allPhasesComplete) {
    return {
      annualNeedKgPerHa,
      status: "INCONNU_BLOQUE",
      diagnostic: "PHASE_INCOMPLETE_ANNUEL_BLOQUE",
      remainingInterval: null,
      surplusInterval: null,
      phaseResults,
      provenanceQualified: false,
    };
  }

  const sumPhaseNeeds = allTargetCodes.reduce((s, c) => s + (phaseNeeds[c] ?? 0), 0);
  if (Math.abs(sumPhaseNeeds - annualNeedKgPerHa!) > 1e-6) {
    return {
      annualNeedKgPerHa,
      status: "INCONNU_BLOQUE",
      diagnostic: "SOMME_BESOINS_PHASES_DIFFERENTE_DU_BESOIN_ANNUEL",
      remainingInterval: null,
      surplusInterval: null,
      phaseResults,
      provenanceQualified: false,
    };
  }

  const allProvenanceQualified = scopeOK && allTargetCodes.every((c) => phaseResults[c].provenanceQualified);
  const remLow = allTargetCodes.reduce((s, c) => s + phaseResults[c].remainingInterval!.low, 0);
  const remHigh = allTargetCodes.reduce((s, c) => s + phaseResults[c].remainingInterval!.high, 0);
  const surLow = allTargetCodes.reduce((s, c) => s + (phaseResults[c].surplusInterval?.low ?? 0), 0);
  const surHigh = allTargetCodes.reduce((s, c) => s + (phaseResults[c].surplusInterval?.high ?? 0), 0);

  if (!allProvenanceQualified) {
    return {
      annualNeedKgPerHa,
      status: "SIMULATION_MANUELLE",
      diagnostic: "SIMULATION_NON_QUALIFIEE_SANS_DECISION",
      remainingInterval: { low: remLow, high: remHigh },
      surplusInterval: { low: surLow, high: surHigh },
      phaseResults,
      provenanceQualified: false,
    };
  }

  return {
    annualNeedKgPerHa,
    status:
      remLow === 0 && remHigh === 0
        ? "EQUILIBRE_CONDITIONNEL"
        : remLow <= 0 && remHigh >= 0
          ? "INDETERMINE_CHEVAUCHE_ZERO"
          : "BILAN_QUALIFIE",
    diagnostic:
      remLow === 0 && remHigh === 0
        ? "EQUILIBRE_CONDITIONNEL"
        : remLow <= 0 && remHigh >= 0
          ? "INDETERMINE_CHEVAUCHE_ZERO"
          : remHigh < 0 ? "EXCEDENT_POTENTIEL" : "DEFICIT_A_EXAMINER",
    remainingInterval: { low: remLow, high: remHigh },
    surplusInterval: { low: surLow, high: surHigh },
    phaseResults,
    provenanceQualified: true,
  };
}
