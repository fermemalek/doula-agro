import React, { useState, useMemo, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { ActiveSubstanceInfoButton } from '@/components/ingenieur/ActiveSubstanceInfoButton';
import {
  ShieldAlert,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  HelpCircle,
  ChevronRight,
  Info,
  Calendar,
  Layers,
  FlaskConical,
  Beaker,
  Clock,
  ArrowRight,
  Calculator,
  ListFilter,
  Check,
  Search,
  Droplet,
  Camera,
  CloudRain,
  GitFork,
  Activity,
  Shield,
  X,
  RotateCcw,
} from 'lucide-react';
import { PestVisualGalleryDialog } from './PestVisualGalleryDialog';
import { useTranslation } from '@/lib/i18n';
import {
  CropType,
  GrowthStage,
  ActiveIngredient,
  PestTarget,
  PhytosanitaryEngine,
  SprayApplicationRecord,
  CommercialProductDZ,
  TANK_MIX_ORDER_STEPS,
  TANK_MIX_COMPATIBILITY_RULES,
  getPestVisualAsset,
  checkProductBlockedForGrowthStage,
  checkMultiSpeciesProductStage,
  checkCommercialProductDar,
  SPECIES_LABELS,
  isFruitBearingStage,
  getDefaultPhenologicalStage,
  isExecutedOrAcceptedStatus,
  TreatmentActionRule,
  SystemicType,
  ModeOfActionRecommendation,
} from '@/lib/phyto/engine';
import {
  PHENOLOGICAL_STAGES,
  ACTIVE_INGREDIENTS_DATABASE,
  PEST_TARGETS_DATABASE,
} from '@/lib/phyto/database';
import {
  PHYTO_DATABASE,
  COMMERCIAL_TO_ACTIVE,
  type PhytoCultureKey,
  type PhytoProductInfo,
} from '@/data/phytosanitaires';
import { useAllModuleRecords } from '@/lib/modules-store';
import { useSuppliers } from '@/lib/suppliers-store';
import { matchProductName } from '@/lib/stock-alerts';
import { useRecommendations } from '@/lib/cloud/recommendations';
import { getRainForecast48h, RainForecast48h } from '@/lib/weather-forecast';
import {
  getEstimatedHarvestDateISO,
  computeDaysBeforeHarvest,
  getSavedHarvestDate,
  saveHarvestDate,
  resetSavedHarvestDate,
  syncHarvestDatesFromCloud,
} from '@/lib/safety-checks';

interface PhytoAdvisorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cropGroup?: string; // ex: "oliviers", "pommiers", "nectarinier"
  initialSpecies?: PhytoCultureKey; // "olivier" | "nectarinier" | "pommier"
  selectedSpecies?: PhytoCultureKey[]; // 1 à 3 espèces cochées dans RecommendationForm
  estimatedSprayVolumeL?: number; // Volume cumulé estimé (500 L/parc. Olivier & Pommier, 1000 L/parc. Nectarine)
  plannedDate?: string; // Date planifiée du passage (YYYY-MM-DD) pour calculer exactement le DAR par rapport à la récolte
  onSelectIngredient?: (
    ingredient: ActiveIngredient,
    pest: PestTarget,
    commercialProduct?: PhytoProductInfo,
  ) => void;
}

function normalizePhytoText(s: string | undefined): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function PhytoAdvisorModal({
  open,
  onOpenChange,
  cropGroup = 'nectarinier',
  initialSpecies,
  selectedSpecies,
  estimatedSprayVolumeL,
  plannedDate,
  onSelectIngredient,
}: PhytoAdvisorModalProps) {
  const { lang } = useTranslation();
  const isAr = lang === 'ar';

  // Navigation par onglets
  const [activeTab, setActiveTab] = useState<'advisor' | 'calculator' | 'catalog'>('advisor');

  // Déduire l'espèce normalisée ("olivier" | "pommier" | "nectarinier") depuis initialSpecies ou cropGroup
  const resolvedInitialSpecies: PhytoCultureKey = useMemo(() => {
    if (initialSpecies) return initialSpecies;
    const c = (cropGroup || '').toLowerCase();
    if (c.includes('oliv') || /^p[1-4]$/.test(c)) return 'olivier';
    if (c.includes('pomm') || c.includes('p7') || c.includes('p8')) return 'pommier';
    return 'nectarinier';
  }, [initialSpecies, cropGroup]);

  const initialCrop: CropType = useMemo(() => {
    if (resolvedInitialSpecies === 'olivier') return 'olive';
    if (resolvedInitialSpecies === 'pommier') return 'pomme';
    return 'nectarine';
  }, [resolvedInitialSpecies]);

  const [currentCrop, setCurrentCrop] = useState<CropType>(initialCrop);

  // Suivi des images en erreur pour basculer proprement sur un visuel de secours
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Clé de mémorisation du stade réellement observé par parcelle/groupe cultural
  const observedStageStorageKey = `doula_observed_stage_v1_${(cropGroup || resolvedInitialSpecies).toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`;

  const readObservedStage = (): GrowthStage | null => {
    try {
      const saved = localStorage.getItem(observedStageStorageKey);
      if (saved && PHENOLOGICAL_STAGES.some((s) => s.id === saved)) {
        return saved as GrowthStage;
      }
    } catch {
      // ignore
    }
    return null;
  };

  // Étapes de l'assistant (priorité au stade réellement observé et mémorisé pour la parcelle, sinon défaut calendrier)
  const [selectedStage, setSelectedStage] = useState<GrowthStage>(() =>
    readObservedStage() || getDefaultPhenologicalStage(resolvedInitialSpecies, new Date())
  );
  const [stageIsObserved, setStageIsObserved] = useState<boolean>(() => Boolean(readObservedStage()));
  const [selectedPestId, setSelectedPestId] = useState<string | null>(null);
  const [extraObservations, setExtraObservations] = useState<string[]>([]);
  const [pressureLevel, setPressureLevel] = useState<'legere' | 'moyenne' | 'forte'>('moyenne');
  const [galleryPest, setGalleryPest] = useState<PestTarget | null>(null);

  const isLeaflessStage =
    currentCrop !== 'olive' &&
    (selectedStage === 'dormance' || selectedStage === 'chute_feuilles' || selectedStage === 'post_recolte_chute_feuilles');

  // Arbre de décision agronomique : Contact vs Systémique vs Translaminaire
  const [isRainExpectedSoon, setIsRainExpectedSoon] = useState<boolean>(false);
  const [rainForecast, setRainForecast] = useState<RainForecast48h | null>(null);
  const [isLoadingRain, setIsLoadingRain] = useState<boolean>(false);

  // Synchronisation automatique via météo en direct (ferme Doula Agro) :
  // Si les prévisions météo annoncent >= 20 mm sous 48h, l'option est activée automatiquement.
  useEffect(() => {
    if (!open) return;
    let isMounted = true;
    setIsLoadingRain(true);
    getRainForecast48h()
      .then((data) => {
        if (!isMounted || !data) return;
        setRainForecast(data);
        // Activation automatique selon les données réelles de la station météo
        setIsRainExpectedSoon(data.isContaminatingRain);
      })
      .catch((err) => console.warn('Erreur détection météo 48h:', err))
      .finally(() => {
        if (isMounted) setIsLoadingRain(false);
      });

    return () => {
      isMounted = false;
    };
  }, [open]);
  const [hasVisibleSymptoms, setHasVisibleSymptoms] = useState<boolean>(false);
  const [isRapidShootsGrowth, setIsRapidShootsGrowth] = useState<boolean>(
    selectedStage === 'gonflement_bourgeons' || selectedStage === 'floraison' || selectedStage === 'chute_petales_nouaison' || selectedStage === 'grossissement_fruit'
  );
  // Date de récolte prévisionnelle persistante (localStorage + Supabase) par espèce & campagne
  const [customHarvestDate, setCustomHarvestDate] = useState<string>(() =>
    getEstimatedHarvestDateISO(initialCrop)
  );
  const [harvestSavedFlag, setHarvestSavedFlag] = useState<boolean>(false);
  const [hasCustomSavedHarvest, setHasCustomSavedHarvest] = useState<boolean>(() =>
    Boolean(getSavedHarvestDate(initialCrop))
  );

  // Hydrater depuis Supabase à l'ouverture, puis recharger la date sauvegardée de l'espèce active
  useEffect(() => {
    if (!open) return;
    let active = true;
    void syncHarvestDatesFromCloud().then(() => {
      if (!active) return;
      const resolvedHarvest = getEstimatedHarvestDateISO(currentCrop);
      const saved = getSavedHarvestDate(currentCrop);
      setCustomHarvestDate(resolvedHarvest);
      setHasCustomSavedHarvest(Boolean(saved));
      if (saved) {
        setSelectedStage(getDefaultPhenologicalStage(currentCrop, new Date(), saved));
      }
    });
    return () => {
      active = false;
    };
  }, [open, currentCrop]);

  useEffect(() => {
    const resolvedHarvest = getEstimatedHarvestDateISO(currentCrop);
    const saved = getSavedHarvestDate(currentCrop);
    setCustomHarvestDate(resolvedHarvest);
    setHasCustomSavedHarvest(Boolean(saved));
    setHarvestSavedFlag(false);
    setSelectedStage(getDefaultPhenologicalStage(currentCrop, new Date(), saved || resolvedHarvest));
  }, [currentCrop]);

  const activeSpeciesList: PhytoCultureKey[] = useMemo(() => {
    if (Array.isArray(selectedSpecies) && selectedSpecies.length > 0) {
      return selectedSpecies;
    }
    return [resolvedInitialSpecies];
  }, [selectedSpecies, resolvedInitialSpecies]);

  const isMultiSpecies = activeSpeciesList.length > 1;

  const currentCropAsCultureKey: PhytoCultureKey =
    currentCrop === 'olive' ? 'olivier' : currentCrop === 'pomme' ? 'pommier' : 'nectarinier';

  const speciesStages = useMemo(() => {
    const now = new Date();
    return activeSpeciesList.map((sp) => ({
      species: sp,
      stage:
        sp === currentCropAsCultureKey
          ? selectedStage
          : getDefaultPhenologicalStage(sp, now, getSavedHarvestDate(sp) || getEstimatedHarvestDateISO(sp, '', now)),
    }));
  }, [activeSpeciesList, currentCropAsCultureKey, selectedStage]);

  const referenceDate = useMemo(() => {
    if (plannedDate && /^\d{4}-\d{2}-\d{2}$/.test(plannedDate.trim())) {
      const d = new Date(`${plannedDate.trim()}T12:00:00`);
      if (!Number.isNaN(d.getTime())) return d;
    }
    return new Date();
  }, [plannedDate]);

  const daysBeforeHarvest = useMemo(() => {
    if (isMultiSpecies) {
      const fruitEntries = speciesStages.filter((s) => isFruitBearingStage(s.stage));
      const pool = fruitEntries.length > 0 ? fruitEntries : speciesStages;
      const diffs = pool.map((entry) => {
        const overrideIso =
          entry.species === currentCropAsCultureKey
            ? customHarvestDate
            : getEstimatedHarvestDateISO(entry.species, '', referenceDate);
        return Math.max(0, computeDaysBeforeHarvest(entry.species, referenceDate, overrideIso));
      });
      return diffs.length > 0 ? Math.min(...diffs) : 0;
    }
    const computed = computeDaysBeforeHarvest(currentCrop, referenceDate, customHarvestDate);
    return Math.max(0, computed);
  }, [isMultiSpecies, speciesStages, currentCrop, currentCropAsCultureKey, customHarvestDate, referenceDate]);

  const cumulativeVolumeL = useMemo(() => {
    if (estimatedSprayVolumeL && estimatedSprayVolumeL > 0) return estimatedSprayVolumeL;
    return activeSpeciesList.reduce((sum, sp) => {
      if (sp === 'olivier') return sum + 4 * 500;
      if (sp === 'pommier') return sum + 2 * 500;
      return sum + 2 * 1000;
    }, 0);
  }, [estimatedSprayVolumeL, activeSpeciesList]);

  // État du calculateur de cuve (4 unités effectives : g, kg, mL/cc, L)
  const [tankVolume, setTankVolume] = useState<number>(1000);
  const [calcDose100L, setCalcDose100L] = useState<number>(40);
  const [calcUnit, setCalcUnit] = useState<'g' | 'kg' | 'cc' | 'L'>('cc');

  // Recherche, filtre espèce (multi / all / pommier / nectarinier / olivier) et masquage des produits bloqués (Onglet 3)
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCropFilter, setCatalogCropFilter] = useState<'multi' | 'all' | PhytoCultureKey>(
    isMultiSpecies ? 'multi' : resolvedInitialSpecies
  );
  const [hideBlockedInCatalog, setHideBlockedInCatalog] = useState<boolean>(false);

  // À chaque ouverture de PhytoAdvisorModal, synchroniser Onglet 1 + Onglet 3 sur initialSpecies / multi-espèces
  // et positionner automatiquement le stade phénologique selon la date courante et la date de récolte sauvegardée
  useEffect(() => {
    if (!open) return;
    setCurrentCrop(initialCrop);
    setCatalogCropFilter(isMultiSpecies ? 'multi' : resolvedInitialSpecies);
    const savedOrDef = getSavedHarvestDate(resolvedInitialSpecies) || getEstimatedHarvestDateISO(resolvedInitialSpecies);
    const observed = readObservedStage();
    if (observed) {
      setSelectedStage(observed);
      setStageIsObserved(true);
    } else {
      setSelectedStage(getDefaultPhenologicalStage(resolvedInitialSpecies, new Date(), savedOrDef));
      setStageIsObserved(false);
    }
    setSelectedPestId(null);
  }, [open, initialCrop, resolvedInitialSpecies, isMultiSpecies]);

  useEffect(() => {
    if (isLeaflessStage && isRapidShootsGrowth) {
      setIsRapidShootsGrowth(false);
    }
  }, [isLeaflessStage, isRapidShootsGrowth]);

  // Traitements historiques passés pour détecter les résistances
  const { data: recos = [] } = useRecommendations();
  const modulePhytoRecords = useAllModuleRecords('phytosanitaire');
  const suppliers = useSuppliers();

  // Sélecteur dépliable des spécialités commerciales algériennes (INPV + stock ferme) par matière active
  const [expandedIngredientId, setExpandedIngredientId] = useState<string | null>(null);

  useEffect(() => {
    setExpandedIngredientId(null);
  }, [selectedPestId, currentCrop, selectedStage, open]);

  const getMatchingCommercialProducts = (ingredient: ActiveIngredient) => {
    const normName = normalizePhytoText(ingredient.name);
    const normCommon = normalizePhytoText(ingredient.commonNameFr);
    const tokens = Array.from(
      new Set(
        [normName, normCommon, ...normName.split(/[/+,()]/), ...normCommon.split(/[/+,()]/)]
          .map((t) => t.trim())
          .filter((t) => t.length >= 4),
      ),
    );
    const isCopper = normName.includes('cuivre') || normCommon.includes('cuivre');
    const isSulfur = normName.includes('soufre') || normCommon.includes('soufre');
    const isOil = normName.includes('paraffine') || normName.includes('huile') || normCommon.includes('huile');

    const seenNames = new Set<string>();
    const results: Array<{
      prod: PhytoProductInfo;
      stockQty: number;
      stockUnit: string;
      stageCheck: { blocked: boolean; reason?: string };
      darCheck: { blocked: boolean; darDays: number; reason?: string };
    }> = [];

    for (const prod of PHYTO_DATABASE) {
      // 1. Filtrer par espèce(s) sélectionnée(s)
      const allowedForSpecies = isMultiSpecies
        ? !prod.cultures || prod.cultures.length === 0 || activeSpeciesList.every((sp) => prod.cultures!.includes(sp))
        : !prod.cultures || prod.cultures.length === 0 || prod.cultures.includes(currentCropAsCultureKey);
      if (!allowedForSpecies) continue;

      // 2. Correspondance sur matiereActive / COMMERCIAL_TO_ACTIVE / nom commercial
      const mapped = COMMERCIAL_TO_ACTIVE[prod.name];
      const normProdActive = normalizePhytoText(prod.matiereActive || mapped?.activeFr || '');
      const normProdName = normalizePhytoText(prod.name);

      let matchesActive = false;
      if (isCopper) {
        matchesActive =
          normProdActive.includes('cuivre') ||
          normProdName.includes('bordelaise') ||
          normProdName.includes('cuprox') ||
          normProdName.includes('nordox') ||
          normProdName.includes('kocide') ||
          normProdName.includes('nucop') ||
          normProdName.includes('curenox');
      } else if (isSulfur) {
        matchesActive = normProdActive.includes('soufre') || normProdName.includes('soufre');
      } else if (isOil) {
        matchesActive = normProdActive.includes('paraffine') || normProdActive.includes('huile');
      } else if (normProdActive) {
        matchesActive = tokens.some(
          (tok) => normProdActive.includes(tok) || (normProdActive.length >= 5 && tok.includes(normProdActive)),
        );
      }

      if (!matchesActive) continue;

      const dedupKey = normalizePhytoText(prod.name);
      if (seenNames.has(dedupKey)) continue;
      seenNames.add(dedupKey);

      // 3. Stock réel ferme (Agrimax / Fournisseurs)
      const stockMatches = suppliers.filter((s) => matchProductName(s.productName, prod.name));
      const stockQty = stockMatches.reduce((sum, s) => sum + Math.max(0, s.quantity - (s.consumed || 0)), 0);
      const stockUnit = stockMatches[0]?.unit || 'L/kg';

      // 4. Vérification blocage stade phénologique + DAR individuel de la spécialité commerciale
      const stageCheck = isMultiSpecies
        ? checkMultiSpeciesProductStage(prod, speciesStages)
        : checkProductBlockedForGrowthStage(prod, selectedStage);
      const isOliveContext = currentCrop === 'olive' || (isMultiSpecies && activeSpeciesList.includes('olivier'));
      const darCheck = checkCommercialProductDar(prod.dar, prod.codeGroup || ingredient.codeGroup, daysBeforeHarvest, isOliveContext);

      results.push({ prod, stockQty, stockUnit, stageCheck, darCheck });
    }

    // Tri : 1) Non bloqués (DAR & stade) en premier, 2) En stock ferme, 3) Validés INPV/FITO, 4) Alphabétique
    results.sort((a, b) => {
      const aBlocked = a.darCheck.blocked || a.stageCheck.blocked ? 1 : 0;
      const bBlocked = b.darCheck.blocked || b.stageCheck.blocked ? 1 : 0;
      if (aBlocked !== bBlocked) return aBlocked - bBlocked;
      const aInStock = a.stockQty > 0 ? 1 : 0;
      const bInStock = b.stockQty > 0 ? 1 : 0;
      if (aInStock !== bInStock) return bInStock - aInStock;
      if (aInStock && bInStock && a.stockQty !== b.stockQty) return b.stockQty - a.stockQty;
      const aVal = a.prod.validationStatus === 'validated' ? 1 : 0;
      const bVal = b.prod.validationStatus === 'validated' ? 1 : 0;
      if (aVal !== bVal) return bVal - aVal;
      return a.prod.name.localeCompare(b.prod.name);
    });

    return results;
  };

  const historyLogs: SprayApplicationRecord[] = useMemo(() => {
    const logs: SprayApplicationRecord[] = [];
    const handledRecoIds = new Set<string>();
    const seenLogKeys = new Set<string>();

    // Pré-indexer la date réelle d'exécution par reco_id depuis module_records
    const moduleDateByRecoId = new Map<string, string>();
    for (const rec of modulePhytoRecords) {
      const rAny = rec as any;
      if (!rAny?.reco_id) continue;
      const d = String(rAny.executed_at || rAny.executedAt || rAny.date || rAny.scheduled_at || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        moduleDateByRecoId.set(rAny.reco_id, d);
      }
    }

    // 1. Extraire UNIQUEMENT depuis les recommandations réellement EXÉCUTÉES ou ACCEPTÉES (jamais "envoyee" / "pending")
    for (const r of recos) {
      if (r.kind === 'phytosanitaire') {
        if (!isExecutedOrAcceptedStatus(r.status)) continue;

        const payload = (r.payload || {}) as any;
        const cropList = Array.isArray(payload.crop_group)
          ? payload.crop_group
          : payload.crop_group
            ? [payload.crop_group]
            : [];
        const parcelText = (r.parcel_ids || []).join(' ').toLowerCase();
        const titleText = (r.title || '').toLowerCase();
        const combinedCropText = `${cropList.join(' ').toLowerCase()} ${parcelText} ${titleText}`;

        // Ne compter que les traitements de la même culture (incluant NABLARA / REDIX 25 pour Nectarine)
        const matchesCrop =
          (cropList.length === 0 && !parcelText) ||
          (currentCrop === 'olive' && (combinedCropText.includes('oliv') || /\bp[1-4]\b/.test(combinedCropText))) ||
          (currentCrop === 'pomme' && (combinedCropText.includes('pomm') || /\bp[7-8]\b/.test(combinedCropText))) ||
          (currentCrop === 'nectarine' &&
            (combinedCropText.includes('pech') ||
              combinedCropText.includes('pêch') ||
              combinedCropText.includes('nectar') ||
              combinedCropText.includes('nablara') ||
              combinedCropText.includes('redix') ||
              /\bp[5-6]\b/.test(combinedCropText)));
        if (!matchesCrop) continue;

        // Ignorer les recommandations supprimées localement ou marquées comme effacées
        try {
          const rawDismissed = localStorage.getItem("doula_dismissed_phyto_history");
          if (rawDismissed && (rawDismissed.includes(r.id) || (payload.program?.products && JSON.stringify(payload.program.products).toLowerCase().includes('luna')))) {
            continue;
          }
        } catch { }

        handledRecoIds.add(r.id);

        const prog = payload.program || {};
        const products = Array.isArray(prog.products)
          ? prog.products
          : Array.isArray(payload.products)
            ? payload.products
            : [];
        const appDate = String(moduleDateByRecoId.get(r.id) || prog.date || r.created_at).slice(0, 10);
        for (const p of products) {
          const pName = (p.product || p.name || '').toLowerCase();
          const matchIng = ACTIVE_INGREDIENTS_DATABASE.find(
            ing => pName && (pName.includes(ing.name.toLowerCase()) || ing.commonNameFr.toLowerCase().includes(pName))
          );
          if (matchIng) {
            const lk = `${appDate}|${matchIng.id}|${currentCrop}`;
            if (seenLogKeys.has(lk)) continue;
            seenLogKeys.add(lk);
            logs.push({
              id: r.id,
              parcelId: (r.parcel_ids && r.parcel_ids[0]) || 'all',
              crop: currentCrop,
              date: appDate,
              targetPestId: selectedPestId || 'unknown',
              activeIngredientId: matchIng.id,
              codeGroup: matchIng.codeGroup,
              multiCodes: matchIng.multiCodes,
              status: r.status,
            });
          }
        }
      }
    }

    // 2. Extraire depuis les exécutions réelles (modules parcelles) — sans dupliquer les recos déjà comptées
    for (const rec of modulePhytoRecords) {
      const rAny = rec as any;
      if (rAny.reco_id && handledRecoIds.has(rAny.reco_id)) continue;
      if (rec.status && !isExecutedOrAcceptedStatus(rec.status) && String(rec.status).toLowerCase() !== 'planifie') {
        continue;
      }
      const pName = ((rec.product_name || rec.product || rec.payload?.product_name || '') as string).toLowerCase();
      const matchIng = ACTIVE_INGREDIENTS_DATABASE.find(
        ing => pName && (pName.includes(ing.name.toLowerCase()) || ing.commonNameFr.toLowerCase().includes(pName))
      );
      if (matchIng) {
        const modDate = String(rAny.executed_at || rAny.executedAt || rec.date || new Date().toISOString()).slice(0, 10);
        const lk = `${modDate}|${matchIng.id}|${currentCrop}`;
        if (seenLogKeys.has(lk)) continue;
        seenLogKeys.add(lk);
        logs.push({
          id: rec.id,
          parcelId: rec.parcel_id || rec.parcelId || 'all',
          crop: currentCrop,
          date: modDate,
          targetPestId: selectedPestId || 'unknown',
          activeIngredientId: matchIng.id,
          codeGroup: matchIng.codeGroup,
          multiCodes: matchIng.multiCodes,
          status: rec.status
            ? String(rec.status)
            : rAny.executed_at || rAny.executedAt
              ? 'executed'
              : rAny.scheduled_at
                ? 'planifie'
                : 'executed',
        });
      }
    }

    return logs;
  }, [recos, modulePhytoRecords, currentCrop, selectedPestId]);

  // Bioagresseurs éligibles au stade phénologique sélectionné
  const [pestCategoryFilter, setPestCategoryFilter] = useState<'all' | 'insectes' | 'maladies'>('all');

  const eligiblePests = useMemo(() => {
    return PhytosanitaryEngine.getEligiblePests(PEST_TARGETS_DATABASE, currentCrop, selectedStage);
  }, [currentCrop, selectedStage]);

  const countInsectes = useMemo(() => {
    return eligiblePests.filter(p => p.category === 'insecte' || p.category === 'acarien').length;
  }, [eligiblePests]);

  const countMaladies = useMemo(() => {
    return eligiblePests.filter(p => p.category === 'champignon' || p.category === 'bacterie').length;
  }, [eligiblePests]);

  const displayedPests = useMemo(() => {
    if (pestCategoryFilter === 'insectes') {
      return eligiblePests.filter(p => p.category === 'insecte' || p.category === 'acarien');
    }
    if (pestCategoryFilter === 'maladies') {
      return eligiblePests.filter(p => p.category === 'champignon' || p.category === 'bacterie');
    }
    return eligiblePests;
  }, [eligiblePests, pestCategoryFilter]);

  // Si aucun bioagresseur sélectionné, sélectionner le premier par défaut
  const activePest = useMemo(() => {
    if (!selectedPestId && eligiblePests.length > 0) {
      return eligiblePests[0];
    }
    return eligiblePests.find(p => p.id === selectedPestId) || eligiblePests[0] || null;
  }, [selectedPestId, eligiblePests]);

  const isFruitStage = useMemo(
    () =>
      isMultiSpecies
        ? speciesStages.some((s) => isFruitBearingStage(s.stage))
        : isFruitBearingStage(selectedStage),
    [isMultiSpecies, speciesStages, selectedStage]
  );

  // Conditions terrain pour l'arbre de décision Contact vs Systémique + DAR automatique (y compris Huile d'Olive 28j)
  const actionConditions: TreatmentActionRule = useMemo(() => ({
    isRainExpectedSoon,
    hasVisibleSymptoms,
    isRapidShootsGrowth,
    daysBeforeHarvest,
    oliveDestination: currentCrop === 'olive' || (isMultiSpecies && activeSpeciesList.includes('olivier')) ? 'huile' : undefined,
    growthStage: isFruitStage ? 'grossissement_fruit' : selectedStage,
  }), [isRainExpectedSoon, hasVisibleSymptoms, isRapidShootsGrowth, daysBeforeHarvest, currentCrop, isMultiSpecies, activeSpeciesList, isFruitStage, selectedStage]);

  const modeRecommendation: ModeOfActionRecommendation = useMemo(() => {
    return PhytosanitaryEngine.recommendModeOfAction(actionConditions);
  }, [actionConditions]);

  // Évaluation scientifique des matières actives (IRAC / FRAC) avec recommandation situationnelle, sécurité abeilles & multi-espèces
  const evaluatedOptions = useMemo(() => {
    if (!activePest) return [];
    return PhytosanitaryEngine.evaluateTreatmentOptions({
      targetPest: activePest,
      parcelHistory: historyLogs,
      allIngredients: ACTIVE_INGREDIENTS_DATABASE,
      currentSeasonYear: referenceDate.getFullYear(),
      currentDate: referenceDate,
      conditions: actionConditions,
      growthStage: selectedStage,
      crop: currentCrop,
      selectedSpecies: isMultiSpecies ? activeSpeciesList : undefined,
      speciesStages: isMultiSpecies ? speciesStages : undefined,
    });
  }, [activePest, historyLogs, actionConditions, selectedStage, currentCrop, isMultiSpecies, activeSpeciesList, speciesStages]);

  // Calcul du dosage pour la cuve
  const tankCalculation = useMemo(() => {
    return PhytosanitaryEngine.calculateTankMixDosage({
      tankVolumeL: tankVolume,
      dosePerHlNum: calcDose100L,
      unit: calcUnit,
    });
  }, [tankVolume, calcDose100L, calcUnit]);

  // Filtrage du catalogue officiel (165 spécialités PHYTO_DATABASE) par espèce, recherche, blocage stade & DAR
  const filteredCatalog = useMemo(() => {
    const isOliveCatalog = currentCrop === 'olive' || (isMultiSpecies && activeSpeciesList.includes('olivier'));
    return PHYTO_DATABASE
      .map((prod) => ({
        prod,
        stageCheck:
          isMultiSpecies && catalogCropFilter === 'multi'
            ? checkMultiSpeciesProductStage(prod, speciesStages)
            : checkProductBlockedForGrowthStage(prod, selectedStage),
        darCheck: checkCommercialProductDar(prod.dar, prod.codeGroup, daysBeforeHarvest, isOliveCatalog),
      }))
      .filter(({ prod, stageCheck }) => {
        if (hideBlockedInCatalog && stageCheck.blocked) return false;
        const matchCrop =
          catalogCropFilter === 'multi'
            ? Boolean(prod.cultures && activeSpeciesList.every((sp) => prod.cultures!.includes(sp)))
            : catalogCropFilter === 'all'
              ? true
              : !prod.cultures || prod.cultures.length === 0 || prod.cultures.includes(catalogCropFilter);
        if (!matchCrop) return false;
        if (!catalogSearch.trim()) return true;
        const q = catalogSearch.toLowerCase();
        return (
          prod.name.toLowerCase().includes(q) ||
          (prod.matiereActive || '').toLowerCase().includes(q) ||
          (prod.matiereActiveAr || '').toLowerCase().includes(q) ||
          (prod.codeGroup || '').toLowerCase().includes(q) ||
          (prod.homologation || '').toLowerCase().includes(q) ||
          prod.cible.toLowerCase().includes(q)
        );
      });
  }, [catalogCropFilter, catalogSearch, selectedStage, hideBlockedInCatalog]);

  // Fermer avec la touche Échap lorsque la modale est ouverte
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !galleryPest) {
        e.stopPropagation();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, galleryPest, onOpenChange]);

  if (!open || typeof document === 'undefined') return null;

  return ReactDOM.createPortal(
    <>
      <div
        role="dialog"
        aria-modal="true"
        onClick={() => onOpenChange(false)}
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed inset-0 z-[9999] pointer-events-auto flex items-center justify-center bg-black/75 backdrop-blur-xs p-2 sm:p-4 animate-in fade-in-0 duration-150"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          dir={isAr ? 'rtl' : 'ltr'}
          className="relative pointer-events-auto w-full max-w-4xl max-h-[94vh] overflow-y-auto overflow-x-hidden overscroll-contain bg-card text-card-foreground p-0 rounded-3xl shadow-2xl border"
        >
          {/* En-tête avec bannière scientifique */}
          <div className="bg-gradient-to-r from-emerald-600 via-teal-700 to-sky-700 text-white p-5 rounded-t-3xl relative">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label={isAr ? "إغلاق" : "Fermer"}
              className="absolute top-3.5 right-3.5 rtl:right-auto rtl:left-3.5 h-8 w-8 rounded-full bg-black/25 hover:bg-black/45 text-white flex items-center justify-center transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-9 rtl:pr-0 rtl:pl-9">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-white/15 backdrop-blur-md flex items-center justify-center shadow-inner shrink-0">
                  <Sparkles className="h-6 w-6 text-amber-300" />
                </div>
                <div>
                  <h3 className="text-base font-black tracking-wide flex flex-wrap items-center gap-2">
                    <span>
                      {isAr ? "دليل الحماية النباتية وإدارة المقاومة" : "Moteur Phytosanitaire & Gestion de la Résistance"}{" "}
                      <span dir="ltr" className="inline-block whitespace-nowrap">(IRAC / FRAC)</span>
                    </span>
                    <span dir="ltr" className="inline-block whitespace-nowrap text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/20 border border-white/30">
                      FRAC • IRAC
                    </span>
                  </h3>
                  <p className="text-xs text-white/80 mt-0.5">
                    {isAr
                      ? "نظام علمي ذكي لكسر المقاومة، تناوب مجاميع الأثر، والتحكم في خلطات الصهريج (Tank Mix)"
                      : "Filtrage phénologique, alternance obligatoire, statut multi-site et calcul de bouillie"}
                  </p>
                </div>
              </div>

              {/* Sélecteur d'onglets */}
              <div className="flex bg-black/20 p-1 rounded-xl backdrop-blur-md border border-white/10 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setActiveTab('advisor')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${activeTab === 'advisor' ? 'bg-white text-emerald-900 shadow-sm' : 'text-white/80 hover:text-white'
                    }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{isAr ? "دليل المقاومة" : "Assistant Phyto"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('calculator')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${activeTab === 'calculator' ? 'bg-white text-emerald-900 shadow-sm' : 'text-white/80 hover:text-white'
                    }`}
                >
                  <Calculator className="h-3.5 w-3.5" />
                  <span>{isAr ? "حاسبة الصهريج" : "Cuve & Mélange"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('catalog')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${activeTab === 'catalog' ? 'bg-white text-emerald-900 shadow-sm' : 'text-white/80 hover:text-white'
                    }`}
                >
                  <ListFilter className="h-3.5 w-3.5" />
                  <span>{isAr ? "الأدوية في الجزائر" : "Produits DZ"}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-5 text-xs w-full max-w-full overflow-x-hidden">
            {/* ========================================================= */}
            {/* ONGLET 1 : ASSISTANT PHYTOSANITAIRE IRAC / FRAC           */}
            {/* ========================================================= */}
            {activeTab === 'advisor' && (
              <div className="space-y-5">
                {/* SÉLECTEUR D'ESPÈCE ACTIVE (Olivier / Pommier / Nectarinier) */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl border bg-muted/25">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                      {isAr ? "🌳 المحصول النشط :" : "🌳 Espèce active :"}
                    </span>
                    <span className="text-xs font-black text-emerald-700 dark:text-emerald-400">
                      {currentCrop === 'olive'
                        ? isAr ? "الزيتون (Olivier)" : "Olivier"
                        : currentCrop === 'pomme'
                          ? isAr ? "التفاح (Pommier)" : "Pommier"
                          : isAr ? "النكتارين / الخوخ (Nectarinier)" : "Nectarinier / Pêcher"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([
                      { id: 'olive' as const, icon: '🫒', fr: 'Olivier', ar: 'زيتون' },
                      { id: 'pomme' as const, icon: '🍎', fr: 'Pommier', ar: 'تفاح' },
                      { id: 'nectarine' as const, icon: '🍑', fr: 'Nectarinier', ar: 'نكتارين' },
                    ]).map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => {
                          setCurrentCrop(sp.id);
                          setSelectedPestId(null);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1 cursor-pointer ${currentCrop === sp.id
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-background text-muted-foreground border-input hover:bg-muted'
                          }`}
                      >
                        <span>{sp.icon}</span>
                        <span>{isAr ? sp.ar : sp.fr}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Bannière Multi-espèces + Volume cumulé (1 seul pulvérisateur) */}
                {isMultiSpecies && (
                  <div className="rounded-2xl border-2 border-indigo-500/40 bg-indigo-500/10 p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 text-white px-3 py-1 text-[11px] font-black shadow-xs">
                        🔀 {isAr ? `معاملة مشتركة (${activeSpeciesList.length} أصناف)` : `Traitement commun (${activeSpeciesList.length} espèces)`}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeSpeciesList.map((sp) => (
                          <span
                            key={sp}
                            className="inline-flex items-center gap-1 rounded-full bg-background border border-indigo-500/30 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800 dark:text-indigo-200"
                          >
                            {SPECIES_LABELS[sp].icon} {isAr ? SPECIES_LABELS[sp].ar : SPECIES_LABELS[sp].fr}
                          </span>
                        ))}
                      </div>
                    </div>
                    <p className="text-[11px] text-indigo-900 dark:text-indigo-200 leading-relaxed">
                      {isAr
                        ? "التصفية بالتقاطع الإجباري : تُعرض فقط المواد المعتمدة لجميع الأصناف المختارة، مع تطبيق أشد قاعدة أمان (الحظر عند أدنى طور حساس وأطول فترة أمان DAR تشمل 28 يوماً لزيت الزيتون)."
                        : "Filtrage par INTERSECTION stricte : seules les spécialités homologuées sur TOUTES les espèces sélectionnées sont proposées, avec application de la règle la plus stricte (stade bloquant + DAR le plus long dont 28 j Huile d'Olive)."}
                    </p>
                    <div className="rounded-xl bg-background/80 border border-indigo-500/25 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-foreground">
                        🚜 {isAr ? "الحجم التراكمي التقديري للصهريج (رشاش واحد بالمزرعة) :" : "Volume cumulé estimé (contrainte 1 seul pulvérisateur) :"}
                      </span>
                      <span dir="ltr" className="inline-block font-mono font-black text-indigo-700 dark:text-indigo-300">
                        {cumulativeVolumeL.toLocaleString('fr-FR')} L
                      </span>
                      <span className="text-[10px] text-muted-foreground w-full">
                        {isAr
                          ? "المرجع : 500 لتر / قطعة (زيتون وتفاح) · 1000 لتر / قطعة (نكتارين)"
                          : "Référence : 500 L/parcelle (Olivier & Pommier) · 1 000 L/parcelle (Nectarine)"}
                      </span>
                    </div>
                  </div>
                )}

                {/* ÉTAPE 1 : CHOIX DU STADE PHÉNOLOGIQUE */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="font-black text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <span>1️⃣</span> {isAr ? "المرحلة الفينولوجية الحالية للشجرة" : "Stade Phénologique de l'arbre"}
                    </label>
                    <span className="text-[11px] font-bold text-primary">
                      {PHENOLOGICAL_STAGES.find(s => s.id === selectedStage)?.icon}{" "}
                      {isAr
                        ? PHENOLOGICAL_STAGES.find(s => s.id === selectedStage)?.labelAr
                        : PHENOLOGICAL_STAGES.find(s => s.id === selectedStage)?.labelFr}
                      <span className="ml-1.5 text-[9px] font-semibold px-1.5 py-0.5 rounded-full border border-primary/30 bg-primary/10">
                        {stageIsObserved
                          ? (isAr ? "مرصود ومُثبّت" : "Observé & mémorisé")
                          : (isAr ? "افتراضي حسب التقويم" : "Estimation calendrier")}
                      </span>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-1.5">
                    {PHENOLOGICAL_STAGES.filter((st) => !(currentCrop === 'olive' && st.id === 'chute_feuilles')).map((st) => {
                      const isSelected = selectedStage === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => {
                            setSelectedStage(st.id);
                            setStageIsObserved(true);
                            try {
                              localStorage.setItem(observedStageStorageKey, st.id);
                            } catch {
                              // ignore
                            }
                            setSelectedPestId(null);
                          }}
                          className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all min-h-[72px] ${isSelected
                            ? "border-primary bg-primary/10 text-primary font-black shadow-xs ring-2 ring-primary/20 scale-102"
                            : "border-input bg-background hover:bg-muted/60 text-muted-foreground"
                            }`}
                        >
                          <span className="text-xl">{st.icon}</span>
                          <span className="text-[10px] font-bold mt-1 leading-tight text-center line-clamp-2">
                            {isAr ? st.labelAr : st.labelFr}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* ÉTAPE 2 : CHOIX DU BIOAGRESSEUR ÉLIGIBLE (AVEC VRAIES PHOTOS DE TERRAIN & ONGLETS INSECTES / MALADIES) */}
                <div className="border rounded-2xl p-4 bg-muted/20 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-1 border-b">
                    <label className="font-black text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <span>2️⃣</span> {isAr ? "الآفة أو المرض الملاحظ في هذا الطور" : "Bioagresseur / Maladie détecté(e)"}
                      <span className="text-[10px] font-normal lowercase text-muted-foreground">
                        ({eligiblePests.length} {isAr ? "محتمل" : "observable(s)"})
                      </span>
                    </label>

                    {/* Onglets de filtrage : Tout / Insectes / Maladies */}
                    <div className="flex items-center gap-1.5 bg-background/80 p-1 rounded-xl border">
                      <button
                        type="button"
                        onClick={() => setPestCategoryFilter('all')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${pestCategoryFilter === 'all'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                          }`}
                      >
                        {isAr ? `الكل ${eligiblePests.length}` : `Tout ${eligiblePests.length}`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPestCategoryFilter('insectes')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${pestCategoryFilter === 'insectes'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                          }`}
                      >
                        {isAr ? `حشرات ${countInsectes}` : `Insectes ${countInsectes}`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPestCategoryFilter('maladies')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${pestCategoryFilter === 'maladies'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                          }`}
                      >
                        {isAr ? `أمراض ${countMaladies}` : `Maladies ${countMaladies}`}
                      </button>
                    </div>
                  </div>

                  {displayedPests.length === 0 ? (
                    <p className="text-center py-6 text-muted-foreground italic text-xs">
                      {isAr
                        ? "لا توجد آفات مطابقة لهذا التصنيف في هذا الطور الفينولوجي."
                        : "Aucun bioagresseur dans cette catégorie pour ce stade végétatif."}
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                      {displayedPests.map((pest) => {
                        const isSelected = activePest?.id === pest.id;
                        const isInsect = pest.category === 'insecte' || pest.category === 'acarien';

                        return (
                          <div
                            key={pest.id}
                            onClick={() => setSelectedPestId(pest.id)}
                            className={`group cursor-pointer rounded-2xl border overflow-hidden transition-all duration-200 bg-card hover:shadow-md flex flex-col justify-between ${isSelected
                              ? "border-primary ring-2 ring-primary/40 shadow-md scale-101 bg-primary/5"
                              : "border-input hover:border-primary/50 hover:bg-muted/30"
                              }`}
                          >
                            {/* Image réelle de terrain (avec repli propre sans icône cassée) */}
                            <div className="relative aspect-[16/10] w-full bg-gradient-to-br from-emerald-900/15 via-slate-900/10 to-amber-900/15 overflow-hidden flex items-center justify-center">
                              {!failedImages[pest.id] ? (
                                <img
                                  src={getPestVisualAsset(pest)}
                                  alt={pest.nameScientific}
                                  onError={() => setFailedImages((prev) => ({ ...prev, [pest.id]: true }))}
                                  className="w-full h-full object-cover object-center group-hover:scale-102 transition-transform duration-300"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="flex flex-col items-center justify-center p-3 text-center gap-1">
                                  <span className="text-2xl">{isInsect ? '🐛' : '🍄'}</span>
                                  <span dir="ltr" className="text-[10px] font-semibold italic text-muted-foreground truncate max-w-full">
                                    {pest.nameScientific}
                                  </span>
                                </div>
                              )}

                              {/* Badge catégorie (Insecte en rouge, Maladie en orange) */}
                              <span className={`absolute top-2 left-2 text-[9px] font-black uppercase px-2 py-0.5 rounded-full shadow-sm backdrop-blur-xs text-white ${isInsect ? 'bg-rose-600/90' : 'bg-amber-600/90'
                                }`}>
                                {isInsect ? (isAr ? "حشرة" : "Insecte") : (isAr ? "مرض" : "Maladie")}
                              </span>

                              {/* Actions / Sélection en haut à droite */}
                              <div className="absolute top-2 right-2 flex items-center gap-1">
                                <button
                                  type="button"
                                  title={isAr ? "معاينة الفحص الميداني الكامل" : "Agrandir & diagnostic complet"}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setGalleryPest(pest);
                                  }}
                                  className="p-1.5 rounded-full bg-black/50 hover:bg-black/75 text-white backdrop-blur-xs transition-colors shadow-xs"
                                >
                                  <Camera className="h-3 w-3" />
                                </button>
                                {isSelected && (
                                  <div className="p-1 rounded-full bg-primary text-primary-foreground shadow-xs">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Libellé de la fiche */}
                            <div className="p-2.5 flex-1 flex flex-col justify-between">
                              <div>
                                <p className="font-bold text-xs sm:text-sm leading-snug line-clamp-2 text-foreground">
                                  {isAr ? pest.nameAr : pest.nameFr}
                                </p>
                                <p className="text-[10px] text-muted-foreground italic font-serif truncate mt-0.5">
                                  {pest.nameScientific}
                                </p>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Fiche descriptive du bioagresseur sélectionné avec bouton galerie visuelle */}
                  {activePest && (
                    <div className="p-3.5 rounded-xl bg-background border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-muted-foreground shadow-xs">
                      <div className="flex items-start gap-2.5">
                        <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                        <div>
                          <p className="text-[11px] leading-relaxed">
                            <strong className="text-foreground">{isAr ? "الأعراض والتشخيص : " : "Symptômes & Diagnostic : "}</strong>
                            {isAr ? activePest.descriptionAr : activePest.descriptionFr}
                          </p>
                          <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono mt-0.5 flex flex-wrap items-center gap-2">
                            <span>{activePest.nameScientific}</span>
                            {activePest.nameScientific && (
                              <a
                                href={`https://gd.eppo.int/search?k=${encodeURIComponent(activePest.nameScientific)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-sans font-bold text-sky-700 dark:text-sky-300 underline hover:opacity-80"
                              >
                                🔗 {isAr ? "معرض OEPP / EPPO" : "Galerie OEPP / EPPO"}
                              </a>
                            )}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setGalleryPest(activePest)}
                        className="shrink-0 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary font-bold text-xs transition-all shadow-xs"
                      >
                        <Camera className="h-4 w-4" />
                        <span>{isAr ? "معاينة الأعراض (3 مستويات)" : "Galerie visuelle & Diagnostic"}</span>
                      </button>
                    </div>
                  )}

                  {/* Observations multiples de terrain (sans génération automatique de mélange) */}
                  <div className="rounded-xl border bg-background/70 p-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="text-[10px] font-extrabold uppercase text-muted-foreground">
                        📝 {isAr ? "ملاحظات حقلية إضافية (دون خلط تلقائي)" : "Observations complémentaires terrain (sans mélange auto)"}
                      </span>
                      {extraObservations.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExtraObservations([])}
                          className="text-[10px] font-bold text-primary underline"
                        >
                          {isAr ? "مسح" : "Effacer"}
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        ...(currentCrop === 'olive'
                          ? [{ id: 'defoliation_inhabituelle', fr: 'Défoliation inhabituelle (Olivier)', ar: 'تساقط غير طبيعي للأوراق (زيتون)' }]
                          : []),
                        ...eligiblePests.slice(0, 6).map((p) => ({ id: p.id, fr: p.nameFr, ar: p.nameAr })),
                      ].map((obs) => {
                        const checked = extraObservations.includes(obs.id);
                        return (
                          <button
                            key={obs.id}
                            type="button"
                            onClick={() =>
                              setExtraObservations((prev) =>
                                prev.includes(obs.id) ? prev.filter((x) => x !== obs.id) : [...prev, obs.id]
                              )
                            }
                            className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition ${checked
                              ? 'bg-amber-500/15 border-amber-500 text-amber-800 dark:text-amber-200'
                              : 'bg-background border-input text-muted-foreground hover:bg-muted'
                              }`}
                          >
                            {checked ? '✓ ' : '+ '}
                            {isAr ? obs.ar : obs.fr}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* ARBRE DE DÉCISION AGRONOMIQUE : CONTACT VS SYSTÉMIQUE */}
                {activePest && (
                  <div className="rounded-2xl border-2 border-emerald-500/30 bg-emerald-500/5 p-4 space-y-3.5 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-500/20 pb-2">
                      <div className="flex items-center gap-2">
                        <div className="h-8 w-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                          <GitFork className="h-4 w-4" />
                        </div>
                        <div>
                          <h4 className="font-black text-xs text-foreground flex items-center gap-1.5">
                            <span>{isAr ? "شجرة القرار الحقلي : مبيد ملامسة أم جهازي ؟" : "Arbre de Décision : Contact vs Systémique"}</span>
                            <span className="text-[9px] uppercase px-2 py-0.5 rounded-full bg-emerald-600 text-white font-black">
                              {modeRecommendation.dominantReason.toUpperCase()}
                            </span>
                          </h4>
                          <p className="text-[10px] text-muted-foreground">
                            {isAr ? "تحديد النمط الفيزيولوجي الأنسب وفق معطيات الطقس، حالة الشجرة وطور الإصابة" : "Orientation automatique selon météo, croissance foliaire et statut infectieux"}
                          </p>
                        </div>
                      </div>

                      {/* Badge du mode recommandé */}
                      <div className="flex items-center gap-1.5">
                        {modeRecommendation.recommendedType.map(t => (
                          <span
                            key={t}
                            className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-xl shadow-xs border ${t === 'contact'
                              ? 'bg-sky-500 text-white border-sky-600'
                              : t === 'systemique'
                                ? 'bg-purple-600 text-white border-purple-700'
                                : 'bg-teal-600 text-white border-teal-700'
                              }`}
                          >
                            {t === 'contact' ? (isAr ? '🛡️ ملامسة' : '🛡️ Contact') : t === 'systemique' ? (isAr ? '🔄 جهازي' : '🔄 Systémique') : (isAr ? '🍃 عابر للصفائح' : '🍃 Translaminaire')}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Les 4 bascules de terrain */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                      {/* Bloc 1 : Pluie détectée automatiquement (ferme Benhar — Djelfa, sans case manuelle) */}
                      <div
                        className={`p-2.5 rounded-xl border text-left transition-all flex items-start gap-2.5 relative ${isRainExpectedSoon
                          ? 'bg-sky-500/15 border-sky-500 text-sky-900 dark:text-sky-200 ring-1 ring-sky-500'
                          : 'bg-background border-input text-muted-foreground'
                          }`}
                      >
                        <CloudRain className={`h-4 w-4 shrink-0 mt-0.5 ${isRainExpectedSoon ? 'text-sky-600' : 'text-muted-foreground'}`} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <p className="text-[11px] font-bold leading-tight">
                              {isAr ? "أمطار المزرعة (آلي)" : "Pluie ferme (auto)"}
                            </p>
                            {rainForecast !== null && (
                              <span className={`text-[8.5px] px-1.5 py-0.5 rounded font-mono font-bold leading-none ${rainForecast.isContaminatingRain
                                ? 'bg-sky-600 text-white'
                                : 'bg-muted text-muted-foreground'
                                }`}>
                                {rainForecast.totalMm} mm
                              </span>
                            )}
                          </div>
                          <p className="text-[9px] opacity-80 mt-0.5">
                            {isRainExpectedSoon
                              ? (isAr ? "خطر غسيل — يُنصح بتأجيل الرش أو التحقق من أجل الجفاف" : "Risque de lessivage — report conseillé selon délai sans pluie")
                              : (isAr ? "بن نهار — الجلفة (إحداثيات ثابتة)" : "Benhar — Djelfa (coordonnées fixes)")}
                          </p>
                          <div className="mt-1 flex items-center gap-1 text-[8px]">
                            {isLoadingRain ? (
                              <span className="text-muted-foreground italic flex items-center gap-1">
                                <span className="animate-spin inline-block">⏳</span> {isAr ? "فحص الطقس..." : "Lecture météo..."}
                              </span>
                            ) : rainForecast ? (
                              <span className={rainForecast.isContaminatingRain ? "text-sky-700 dark:text-sky-300 font-semibold" : "text-muted-foreground"}>
                                ⚡ {isAr ? "مكتشف آلياً" : "Détection auto"} : {rainForecast.totalMm} mm / 48h
                              </span>
                            ) : (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                ⚠️ {isAr ? "بيانات المطر غير متوفرة حالياً" : "Prévision pluie indisponible (hors ligne)"}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Bascule 2 : Symptômes visibles */}
                      <button
                        type="button"
                        onClick={() => setHasVisibleSymptoms(!hasVisibleSymptoms)}
                        className={`p-2.5 rounded-xl border text-left transition-all flex items-start gap-2.5 ${hasVisibleSymptoms
                          ? 'bg-rose-500/15 border-rose-500 text-rose-900 dark:text-rose-200 ring-1 ring-rose-500'
                          : 'bg-background border-input hover:bg-muted/50 text-muted-foreground'
                          }`}
                      >
                        <Activity className={`h-4 w-4 shrink-0 mt-0.5 ${hasVisibleSymptoms ? 'text-rose-600' : 'text-muted-foreground'}`} />
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold leading-tight">
                            {isAr ? "أعراض إصابة مرئية" : "Infection déjà visible"}
                          </p>
                          <p className="text-[9px] opacity-80 mt-0.5">
                            {isAr ? "تقييم تدخل علاجي حسب التشخيص" : "Symptômes observés (diagnostic terrain requis)"}
                          </p>
                        </div>
                      </button>

                      {/* Bascule 3 : Croissance foliaire active (masquée aux stades incompatibles sans feuilles) */}
                      {!isLeaflessStage && (
                        <button
                          type="button"
                          onClick={() => setIsRapidShootsGrowth(!isRapidShootsGrowth)}
                          className={`p-2.5 rounded-xl border text-left transition-all flex items-start gap-2.5 ${isRapidShootsGrowth
                            ? 'bg-emerald-500/15 border-emerald-500 text-emerald-900 dark:text-emerald-200 ring-1 ring-emerald-500'
                            : 'bg-background border-input hover:bg-muted/50 text-muted-foreground'
                            }`}
                        >
                          <Layers className={`h-4 w-4 shrink-0 mt-0.5 ${isRapidShootsGrowth ? 'text-emerald-600' : 'text-muted-foreground'}`} />
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold leading-tight">
                              {isAr ? "نمو خضري سريع" : "Pousse foliaire rapide"}
                            </p>
                            <p className="text-[9px] opacity-80 mt-0.5">
                              {isAr ? "حماية النموات الجديدة" : "Couvrir les organes néoformés"}
                            </p>
                          </div>
                        </button>
                      )}

                      {/* Bascule 4 : Date de récolte & DAR affichés uniquement en grossissement / maturation (contrôle interne toujours actif) */}
                      {(selectedStage === 'grossissement_fruit' || selectedStage === 'maturation') && (
                        <div
                          className={`p-2.5 rounded-xl border text-left transition-all flex flex-col gap-1.5 ${daysBeforeHarvest < 15
                            ? 'bg-amber-500/15 border-amber-500 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500'
                            : 'bg-background border-input text-muted-foreground'
                            }`}
                        >
                        <div className="flex items-start gap-2">
                          <Clock className={`h-4 w-4 shrink-0 mt-0.5 ${daysBeforeHarvest < 15 ? 'text-amber-600' : 'text-muted-foreground'}`} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <p className="text-[11px] font-bold leading-tight">
                                {isAr ? "تاريخ الجني المتوقع" : "Récolte estimée"}
                              </p>
                              {harvestSavedFlag && (
                                <span className="text-[9px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 px-1.5 py-0.5 rounded-full">
                                  ✓ {isAr ? "محفوظ" : "Enregistré"}
                                </span>
                              )}
                            </div>
                            <p className="text-[9.5px] font-bold mt-0.5">
                              <span dir="ltr" className="inline-block font-mono">{daysBeforeHarvest} j</span>{" "}
                              {daysBeforeHarvest < 15
                                ? isAr ? "(< 15 يوم — فحص DAR مفعّل)" : "(< 15 j — DAR actif)"
                                : isAr ? "قبل الجني (DAR مفعّل)" : "avant récolte (DAR actif)"}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <input
                            type="date"
                            dir="ltr"
                            value={customHarvestDate}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCustomHarvestDate(val);
                              if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
                                saveHarvestDate(currentCrop, val);
                                setHasCustomSavedHarvest(true);
                                setHarvestSavedFlag(true);
                                const nextStage = getDefaultPhenologicalStage(currentCrop, new Date(), val);
                                setSelectedStage(nextStage);
                                setSelectedPestId(null);
                              }
                            }}
                            className="flex-1 min-w-0 rounded-lg border bg-background/80 px-2 py-1 text-[10px] font-mono font-bold text-foreground"
                            title={isAr ? "تعديل تاريخ الجني المتوقع (يُحفظ تلقائياً)" : "Ajuster la date de récolte prévisionnelle (sauvegarde auto)"}
                          />
                          {hasCustomSavedHarvest && (
                            <button
                              type="button"
                              onClick={() => {
                                const defIso = resetSavedHarvestDate(currentCrop);
                                setCustomHarvestDate(defIso);
                                setHasCustomSavedHarvest(false);
                                setHarvestSavedFlag(false);
                                const nextStage = getDefaultPhenologicalStage(currentCrop, new Date(), defIso);
                                setSelectedStage(nextStage);
                                setSelectedPestId(null);
                              }}
                              className="p-1 rounded-lg border bg-background hover:bg-muted text-muted-foreground hover:text-foreground transition cursor-pointer shrink-0"
                              title={isAr ? "إعادة تعيين التاريخ الافتراضي" : "Réinitialiser la date par défaut"}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      )}
                    </div>

                    {/* Synthèse agronomique & Stratégie Tank Mix */}
                    <div className="p-3 rounded-xl bg-background border border-emerald-500/30 space-y-2">
                      <p className="text-[11px] font-medium leading-relaxed text-foreground">
                        💡 <strong>{isAr ? "التوجيه الفني :" : "Avis Agronomique :"} </strong>
                        {isAr ? modeRecommendation.adviceNoticeAr : modeRecommendation.adviceNoticeFr}
                      </p>
                      <div className="p-2.5 rounded-lg bg-muted/40 border text-[10px] flex items-start gap-2">
                        <Shield className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            {isAr ? "الاستراتيجية المثلى لخلطة الصهريج (Tank Mix) : " : "Stratégie Cuve & Synergie Recommandée : "}
                          </strong>
                          <span className="text-muted-foreground">
                            {isAr ? modeRecommendation.idealMixStrategyAr : modeRecommendation.idealMixStrategyFr}
                          </span>
                        </div>
                      </div>
                      {/* Repères terminologiques courts (DAR, DRE, Contact, Systémique, Translaminaire) */}
                      <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 border-t text-[9.5px] text-muted-foreground">
                        <span><strong>DAR</strong> : {isAr ? "فترة الأمان قبل الجني" : "Délai Avant Récolte"}</span>
                        <span><strong>DRE</strong> : {isAr ? "مهلة إعادة الدخول للقطعة" : "Délai de Réentrée"}</span>
                        <span><strong>{isAr ? "ملامسة" : "Contact"}</strong> : {isAr ? "حماية سطحية" : "action de surface"}</span>
                        <span><strong>{isAr ? "جهازي" : "Systémique"}</strong> : {isAr ? "ينتقل في العصارة" : "circule dans la sève"}</span>
                        <span><strong>{isAr ? "عابر للصفائح" : "Translaminaire"}</strong> : {isAr ? "يخترق سمك الورقة" : "pénètre le limbe"}</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* ÉTAPE 3 : MATIÈRES ACTIVES CLASSÉES & BLOCAGE ANTI-RÉSISTANCE */}
                {activePest && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b pb-1.5">
                      <label className="font-black text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <span>3️⃣</span> {isAr ? "المواد الفعالة المصنفة وإدارة المقاومة (IRAC / FRAC)" : "Matières Actives & Contrôle Anti-Résistance"}
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-muted-foreground">
                          {isAr ? "شدة الإصابة :" : "Intensité :"}
                        </span>
                        <div className="flex rounded-lg border bg-muted/60 p-0.5 text-[10px] font-bold">
                          {(['legere', 'moyenne', 'forte'] as const).map(lvl => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => setPressureLevel(lvl)}
                              className={`px-2 py-0.5 rounded-md transition ${pressureLevel === lvl ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'}`}
                            >
                              {lvl === 'legere' ? (isAr ? 'خفيفة' : 'Légère') : lvl === 'moyenne' ? (isAr ? 'متوسطة' : 'Moyenne') : (isAr ? 'مرتفعة' : 'Forte')}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2.5 w-full max-w-full overflow-x-hidden">
                      {evaluatedOptions.map(({ ingredient, isAllowed, isBlocked, isMultiSite, blockReason, beeBlock, beeWarning, stageBlocked, quotaBlocked, darBlocked, effectiveDar, isOliveOilPyrethroidDar, darLabelFr, darLabelAr, effectiveMaxPerSeason, currentSeasonUsageCount, isSituationallyRecommended }) => {
                        const isFrac = ingredient.type === 'FRAC';
                        const badgeColor = isFrac
                          ? 'bg-indigo-500/10 text-indigo-700 border-indigo-500/30'
                          : 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30';

                        // Date de récolte sécurisée basée sur la date planifiée du passage (referenceDate) et le DAR effectif
                        const harvestSafety = PhytosanitaryEngine.calculateHarvestSafetyDate(referenceDate, effectiveDar);
                        const matchingProducts = isAllowed ? getMatchingCommercialProducts(ingredient) : [];
                        const inStockCount = matchingProducts.filter((m) => m.stockQty > 0).length;
                        const isPickerOpen = expandedIngredientId === ingredient.id;

                        return (
                          <div
                            key={ingredient.id}
                            className={`w-full max-w-full min-w-0 overflow-hidden rounded-2xl border p-3.5 sm:p-4 transition-all ${isAllowed
                              ? "bg-card border-input hover:border-primary/50 shadow-xs"
                              : "bg-destructive/[0.04] border-destructive/30 opacity-85"
                              }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <span className="text-sm font-black text-foreground break-words">
                                    {ingredient.name}
                                  </span>
                                  <ActiveSubstanceInfoButton
                                    substanceName={ingredient.name}
                                    isAr={isAr}
                                    darOverrideDays={effectiveDar}
                                  />
                                  <span dir="ltr" className={`inline-block whitespace-nowrap text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${badgeColor}`}>
                                    {ingredient.codeGroup}
                                  </span>
                                  {isMultiSite && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 border border-emerald-500/30 inline-flex items-center gap-1 max-w-full">
                                      🛡️ {isAr ? "متعدد المواقع (خطر مقاومة منخفض)" : "Multisite (risque de résistance faible)"}
                                    </span>
                                  )}
                                  <span className="text-[10px] text-muted-foreground font-semibold break-words">
                                    ({ingredient.familyChemical})
                                  </span>
                                  <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${ingredient.systemicType === 'contact'
                                    ? 'bg-sky-500/10 text-sky-700 border-sky-500/30'
                                    : ingredient.systemicType === 'systemique'
                                      ? 'bg-purple-500/10 text-purple-700 border-purple-500/30'
                                      : 'bg-teal-500/10 text-teal-700 border-teal-500/30'
                                    }`}>
                                    {ingredient.systemicType === 'contact' ? '🛡️ Contact' : ingredient.systemicType === 'systemique' ? '🔄 Systémique' : '🍃 Translaminaire'}
                                  </span>
                                  {isSituationallyRecommended && (
                                    <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 inline-flex items-center gap-1">
                                      <Sparkles className="h-3 w-3 text-amber-500 shrink-0" />
                                      {isAr ? 'متوافق وفق المعايير المحلية' : 'Compatible selon critères locaux'}
                                    </span>
                                  )}
                                  {isAllowed && inStockCount > 0 && (
                                    <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-emerald-600 text-white inline-flex items-center gap-1">
                                      ✓ {isAr ? `في المخزون (${inStockCount})` : `En stock (${inStockCount})`}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-muted-foreground break-words">
                                  {ingredient.commonNameFr}
                                </p>
                              </div>

                              {/* Bouton d'action ou Avertissement de blocage */}
                              <div className="shrink-0 flex items-center gap-2 max-w-full">
                                {isAllowed ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (matchingProducts.length === 0) {
                                        if (onSelectIngredient) {
                                          onSelectIngredient(ingredient, activePest);
                                        }
                                        onOpenChange(false);
                                      } else {
                                        setExpandedIngredientId(isPickerOpen ? null : ingredient.id);
                                      }
                                    }}
                                    className="px-3.5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-black text-xs flex items-center gap-1.5 shadow-sm active:scale-95 transition cursor-pointer"
                                  >
                                    <span>
                                      {isPickerOpen
                                        ? isAr ? "إخفاء الأدوية التجارية" : "Masquer les spécialités"
                                        : isAr
                                          ? `اختيار المادة في التوصية (${matchingProducts.length})`
                                          : `Choisir cette matière active (${matchingProducts.length})`}
                                    </span>
                                    <ArrowRight className={`h-3.5 w-3.5 transition-transform ${isPickerOpen ? 'rotate-90' : 'rtl:rotate-180'}`} />
                                  </button>
                                ) : (
                                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-[11px] font-bold min-w-0">
                                    <XCircle className="h-4 w-4 shrink-0" />
                                    <span className="break-words">
                                      {quotaBlocked
                                        ? isAr
                                          ? `تم بلوغ الحد الأقصى السنوي (${currentSeasonUsageCount}/${effectiveMaxPerSeason || ingredient.maxApplicationsPerSeason})`
                                          : `Quota annuel atteint (${currentSeasonUsageCount}/${effectiveMaxPerSeason || ingredient.maxApplicationsPerSeason})`
                                        : darBlocked
                                          ? isAr
                                            ? `⛔ ممنوع — فترة الأمان (${effectiveDar} يوم > ${daysBeforeHarvest} يوم)`
                                            : `⛔ DAR dépassé (${effectiveDar} j > ${daysBeforeHarvest} j)`
                                          : beeBlock
                                            ? isAr
                                              ? "ممنوع وقت التزهير — خطر على النحل"
                                              : "Interdit en floraison — Danger Abeilles"
                                            : stageBlocked
                                              ? isAr
                                                ? "ممنوع في هذا الطور الفينولوجي"
                                                : "Bloqué à ce stade phénologique"
                                              : isAr
                                                ? "ممنوع لتفادي المقاومة"
                                                : "Exclu Anti-Résistance"}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Sélecteur direct des spécialités commerciales algériennes (Stock ferme en premier, puis INPV Algérie) */}
                            {isAllowed && isPickerOpen && matchingProducts.length > 0 && (
                              <div className="mt-3 p-3 rounded-xl bg-muted/40 border-2 border-primary/30 space-y-2 w-full max-w-full overflow-hidden">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-1.5">
                                  <span className="text-[11px] font-black text-foreground">
                                    🇩🇿{" "}
                                    {isAr
                                      ? `اختر الدواء التجاري المعتمد في الجزائر (${matchingProducts.length})`
                                      : `Sélectionner une spécialité commerciale algérienne (${matchingProducts.length})`}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (onSelectIngredient) {
                                        onSelectIngredient(ingredient, activePest);
                                      }
                                      onOpenChange(false);
                                    }}
                                    className="text-[10px] font-bold text-muted-foreground hover:text-primary underline cursor-pointer"
                                  >
                                    {isAr ? "استخدام المادة الفعالة العامة فقط" : "Utiliser le nom générique uniquement"}
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {matchingProducts.map(({ prod, stockQty, stockUnit, stageCheck, darCheck }, pIdx) => {
                                    const inStock = stockQty > 0;
                                    const isProdBlocked = darCheck.blocked;
                                    return (
                                      <button
                                        key={`${prod.name}-${pIdx}`}
                                        type="button"
                                        disabled={isProdBlocked}
                                        onClick={() => {
                                          if (isProdBlocked) return;
                                          if (onSelectIngredient) {
                                            onSelectIngredient(ingredient, activePest, prod);
                                          }
                                          onOpenChange(false);
                                        }}
                                        className={`w-full min-w-0 text-start rounded-xl border p-2.5 transition space-y-1.5 ${isProdBlocked
                                          ? 'bg-red-50 dark:bg-red-950/30 border-red-400 opacity-70 cursor-not-allowed'
                                          : stageCheck.blocked
                                            ? 'bg-destructive/5 border-destructive/30 hover:border-destructive/60 cursor-pointer'
                                            : inStock
                                              ? 'bg-emerald-500/10 border-emerald-500/40 hover:border-emerald-600 shadow-xs cursor-pointer'
                                              : 'bg-card border-input hover:border-primary/60 cursor-pointer'
                                          }`}
                                      >
                                        <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                                          <span className="font-black text-xs text-foreground break-words">
                                            {prod.name}
                                          </span>
                                          <div className="flex flex-wrap items-center gap-1">
                                            {darCheck.blocked && (
                                              <span className="rounded-full bg-red-600 text-white px-2 py-0.5 text-[9px] font-black whitespace-nowrap">
                                                ⛔ {darCheck.reason}
                                              </span>
                                            )}
                                            {inStock ? (
                                              <span className="rounded-full bg-emerald-600 text-white px-2 py-0.5 text-[9px] font-black whitespace-nowrap">
                                                {isAr
                                                  ? `في المخزون · ${stockQty.toLocaleString('fr-FR')} ${stockUnit}`
                                                  : `En stock · ${stockQty.toLocaleString('fr-FR')} ${stockUnit}`}
                                              </span>
                                            ) : (
                                              <span className="rounded-full bg-sky-500/15 text-sky-800 dark:text-sky-200 border border-sky-500/30 px-2 py-0.5 text-[9px] font-black whitespace-nowrap">
                                                INPV Algérie
                                              </span>
                                            )}
                                          </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-muted-foreground">
                                          {prod.homologation && (
                                            <span>
                                              <strong>N°:</strong>{" "}
                                              <span dir="ltr" className="font-mono">{prod.homologation}</span>
                                            </span>
                                          )}
                                          <span>
                                            <strong>{isAr ? "الجرعة:" : "Dose:"}</strong>{" "}
                                            <span dir="ltr" className="font-mono">{prod.dosage}</span>
                                          </span>
                                          <span>
                                            <strong>DAR:</strong>{" "}
                                            <span dir="ltr" className="font-mono">{prod.dar}</span>
                                          </span>
                                        </div>

                                        {darCheck.blocked && (
                                          <div className="p-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-400 text-red-800 dark:text-red-200 flex items-start gap-1.5 text-[10px] font-bold leading-snug">
                                            <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-red-600" />
                                            <span>⛔ {darCheck.reason}</span>
                                          </div>
                                        )}

                                        {stageCheck.blocked && (
                                          <p className="text-[10px] font-bold text-destructive flex items-start gap-1 leading-tight">
                                            <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                                            <span className="break-words">
                                              {isAr ? "محظور في هذا الطور: " : "Bloqué au stade actuel : "}
                                              {stageCheck.reason || prod.blockedReason || (isAr ? "غير مسموح" : "Non autorisé")}
                                            </span>
                                          </p>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Indicateurs techniques : DAR, DRE, Dose, Quota saison */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-2.5 border-t text-[11px]">
                              <div className={`flex items-center gap-1.5 ${darBlocked ? "text-destructive font-bold" : isOliveOilPyrethroidDar ? "text-amber-700 dark:text-amber-300 font-semibold" : "text-muted-foreground"}`}>
                                <Clock className={`h-3.5 w-3.5 shrink-0 ${darBlocked ? "text-destructive" : "text-amber-600"}`} />
                                <span>
                                  <strong>DAR (PHI) :</strong>{" "}
                                  <span>{isAr ? darLabelAr : darLabelFr}</span>
                                  {" · "}
                                  <span>
                                    {isAr
                                      ? "أقرب تاريخ جني ممكن بعد هذا المرور :"
                                      : "Première récolte possible après ce passage :"}{" "}
                                    <span dir="ltr" className="inline-block font-mono">{harvestSafety.safeHarvestDate}</span>
                                  </span>
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 text-muted-foreground">
                                <ShieldAlert className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                                <span>
                                  <strong>DRE (REI) :</strong>{" "}
                                  <span dir="ltr" className="inline-block font-mono">{ingredient.reiHours}h</span>
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 text-muted-foreground">
                                <Beaker className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                <span>
                                  <strong>{isAr ? "الجرعة :" : "Dose :"}</strong>{" "}
                                  <span dir="ltr" className="inline-block font-mono">{ingredient.standardDose}</span>
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 text-muted-foreground">
                                <Layers className="h-3.5 w-3.5 text-violet-600 shrink-0" />
                                <span>
                                  <strong>{isAr ? "مرات الرش :" : "Passages saison :"}</strong>{" "}
                                  <span dir="ltr" className="inline-block font-mono">{currentSeasonUsageCount}/{ingredient.maxApplicationsPerSeason}</span>
                                </span>
                              </div>
                            </div>

                            {/* Message de blocage scientifique en rouge si interdit */}
                            {!isAllowed && (
                              <div className="mt-2.5 p-2.5 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive flex items-start gap-2 text-[11px] font-medium leading-relaxed">
                                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-destructive" />
                                <span>{blockReason}</span>
                              </div>
                            )}

                            {/* Avertissement abeilles en orange (ex: IRAC 4A en floraison) */}
                            {isAllowed && beeWarning && (
                              <div className="mt-2.5 p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-800 dark:text-amber-300 flex items-start gap-2 text-[11px] font-bold leading-relaxed">
                                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                                <span>🐝 {beeWarning}</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ========================================================= */}
            {/* ONGLET 2 : CALCULATEUR DE CUVE & ORDRE D'INCORPORATION     */}
            {/* ========================================================= */}
            {activeTab === 'calculator' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-muted/20 p-4 rounded-2xl border">
                  <label className="block">
                    <span className="font-bold text-xs text-muted-foreground block mb-1">
                      {isAr ? "سعة صهريج الرش (باللتر)" : "Volume de la cuve (Litres)"}
                    </span>
                    <div className="flex gap-1.5">
                      {[600, 800, 1000, 1500].map(v => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setTankVolume(v)}
                          className={`flex-1 py-1.5 rounded-lg border text-xs font-bold transition ${tankVolume === v ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted'}`}
                        >
                          {v} L
                        </button>
                      ))}
                    </div>
                  </label>

                  <label className="block">
                    <span className="font-bold text-xs text-muted-foreground block mb-1">
                      {isAr ? "الجرعة لـ 100 لتر (Dose / hL)" : "Dose homologuée pour 100 L (hL)"}
                    </span>
                    <input
                      type="number"
                      value={calcDose100L}
                      onChange={(e) => setCalcDose100L(parseFloat(e.target.value) || 0)}
                      className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold"
                    />
                  </label>

                  <label className="block">
                    <span className="font-bold text-xs text-muted-foreground block mb-1">
                      {isAr ? "الوحدة" : "Unité"}
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {(
                        [
                          { id: 'cc', label: 'mL (cc)' },
                          { id: 'L', label: 'L' },
                          { id: 'g', label: 'g' },
                          { id: 'kg', label: 'kg' },
                        ] as const
                      ).map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => setCalcUnit(u.id)}
                          className={`py-2 px-2 rounded-lg border text-xs font-bold transition ${calcUnit === u.id
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background hover:bg-muted'
                            }`}
                        >
                          {u.label}
                        </button>
                      ))}
                    </div>
                  </label>
                </div>

                {/* Résultat du calcul */}
                <div className="p-4 rounded-2xl bg-emerald-500/10 border-2 border-emerald-500/30 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      {isAr ? "الكمية الإجمالية الواجب وزنها / قياسها للصهريج بالكامل :" : "Quantité totale exacte à incorporer dans la cuve :"}
                    </p>
                    <p dir="ltr" className="inline-block text-2xl font-black text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {tankCalculation.displayStr}
                    </p>
                  </div>
                  <div dir="ltr" className="text-right text-[11px] font-mono text-muted-foreground">
                    <p>{tankVolume} L = {tankCalculation.numHl} hL</p>
                    <p>{calcDose100L} {calcUnit}/hL × {tankCalculation.numHl} hL</p>
                  </div>
                </div>

                {/* RÈGLE D'OR : ORDRE D'INCORPORATION EN CUVE */}
                <div className="border rounded-2xl p-4 bg-card space-y-3">
                  <div className="flex items-center gap-2 border-b pb-2">
                    <Droplet className="h-4 w-4 text-sky-600" />
                    <h4 className="font-black text-xs uppercase text-primary">
                      {isAr ? "الترتيب الإجباري لإضافة المواد في صهريج الرش (لتفادي التكتل)" : "Ordre d'incorporation officiel en cuve (Règle d'or de solubilité)"}
                    </h4>
                  </div>

                  <div className="space-y-1.5">
                    {TANK_MIX_ORDER_STEPS.map((st) => (
                      <div key={st.step} className="flex items-center gap-3 p-2 rounded-xl bg-muted/30 border text-xs">
                        <span className="h-6 w-6 rounded-full bg-primary text-primary-foreground font-black text-xs flex items-center justify-center shrink-0">
                          {st.step}
                        </span>
                        <div className="flex-1">
                          <p className="font-bold text-foreground">
                            {isAr ? st.labelAr : st.labelFr}
                          </p>
                        </div>
                        <span dir="ltr" className="font-mono text-[10px] font-black px-2 py-0.5 rounded bg-background border text-muted-foreground">
                          {st.type}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* RÈGLES D'INCOMPATIBILITÉ TANK MIX (engine.ts) */}
                <div className="border-2 border-rose-500/30 rounded-2xl p-4 bg-rose-500/5 space-y-2.5">
                  <div className="flex items-center gap-2 border-b border-rose-500/20 pb-2">
                    <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                    <h4 className="font-black text-xs uppercase text-rose-700 dark:text-rose-400">
                      {isAr
                        ? "ممنوعات وتعارضات الخلط في الصهريج (Tank Mix)"
                        : "Règles d'Incompatibilité en Cuve (Mélanges Interdits)"}
                    </h4>
                  </div>
                  <div className="space-y-2">
                    {TANK_MIX_COMPATIBILITY_RULES.map((rule, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-xl bg-background/90 border border-rose-500/20 space-y-1 text-[11px]"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span dir="ltr" className="inline-block font-mono text-[10px] font-black px-2 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                            {rule.groupA}
                          </span>
                          <span className="font-black text-rose-600">+</span>
                          <span dir="ltr" className="inline-block font-mono text-[10px] font-black px-2 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                            {rule.groupB}
                          </span>
                          <span className="text-[10px] font-black text-rose-600 uppercase">
                            ⛔ {isAr ? "خلط ممنوع" : "Interdit"}
                          </span>
                        </div>
                        {rule.warningNotice && (
                          <p className="text-muted-foreground leading-relaxed">{rule.warningNotice}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================= */}
            {/* ONGLET 3 : RÉPERTOIRE DES SPÉCIALITÉS COMMERCIALES EN ALGÉRIE (165 FITO INPV) */}
            {/* ========================================================= */}
            {activeTab === 'catalog' && (
              <div className="space-y-4">
                {/* Filtre par espèce (الكل / زيتون / تفاح / نكتارين) + contrôle du stade sélectionné */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl border bg-muted/20">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isMultiSpecies && (
                      <button
                        type="button"
                        onClick={() => setCatalogCropFilter('multi')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black border transition flex items-center gap-1 cursor-pointer ${catalogCropFilter === 'multi'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/20'
                          }`}
                      >
                        <span>🔀</span>
                        <span>
                          {isAr
                            ? `معاملة مشتركة (${activeSpeciesList.length})`
                            : `Traitement commun (${activeSpeciesList.length})`}
                        </span>
                      </button>
                    )}
                    {([
                      { id: 'all' as const, icon: '🌿', fr: 'Toutes', ar: 'الكل' },
                      { id: 'olivier' as const, icon: '🫒', fr: 'Olivier', ar: 'زيتون' },
                      { id: 'pommier' as const, icon: '🍎', fr: 'Pommier', ar: 'تفاح' },
                      { id: 'nectarinier' as const, icon: '🍑', fr: 'Nectarinier', ar: 'نكتارين' },
                    ]).map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => setCatalogCropFilter(sp.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1 cursor-pointer ${catalogCropFilter === sp.id
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-background text-muted-foreground border-input hover:bg-muted'
                          }`}
                      >
                        <span>{sp.icon}</span>
                        <span>{isAr ? sp.ar : sp.fr}</span>
                      </button>
                    ))}
                  </div>

                  {/* Bascule masquer/afficher les produits bloqués au stade phénologique de l'étape 1 */}
                  <button
                    type="button"
                    onClick={() => setHideBlockedInCatalog((v) => !v)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition flex items-center gap-1.5 cursor-pointer ${hideBlockedInCatalog
                      ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                      : 'bg-background text-muted-foreground border-input hover:bg-muted'
                      }`}
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>
                      {hideBlockedInCatalog
                        ? isAr
                          ? `الممنوعة مخفية (${PHENOLOGICAL_STAGES.find((s) => s.id === selectedStage)?.labelAr || selectedStage})`
                          : `Bloqués masqués (${PHENOLOGICAL_STAGES.find((s) => s.id === selectedStage)?.labelFr || selectedStage})`
                        : isAr
                          ? `إخفاء الممنوعة في طور: ${PHENOLOGICAL_STAGES.find((s) => s.id === selectedStage)?.labelAr || selectedStage}`
                          : `Masquer les bloqués (${PHENOLOGICAL_STAGES.find((s) => s.id === selectedStage)?.labelFr || selectedStage})`}
                    </span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
                    <input
                      type="text"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder={isAr ? "ابحث باسم الدواء التجاري، المادة الفعالة، رقم التسجيل أو الآفة..." : "Rechercher une spécialité, matière active, n° homologation, cible..."}
                      className="w-full rounded-xl border border-input bg-background pl-9 pr-3 py-2 text-xs font-bold"
                    />
                  </div>
                  <span className="text-[11px] text-muted-foreground font-bold shrink-0">
                    <span dir="ltr" className="inline-block font-mono">{filteredCatalog.length}</span> / <span dir="ltr" className="inline-block font-mono">{PHYTO_DATABASE.length}</span> {isAr ? "دواء" : "spécialité(s)"}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredCatalog.map(({ prod, stageCheck, darCheck }, idx) => {
                    const isValidated = prod.validationStatus === 'validated';
                    return (
                      <div
                        key={`${prod.name}-${idx}`}
                        className={`p-3.5 rounded-2xl border transition-all space-y-2 shadow-xs ${darCheck.blocked || stageCheck.blocked
                          ? 'bg-destructive/[0.04] border-destructive/40 opacity-90'
                          : 'bg-card hover:border-primary/50'
                          }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="font-black text-xs text-foreground">{prod.name}</h4>
                              {prod.formulation && (
                                <span dir="ltr" className="inline-block font-mono text-[9px] font-bold px-1.5 py-0.5 rounded bg-muted text-muted-foreground border">
                                  {prod.formulation}
                                </span>
                              )}
                              <span
                                className={`text-[9px] font-black px-2 py-0.5 rounded-full border ${isValidated
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                  : 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
                                  }`}
                              >
                                {isValidated
                                  ? isAr ? '✓ معتمد FITO' : '✓ Validé FITO'
                                  : isAr ? 'إرشادي' : 'Indicatif'}
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground font-medium mt-0.5">
                              {isAr && prod.matiereActiveAr
                                ? `${prod.matiereActiveAr} (${prod.matiereActive || ''})`
                                : prod.matiereActive || '—'}
                            </p>
                          </div>
                          {prod.codeGroup && (
                            <span dir="ltr" className="inline-block whitespace-nowrap text-[9px] font-black px-2 py-0.5 rounded-full border bg-primary/10 text-primary border-primary/20 shrink-0">
                              {prod.codeGroup}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[10px] pt-1.5 border-t text-muted-foreground">
                          <div>
                            <strong>{isAr ? "الجرعة :" : "Dose :"}</strong>{" "}
                            <span dir="ltr" className="inline-block font-mono">{prod.dosage}</span>
                          </div>
                          <div>
                            <strong>DAR :</strong>{" "}
                            <span dir="ltr" className="inline-block font-mono">{prod.dar}</span>
                          </div>
                          {prod.homologation && (
                            <div>
                              <strong>INPV :</strong>{" "}
                              <span dir="ltr" className="inline-block font-mono">{prod.homologation}</span>
                            </div>
                          )}
                        </div>

                        <p className="text-[10px] text-muted-foreground leading-relaxed">
                          <strong className="text-foreground/80">{isAr ? "الهدف :" : "Cible :"}</strong> {prod.cible}
                        </p>

                        {darCheck.blocked && (
                          <div className="p-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-400 text-red-800 dark:text-red-200 flex items-start gap-1.5 text-[10px] font-bold leading-snug">
                            <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-red-600" />
                            <span>⛔ {darCheck.reason}</span>
                          </div>
                        )}

                        {stageCheck.blocked && (
                          <div className="p-2 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive flex items-start gap-1.5 text-[10px] font-bold leading-snug">
                            <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            <span>
                              {isAr ? "ممنوع في هذا الطور : " : "Bloqué à ce stade : "}
                              {stageCheck.reason || prod.blockedReason || (isAr ? "غير مسموح في المرحلة الحالية" : "Non autorisé au stade sélectionné")}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* PIED DE PAGE : RÈGLE D'OR SCIENTIFIQUE */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-500/10 to-emerald-500/10 border border-sky-500/20 flex items-start gap-3 text-muted-foreground">
              <HelpCircle className="h-5 w-5 text-sky-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold text-foreground text-xs">
                  {isAr
                    ? "القاعدة الذهبية لإدارة المقاومة (IRAC / FRAC) :"
                    : "Règle d'or de prévention de la résistance (IRAC / FRAC) :"}
                </p>
                <p className="text-[11px] leading-relaxed">
                  {isAr
                    ? "لا تقم أبداً بمعاملة متتالية لنفس المحصول بنفس مجموعة الأثر الكيميائي (نفس رقم المجموعة)، بل يجب حتماً التناوب بين مجاميع مختلفة لمنع تكاثر الطفرات المقاومة للمبيدات."
                    : "Ne réalisez jamais deux traitements successifs avec le même code de groupe chimique (même numéro). L'alternance stricte des modes d'action est indispensable pour préserver l'efficacité des matières actives."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modale de la galerie visuelle hybride en 3 niveaux */}
      <PestVisualGalleryDialog
        pest={galleryPest}
        crop={currentCrop}
        open={!!galleryPest}
        onOpenChange={(op) => !op && setGalleryPest(null)}
        onConfirmSelection={(id) => {
          setSelectedPestId(id);
          setGalleryPest(null);
        }}
      />
    </>,
    document.body
  );
}
