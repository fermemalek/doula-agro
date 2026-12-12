import { useState, useMemo, useEffect, useRef } from "react";
import { Droplet, FlaskConical, SprayCan, Send, Camera, X, Plus, Trash2, Info, AlertTriangle, Sparkles, CheckCircle2, Copy } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  useRecommendations,
  useRecommendationActions,
  uploadRecommendationPhotos,
  type RecoKind,
  type RecoMethod,
  type CropGroup,
  type Recommendation,
} from "@/lib/cloud/recommendations";
import { evaluatePhytoTemporalConflicts, type PhytoTemporalConflict } from "@/lib/phyto/engine";
import { FERTILIZER_DATABASE } from "@/data/fertilizers";
import { useProducts, useProductActions } from "@/lib/products-store";
import { PHYTO_DATABASE, getMatiereActive, getMatiereActiveAr, getIracFracCode, checkTankMixCompatibility, type TankMixCheckResult } from "@/data/phytosanitaires";
import { useTranslation } from "@/lib/i18n";
import { PhytoHistoryModal } from "@/components/ingenieur/PhytoHistoryModal";
import { PhytoAdvisorModal } from "@/components/ingenieur/PhytoAdvisorModal";
import { ACTIVE_INGREDIENTS_DATABASE } from "@/lib/phyto/database";
import { History } from "lucide-react";
import { useSuppliers, useSupplierActions } from "@/lib/suppliers-store";
import { useAllModuleRecords, useModuleActions } from "@/lib/modules-store";
import { useParcels } from "@/lib/parcel-store";
import { validateRecommendationAndPurchases } from "@/lib/reco-validation";
import { matchProductName, getTargetParcelsForReco } from "@/lib/stock-alerts";
import { useRole } from "@/lib/role";
import { checkPhytoPassagesDARCompliance } from "@/lib/safety-checks";
import {
  validateFertigationDurations,
  computeBacTheoreticalWaterSummary,
} from "@/lib/fertigation-safety";
import { IS_ISOLATED_TEST_MODE } from "@/integrations/supabase/client";

export function buildRecoDraftStorageKey(accountId: string, isIsolatedEnv: boolean): string {
  const safeEnv = isIsolatedEnv ? "isolated" : "prod";
  const safeAccount = (accountId || "anon").trim().toLowerCase().replace(/[^a-z0-9@._-]/g, "_");
  return `doula_reco_draft_v2_${safeEnv}_${safeAccount}`;
}

const getPhytoProductDetails = (pName: string, products: any[]) => {
  const staticPhyto = PHYTO_DATABASE.find(x => x.name === pName);
  if (staticPhyto) {
    return {
      price: staticPhyto.price,
      dar: staticPhyto.dar,
      cible: staticPhyto.cible,
      dosage: staticPhyto.dosage,
    };
  }
  const customPhyto = products.find(x => x.name === pName);
  if (customPhyto) {
    let cible = customPhyto.note || "";
    let dosage = "";
    if (cible.startsWith("{")) {
      try {
        const parsed = JSON.parse(cible);
        cible = parsed.cible || "";
        dosage = parsed.dosage || "";
      } catch (e) { }
    }
    return {
      price: customPhyto.price?.toString() || "0",
      dar: customPhyto.solubility ? `${customPhyto.solubility}j` : "",
      cible: cible,
      dosage: dosage,
    };
  }
  return null;
};

const CROP_GROUPS: { v: CropGroup; label: string }[] = [
  { v: "oliviers", label: "OLIVIERS (P1–P4)" },
  { v: "pommiers", label: "POMMIERS (P7–P8)" },
  { v: "redix25", label: "REDIX 25 (P6)" },
  { v: "nablara", label: "NABLARA (P5)" },
  { v: "casuarina", label: "CASUARINA" },
  { v: "p9", label: "P 9" },
  { v: "p10", label: "P 10" },
  { v: "p11", label: "P 11" },
  { v: "p12", label: "P 12" },
];

const CLEANED_BAC_PRODUCTS = {
  A: ["Nitrate de Calcium / نترات كالسـيوم"],
  B: [
    "Sulfate de Potassium / سلفات البوتاسيوم SOP",
    "Sulfate de Potassium / سلفat البوتاسيوم SOP",
    "Nitrate de Potassium / نترات البوتاسيوم",
    "Sulfate de Magnésium / سلفات ماغنسيوم",
    "Sulfate de Magnésium / سلفat ماغنسيوم",
    "Nitrate de Magnésium / نترات ماغنسيوم",
    "Nitrate de Magnésium / نترات ماغنسiوم",
    "Urée / يوريا"
  ],
  C: [
    "Acide Humique / أسمدة عضوية",
    "Fer 6% / حدid 6%",
    "Fer 6% / حديد 6%",
    "Oligo-éléments / عناصر صغri",
    "Oligo-éléments / عناصر صغري",
    "GZB Stimulateur de racines / منشط جذور"
  ],
  D: [
    "Acide Nitrique / حامض نيتريك",
    "Acide Nitrique / حامض nيتريك",
    "Acide Phosphorique / حامض فوسفوريك",
    "Acide Citrique / حامض سيتريك",
    "Acide Ascorbique / اسكوربيك اسيد",
    "Acide Ascorbique / اسكوربيك اسid"
  ]
};

function getProductsForBac(bac: "A" | "B" | "C" | "D") {
  const allowed = CLEANED_BAC_PRODUCTS[bac];
  const list: typeof FERTILIZER_DATABASE = [];
  for (const name of allowed) {
    const found = FERTILIZER_DATABASE.find((p) => p.name === name);
    if (found && !list.some((p) => p.name === found.name)) {
      list.push(found);
    }
  }
  return list;
}

const DEFAULT_PULV_ELEMENTS = ["Bore", "Zinc", "Algues", "Oligo", "Calcium"];

export function RecommendationForm({
  open,
  onOpenChange,
  recoToEdit = null,
  isDuplicate = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recoToEdit?: Recommendation | null;
  isDuplicate?: boolean;
}) {
  const { create, update, remove, accept } = useRecommendationActions();
  const { data: allExistingRecos = [] } = useRecommendations();
  const allModulePhytoRecords = useAllModuleRecords("phytosanitaire");
  const products = useProducts();
  const suppliers = useSuppliers();
  const parcels = useParcels();
  const { addPurchase } = useSupplierActions();
  const { add: addModuleRecord } = useModuleActions();
  const { add: addProduct } = useProductActions();
  const { t, lang } = useTranslation();
  const { role, session } = useRole();
  const isAdminRole = role === "admin";
  const draftStorageKey = buildRecoDraftStorageKey(
    (session?.user?.id || session?.user?.email || role || "anon").toString(),
    IS_ISOLATED_TEST_MODE
  );
  const isAr = lang === "ar";
  const [duplicateMode, setDuplicateMode] = useState(isDuplicate);
  const [draftRestored, setDraftRestored] = useState(false);
  const initialFormSnapshotRef = useRef<string>("");

  useEffect(() => {
    setDuplicateMode(isDuplicate);
  }, [isDuplicate, open]);

  const getLiveStockStatus = (prodName: string): { status: "known" | "unknown"; qty: number; unit?: string } => {
    if (!prodName) return { status: "unknown", qty: 0 };
    const matched = suppliers.filter((p) => matchProductName(p.productName, prodName));
    if (matched.length === 0) return { status: "unknown", qty: 0 };
    const qty = matched.reduce((sum, p) => sum + Math.max(0, p.quantity - (p.consumed || 0)), 0);
    const rawUnit = matched.find((p) => p.unit)?.unit;
    const normalizedUnit =
      rawUnit && /kg|g/i.test(rawUnit) ? "kg" : rawUnit && /l|cc|ml/i.test(rawUnit) ? "L" : undefined;
    return { status: "known", qty, unit: normalizedUnit };
  };

  const getLiveStock = (prodName: string): number => getLiveStockStatus(prodName).qty;

  const foliarProducts = useMemo(() => {
    return products.filter((p) =>
      p.type.toLowerCase().includes("pulv") ||
      p.type.toLowerCase().includes("foliar") ||
      p.type.toLowerCase().includes("foliaire")
    );
  }, [products]);

  const phytoProductsList = useMemo(() => {
    return products.filter((p) =>
      p.type.toLowerCase().includes("phyto")
    );
  }, [products]);

  const phytoDropdownOptions = useMemo(() => {
    const list: { name: string; matiereActive: string; cible: string; dosage: string; price: string; dar: string }[] = [];
    for (const item of PHYTO_DATABASE) {
      list.push({
        name: item.name,
        matiereActive: item.matiereActive || getMatiereActive(item.name),
        cible: item.cible,
        dosage: item.dosage,
        price: item.price,
        dar: item.dar,
      });
    }
    for (const item of phytoProductsList) {
      if (!list.some(x => x.name.toLowerCase() === item.name.toLowerCase())) {
        list.push({
          name: item.name,
          matiereActive: (item as any).matiereActive || getMatiereActive(item.name),
          cible: item.note || "",
          dosage: "",
          price: item.price.toString(),
          dar: item.solubility ? `${item.solubility}j` : "",
        });
      }
    }
    for (const ing of ACTIVE_INGREDIENTS_DATABASE) {
      if (!list.some(x => x.name.toLowerCase() === ing.name.toLowerCase())) {
        list.push({
          name: ing.name,
          matiereActive: ing.name,
          cible: ing.codeGroup,
          dosage: ing.standardDose,
          price: "0",
          dar: `${ing.phiDays}j`,
        });
      }
    }
    return list;
  }, [phytoProductsList]);

  // Basic Info
  const [selectedPrescriptions, setSelectedPrescriptions] = useState<string[]>(["fert_irrigation"]);
  const [cropGroups, setCropGroups] = useState<CropGroup[]>([]);
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [createdAtDate, setCreatedAtDate] = useState(new Date().toISOString().slice(0, 10));
  const [appDate, setAppDate] = useState("");

  // Une seule date globale d'application (appDate) pour toute la recommandation

  // Product Creation Modal States
  const [newProductDialogOpen, setNewProductDialogOpen] = useState(false);
  const [newProductType, setNewProductType] = useState<"foliar" | "phyto">("foliar");
  const [newProductName, setNewProductName] = useState("");
  const [newProductUnit, setNewProductUnit] = useState("kg");
  const [newProductPrice, setNewProductPrice] = useState("");
  const [newProductCible, setNewProductCible] = useState("");
  const [newProductDosage, setNewProductDosage] = useState("");
  const [newProductDar, setNewProductDar] = useState("");

  // Sub-Form 1: Fertilisation par Irrigation (Multi-programmes A1, A2...)
  interface FertProgramItem {
    id: string;
    label: string; // Ex: "Programme A1", "Programme A2"
    date?: string;
    period: "matin" | "soir";
    frequency: string;
    pureIrrigationFrequency: string; // Fréquence d'irrigation seule sans fertilisation (0, 1, 2, 3...)
    pureIrrigationTime: string; // Durée irrigation seule (ex: "1h30")
    irrigationTime: string;
    injectionTime: number;
    rinsingTime: number;
    activeBac: "A" | "B" | "C" | "D";
    entries: { bac: "A" | "B" | "C" | "D"; items: any[] }[];
  }

  const createDefaultFertProgram = (id: string, label: string, defaultDate?: string): FertProgramItem => ({
    id,
    label,
    date: defaultDate,
    period: "matin",
    frequency: "2",
    pureIrrigationFrequency: "1",
    pureIrrigationTime: "1h30",
    irrigationTime: "1h30",
    injectionTime: 45,
    rinsingTime: 10,
    activeBac: "A",
    entries: [
      { bac: "A", items: [] },
      { bac: "B", items: [] },
      { bac: "C", items: [] },
      { bac: "D", items: [] },
    ],
  });

  const [fertPrograms, setFertPrograms] = useState<FertProgramItem[]>([
    createDefaultFertProgram("fert_1", "Programme A1"),
  ]);

  // Backward compatibility state pointers
  const [activeFertProgIndex, setActiveFertProgIndex] = useState(0);
  const currentFertProg = fertPrograms[activeFertProgIndex] || fertPrograms[0];
  const fertBac = currentFertProg.activeBac;
  const setFertBac = (b: "A" | "B" | "C" | "D") => {
    setFertPrograms(prev => prev.map((fp, i) => i === activeFertProgIndex ? { ...fp, activeBac: b } : fp));
  };
  const fertEntries = currentFertProg.entries;
  const setFertEntries = (fnOrVal: any[] | ((prev: any[]) => any[])) => {
    setFertPrograms(prev => prev.map((fp, i) => {
      if (i !== activeFertProgIndex) return fp;
      const nextEntries = typeof fnOrVal === "function" ? fnOrVal(fp.entries) : fnOrVal;
      return { ...fp, entries: nextEntries };
    }));
  };
  const fertIrrigationTime = currentFertProg.irrigationTime;
  const setFertIrrigationTime = (val: string) => {
    setFertPrograms(prev => prev.map((fp, i) => i === activeFertProgIndex ? { ...fp, irrigationTime: val } : fp));
  };
  const fertInjectionTime = currentFertProg.injectionTime;
  const setFertInjectionTime = (val: number) => {
    setFertPrograms(prev => prev.map((fp, i) => i === activeFertProgIndex ? { ...fp, injectionTime: val } : fp));
  };
  const fertRinsingTime = currentFertProg.rinsingTime;
  const setFertRinsingTime = (val: number) => {
    setFertPrograms(prev => prev.map((fp, i) => i === activeFertProgIndex ? { ...fp, rinsingTime: val } : fp));
  };
  const fertFrequency = currentFertProg.frequency;
  const setFertFrequency = (val: string) => {
    setFertPrograms(prev => prev.map((fp, i) => i === activeFertProgIndex ? { ...fp, frequency: val } : fp));
  };
  const pureIrrFreq = currentFertProg.pureIrrigationFrequency ?? "1";
  const setPureIrrFreq = (val: string) => {
    setFertPrograms(prev => prev.map((fp, i) => i === activeFertProgIndex ? { ...fp, pureIrrigationFrequency: val } : fp));
  };
  const pureIrrTime = currentFertProg.pureIrrigationTime ?? "1h30";
  const setPureIrrTime = (val: string) => {
    setFertPrograms(prev => prev.map((fp, i) => i === activeFertProgIndex ? { ...fp, pureIrrigationTime: val } : fp));
  };
  const fertDate = currentFertProg.date;
  const setFertDate = (val: string) => {
    setFertPrograms(prev => prev.map((fp, i) => i === activeFertProgIndex ? { ...fp, date: val } : fp));
  };

  const fertDurationCheck = useMemo(
    () => validateFertigationDurations(fertIrrigationTime, fertInjectionTime, fertRinsingTime),
    [fertIrrigationTime, fertInjectionTime, fertRinsingTime]
  );
  const totalMin = fertDurationCheck.totalMin;
  const wettingMin = Math.max(0, fertDurationCheck.wettingMin);

  const anyFertDurationError = useMemo(() => {
    if (!selectedPrescriptions.includes("fert_irrigation")) return null;
    for (const fp of fertPrograms) {
      const hasEntries = fp.entries.some((e) => e.items.length > 0);
      const hasPureIrr = (parseFloat(fp.pureIrrigationFrequency ?? "0") || 0) > 0;
      if (!hasEntries && !hasPureIrr && fertPrograms.length > 1) continue;
      const check = validateFertigationDurations(fp.irrigationTime, fp.injectionTime, fp.rinsingTime);
      if (!check.valid) {
        return {
          label: fp.label,
          message: isAr ? check.errorAr || check.errorFr || "" : check.errorFr || "",
        };
      }
    }
    return null;
  }, [selectedPrescriptions, fertPrograms, isAr]);

  const targetParcels = useMemo(
    () =>
      cropGroups.length > 0
        ? getTargetParcelsForReco({ payload: { crop_group: cropGroups }, parcel_ids: [] } as any, parcels)
        : [],
    [cropGroups, parcels]
  );

  const targetTotalHa = useMemo(
    () =>
      targetParcels.reduce((sum, p) => {
        const parsed = parseFloat(String(p.info?.surface || "0").replace(",", "."));
        return sum + (Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
      }, 0),
    [targetParcels]
  );

  // Sub-Form 2: Fertilisation par Pulvérisation (Multi-pulvérisations 1, 2...)
  interface PulvPassageItem {
    id: string;
    label: string; // Ex: "Pulvérisation 1", "Pulvérisation 2"
    date?: string;
    period: "matin" | "soir";
    waterVolume: string; // Ex: 1000 L
    items: { name: string; qty: string; unit: string; price: string }[];
  }

  const createDefaultPulvPassage = (id: string, label: string, defaultDate?: string): PulvPassageItem => ({
    id,
    label,
    date: defaultDate,
    period: "matin",
    waterVolume: "1000",
    items: [{ name: "", qty: "", unit: "kg", price: "" }],
  });

  const [pulvPassages, setPulvPassages] = useState<PulvPassageItem[]>([
    createDefaultPulvPassage("pulv_1", "Pulvérisation 1"),
  ]);

  const [activePulvIndex, setActivePulvIndex] = useState(0);
  const currentPulvPassage = pulvPassages[activePulvIndex] || pulvPassages[0];
  const pulvDate = currentPulvPassage.date;
  const setPulvDate = (val: string) => {
    setPulvPassages(prev => prev.map((p, i) => i === activePulvIndex ? { ...p, date: val } : p));
  };
  const pulvItems = currentPulvPassage.items;
  const setPulvItems = (fnOrVal: any[] | ((prev: any[]) => any[])) => {
    setPulvPassages(prev => prev.map((p, i) => {
      if (i !== activePulvIndex) return p;
      const nextItems = typeof fnOrVal === "function" ? fnOrVal(p.items) : fnOrVal;
      return { ...p, items: nextItems };
    }));
  };

  // Sub-Form 3: Phytosanitaire (Multi-traitements 1, 2...)
  interface PhytoPassageItem {
    id: string;
    label: string; // Ex: "Traitement 1", "Traitement 2"
    date?: string;
    period: "matin" | "soir";
    products: { product: string; cible: string; dosage: string; volume: string; price: string; dar: string }[];
  }

  const createDefaultPhytoPassage = (id: string, label: string, defaultDate?: string): PhytoPassageItem => ({
    id,
    label,
    date: defaultDate,
    period: "soir",
    products: [{ product: "", cible: "", dosage: "", volume: "1000", price: "", dar: "" }],
  });

  const [phyPassages, setPhyPassages] = useState<PhytoPassageItem[]>([
    createDefaultPhytoPassage("phy_1", "Traitement 1"),
  ]);

  const [activePhyIndex, setActivePhyIndex] = useState(0);
  const [phytoHistoryOpen, setPhytoHistoryOpen] = useState(false);
  const [phytoAdvisorOpen, setPhytoAdvisorOpen] = useState(false);

  const handleSelectFromAdvisor = (ingredient: any, pest: any, commercialProduct?: any) => {
    const matchedOption = commercialProduct
      ? null
      : phytoDropdownOptions.find(
        (opt) => opt.name.toLowerCase().trim() === ingredient.name.toLowerCase().trim(),
      );
    const chosenName = commercialProduct?.name || (matchedOption ? matchedOption.name : ingredient.name);
    const codeGroup = commercialProduct?.codeGroup || ingredient.codeGroup || "";
    const activeLabel = isAr
      ? commercialProduct?.matiereActiveAr || commercialProduct?.matiereActive || ingredient.name
      : commercialProduct?.matiereActive || ingredient.name;
    const pestLabel = isAr ? pest.nameAr || pest.nameFr : pest.nameFr;
    const chosenDosage = commercialProduct?.dosage || ingredient.standardDose || "";
    const chosenDar = commercialProduct?.dar || `${ingredient.phiDays}j`;
    const chosenPrice = commercialProduct?.price || "0";

    const targetIdx = phyProducts.findIndex((p) => !p.product);
    // Préserver impérativement le volume de bouillie déjà saisi sur le passage (ne jamais écraser par le conditionnement commercial ex: "1 Kg")
    const preservedSprayVolume =
      (targetIdx !== -1 ? phyProducts[targetIdx]?.volume?.trim() : "") ||
      phyProducts.find((p) => p.volume?.trim())?.volume?.trim() ||
      "1000";
    const newRow = {
      product: chosenName,
      cible: `${pestLabel} — ${activeLabel}${codeGroup ? ` (${codeGroup})` : ""}`,
      dosage: chosenDosage,
      volume: preservedSprayVolume,
      dar: chosenDar,
      price: chosenPrice,
    };
    if (targetIdx !== -1) {
      updatePhyItem(targetIdx, newRow);
    } else {
      setPhyProducts((prev: any[]) => [...prev, newRow]);
    }
    toast.success(
      isAr
        ? `تم اختيار ${chosenName} — ${activeLabel} (${codeGroup}) · الجرعة: ${chosenDosage} · DAR: ${chosenDar}`
        : `${chosenName} — ${activeLabel} (${codeGroup}) · Dose : ${chosenDosage} · DAR : ${chosenDar}`,
    );
  };
  const currentPhyPassage = phyPassages[activePhyIndex] || phyPassages[0];
  const phyDate = currentPhyPassage.date;
  const setPhyDate = (val: string) => {
    setPhyPassages(prev => prev.map((p, i) => i === activePhyIndex ? { ...p, date: val } : p));
  };
  const phyProducts = currentPhyPassage.products;
  const setPhyProducts = (fnOrVal: any[] | ((prev: any[]) => any[])) => {
    setPhyPassages(prev => prev.map((p, i) => {
      if (i !== activePhyIndex) return p;
      const nextProds = typeof fnOrVal === "function" ? fnOrVal(p.products) : fnOrVal;
      return { ...p, products: nextProds };
    }));
  };

  // Agronomic Tank Mix Compatibility Check (Vérification automatique de compatibilité & Double Emploi sur toutes les paires)
  const tankMixCheck: TankMixCheckResult | null = useMemo(() => {
    const activeProds = phyProducts.filter((p: any) => p.product?.trim());
    if (activeProds.length < 2) return null;
    let firstWarning: TankMixCheckResult | null = null;
    let firstCompatible: TankMixCheckResult | null = null;
    for (let i = 0; i < activeProds.length; i++) {
      for (let j = i + 1; j < activeProds.length; j++) {
        const res = checkTankMixCompatibility(
          activeProds[i].product,
          activeProds[j].product,
          (lang as "fr" | "ar") || "fr",
        );
        if (!res) continue;
        if (res.isBlocking || res.status === "incompatible") return res;
        if (res.status === "warning" && !firstWarning) firstWarning = res;
        if (res.status === "compatible" && !firstCompatible) firstCompatible = res;
      }
    }
    return firstWarning || firstCompatible;
  }, [phyProducts, lang]);

  // Blocage global strict (Double Emploi ou Incompatibilité Tank-Mix sur n'importe quel passage phyto)
  const blockingTankMix = useMemo(() => {
    if (!selectedPrescriptions.includes("phytosanitaire")) return null;
    for (const traitItem of phyPassages) {
      const activeProds = traitItem.products.filter((p: any) => p.product?.trim());
      for (let i = 0; i < activeProds.length; i++) {
        for (let j = i + 1; j < activeProds.length; j++) {
          const chk = checkTankMixCompatibility(
            activeProds[i].product,
            activeProds[j].product,
            (lang as "fr" | "ar") || "fr",
          );
          if (chk && (chk.isBlocking || chk.status === "incompatible")) {
            return { check: chk, label: traitItem.label };
          }
        }
      }
    }
    return null;
  }, [selectedPrescriptions, phyPassages, lang]);

  // Contrôle temporel, rotation FRAC/IRAC (< 45j ou consécutif) & quota annuel sur pending + accepted + executed
  const temporalConflicts: PhytoTemporalConflict[] = useMemo(() => {
    if (!selectedPrescriptions.includes("phytosanitaire") || cropGroups.length === 0) return [];
    const proposed: Array<{ product: string; date: string; passageLabel?: string }> = [];
    for (const passage of phyPassages) {
      const pDate = passage.date || appDate;
      for (const prod of passage.products) {
        if (prod.product?.trim() && pDate) {
          proposed.push({
            product: prod.product.trim(),
            date: pDate,
            passageLabel: passage.label,
          });
        }
      }
    }
    if (proposed.length === 0) return [];
    return evaluatePhytoTemporalConflicts({
      proposedProducts: proposed,
      targetCropGroups: cropGroups,
      allRecommendations: allExistingRecos,
      modulePhytoRecords: allModulePhytoRecords,
      excludeRecoId: recoToEdit && !duplicateMode ? recoToEdit.id : null,
      ignoreFutureHistory: Boolean(recoToEdit && !duplicateMode),
      lang: (lang as "fr" | "ar") || "fr",
    });
  }, [
    selectedPrescriptions,
    cropGroups,
    phyPassages,
    appDate,
    allExistingRecos,
    allModulePhytoRecords,
    recoToEdit,
    duplicateMode,
    lang,
  ]);

  const blockingTemporalConflict = useMemo(
    () => temporalConflicts.find((c) => c.isBlocking) || null,
    [temporalConflicts],
  );

  // Contrôle DAR strict par passage (avant envoi, avec dates réelles de chaque passage)
  const darCheck = useMemo(() => {
    if (!selectedPrescriptions.includes("phytosanitaire") || targetParcels.length === 0) {
      return { isCompliant: true, warnings: [] as string[], blockingErrors: [] as string[] };
    }
    const passagesForDar = phyPassages
      .map((p) => ({
        date: p.date || appDate,
        label: p.label,
        products: p.products.filter((prod) => prod.product?.trim()),
      }))
      .filter((p) => p.date && p.products.length > 0);
    if (passagesForDar.length === 0) {
      return { isCompliant: true, warnings: [] as string[], blockingErrors: [] as string[] };
    }
    return checkPhytoPassagesDARCompliance(passagesForDar, targetParcels);
  }, [selectedPrescriptions, phyPassages, appDate, targetParcels]);

  const blockingDarError = useMemo(
    () => (!darCheck.isCompliant ? darCheck.blockingErrors[0] || null : null),
    [darCheck]
  );

  const anyPhytoBlocking = Boolean(
    blockingTankMix || blockingTemporalConflict || blockingDarError || anyFertDurationError
  );

  useEffect(() => {
    if (open && recoToEdit) {
      setTitle(
        recoToEdit.title
          .replace(" (Irrigation)", "")
          .replace(" (Foliaire)", "")
          .replace(" (Phyto)", "")
      );
      setComment(recoToEdit.comment || "");
      if (isDuplicate) {
        setCreatedAtDate(new Date().toISOString().slice(0, 10));
      } else {
        setCreatedAtDate(recoToEdit.created_at.slice(0, 10));
      }

      const payload = (recoToEdit.payload || {}) as any;
      const cropGroup = payload.crop_group;
      if (Array.isArray(cropGroup)) {
        setCropGroups(cropGroup as CropGroup[]);
      } else if (cropGroup) {
        setCropGroups([cropGroup as CropGroup]);
      } else {
        setCropGroups([]);
      }

      if (recoToEdit.kind === "fertilisation") {
        if (payload.method === "irrigation") {
          setSelectedPrescriptions(["fert_irrigation"]);
          const prog = payload.program || {};
          setFertDate(prog.date || "");
          setAppDate(prog.date || "");
          setFertFrequency(String(prog.frequency || "2"));
          setPureIrrFreq(String(prog.pureIrrigationFrequency ?? "1"));
          setPureIrrTime(prog.pureIrrigationTime || "1h30");
          setFertIrrigationTime(prog.irrigationTime || "1h30");
          setFertInjectionTime(prog.injectionTime || 45);
          setFertRinsingTime(prog.rinsingTime || 10);
          setFertEntries(
            prog.entries || [
              { bac: "A", items: [] },
              { bac: "B", items: [] },
              { bac: "C", items: [] },
              { bac: "D", items: [] },
            ]
          );
        } else {
          setSelectedPrescriptions(["fert_pulverisation"]);
          const prog = payload.program || {};
          setPulvDate(prog.date || "");
          setAppDate(prog.date || "");
          setPulvItems(prog.items || [{ name: "", qty: "", unit: "kg", price: "" }]);
        }
      } else if (recoToEdit.kind === "phytosanitaire") {
        setSelectedPrescriptions(["phytosanitaire"]);
        const prog = payload.program || {};
        setPhyDate(prog.date || "");
        setAppDate(prog.date || "");
        setPhyProducts(
          prog.products || [
            { product: "", cible: "", dosage: "", volume: "1000", price: "", dar: "" },
          ]
        );
      }
      setDraftRestored(false);
    } else if (open && !recoToEdit) {
      let restored = false;
      try {
        const raw = localStorage.getItem(draftStorageKey);
        if (raw) {
          const draft = JSON.parse(raw);
          if (draft && typeof draft === "object") {
            if (Array.isArray(draft.selectedPrescriptions) && draft.selectedPrescriptions.length > 0) {
              setSelectedPrescriptions(draft.selectedPrescriptions);
            }
            if (Array.isArray(draft.cropGroups)) setCropGroups(draft.cropGroups);
            if (typeof draft.comment === "string") setComment(draft.comment);
            if (typeof draft.appDate === "string") setAppDate(draft.appDate);
            if (Array.isArray(draft.fertPrograms) && draft.fertPrograms.length > 0) {
              setFertPrograms(draft.fertPrograms);
            }
            if (Array.isArray(draft.pulvPassages) && draft.pulvPassages.length > 0) {
              setPulvPassages(draft.pulvPassages);
            }
            if (Array.isArray(draft.phyPassages) && draft.phyPassages.length > 0) {
              setPhyPassages(draft.phyPassages);
            }
            restored = true;
          }
        }
      } catch {
        // ignore corrupted draft
      }
      if (!restored) {
        reset();
      }
      setDraftRestored(restored);
    }
    if (!open) {
      initialFormSnapshotRef.current = "";
    }
  }, [open, recoToEdit]);

  const currentFormSnapshot = useMemo(
    () =>
      JSON.stringify({
        selectedPrescriptions,
        cropGroups,
        appDate,
        comment: comment.trim(),
        fertPrograms,
        pulvPassages,
        phyPassages,
        filesCount: files.length,
      }),
    [selectedPrescriptions, cropGroups, appDate, comment, fertPrograms, pulvPassages, phyPassages, files.length]
  );

  // Enregistre le snapshot initial une fois le formulaire hydraté (évite les fausses alertes sur simple consultation)
  useEffect(() => {
    if (open && !initialFormSnapshotRef.current) {
      initialFormSnapshotRef.current = currentFormSnapshot;
    }
  }, [open, currentFormSnapshot]);

  // Sauvegarde automatique locale du brouillon pour une nouvelle ordonnance (résilience hors-ligne)
  useEffect(() => {
    if (!open || recoToEdit || duplicateMode) return;
    if (!initialFormSnapshotRef.current || currentFormSnapshot === initialFormSnapshotRef.current) return;
    try {
      localStorage.setItem(
        draftStorageKey,
        JSON.stringify({
          selectedPrescriptions,
          cropGroups,
          appDate,
          comment,
          fertPrograms,
          pulvPassages,
          phyPassages,
          savedAt: new Date().toISOString(),
        })
      );
    } catch {
      // quota exceeded or private browsing
    }
  }, [open, recoToEdit, duplicateMode, currentFormSnapshot, selectedPrescriptions, cropGroups, appDate, comment, fertPrograms, pulvPassages, phyPassages]);

  function reset() {
    setSelectedPrescriptions(["fert_irrigation"]);
    setCropGroups([]);
    setTitle("");
    setComment("");
    setFiles([]);
    setCreatedAtDate(new Date().toISOString().slice(0, 10));
    setAppDate("");
    setFertDate("");
    setFertFrequency("1");
    setFertBac("A");
    setFertEntries([
      { bac: "A", items: [] },
      { bac: "B", items: [] },
      { bac: "C", items: [] },
      { bac: "D", items: [] },
    ]);
    setFertIrrigationTime("1h30");
    setFertInjectionTime(45);
    setFertRinsingTime(10);
    setPulvDate("");
    setPulvItems([{ name: "", qty: "", unit: "kg", price: "" }]);
    setPhyDate("");
    setPhyProducts([{ product: "", cible: "", dosage: "", volume: "1000", price: "", dar: "" }]);
  }

  // Fertilisation Irrigation handlers
  function addFertRow() {
    const allowed = getProductsForBac(fertBac);
    const def = allowed[0] || FERTILIZER_DATABASE[0];
    const newItem = {
      name: def.name,
      unit: def.unit,
      qty: "",
      price: def.price.toString(),
      solubility: def.solubility,
      time: def.time,
      note: def.note,
    };
    setFertEntries((prev: any[]) => prev.map((e: any) => e.bac === fertBac ? { ...e, items: [...e.items, newItem] } : e));
  }

  function updateFertItem(idx: number, patch: any) {
    setFertEntries((prev: any[]) => prev.map((e: any) => {
      if (e.bac !== fertBac) return e;
      return {
        ...e,
        items: e.items.map((it: any, i: number) => i === idx ? { ...it, ...patch } : it)
      };
    }));
  }

  function handleFertProductChange(idx: number, productName: string) {
    const p = FERTILIZER_DATABASE.find(x => x.name === productName);
    if (!p) return;
    updateFertItem(idx, {
      name: p.name,
      unit: p.unit,
      price: p.price.toString(),
      solubility: p.solubility,
      time: p.time,
      note: p.note
    });
  }

  function removeFertRow(idx: number) {
    setFertEntries((prev: any[]) => prev.map((e: any) => {
      if (e.bac !== fertBac) return e;
      return {
        ...e,
        items: e.items.filter((_: any, i: number) => i !== idx)
      };
    }));
  }

  // Pulverisation handlers
  function addPulvRow() {
    setPulvItems((prev: any[]) => [...prev, { name: "", qty: "", unit: "kg", price: "" }]);
  }
  function updatePulvItem(idx: number, patch: any) {
    setPulvItems((prev: any[]) => prev.map((it: any, i: number) => i === idx ? { ...it, ...patch } : it));
  }
  function removePulvRow(idx: number) {
    setPulvItems((prev: any[]) => prev.filter((_: any, i: number) => i !== idx));
  }

  // Phytosanitaire handlers
  function addPhyRow() {
    const baseVolume = phyProducts[0]?.volume || "1000";
    setPhyProducts((prev: any[]) => [...prev, { product: "", cible: "", dosage: "", volume: baseVolume, price: "", dar: "" }]);
  }
  function addSecondPhyProduct() {
    const baseVolume = phyProducts[0]?.volume || "1000";
    setPhyProducts((prev: any[]) => [
      ...prev,
      { product: "", cible: "", dosage: "", volume: baseVolume, price: "", dar: "" }
    ]);
    toast.info(
      isAr
        ? "🧪 تمت إضافة خانة للمنتج الثاني (مادة فعالة مختلفة في نفس خليط الرش)."
        : "🧪 2ème produit ajouté ! Sélectionnez une matière active différente pour ce mélange."
    );
  }
  function updatePhyItem(idx: number, patch: any) {
    setPhyProducts((prev: any[]) => prev.map((it: any, i: number) => {
      if (i === idx) return { ...it, ...patch };
      // Synchroniser le volume d'eau si modifié pour un traitement combiné dans la même cuve
      if (patch.volume !== undefined && it.volume !== patch.volume) {
        return { ...it, volume: patch.volume };
      }
      return it;
    }));
  }
  function removePhyRow(idx: number) {
    setPhyProducts((prev: any[]) => prev.filter((_: any, i: number) => i !== idx));
  }

  async function submit(autoValidate = false) {
    // Sécurité stricte : seul l'Administrateur peut auto-valider / créer des achats directement
    const effectiveAutoValidate = Boolean(autoValidate && isAdminRole);
    if (autoValidate && !isAdminRole) {
      toast.error(
        isAr
          ? "⛔ الاعتماد المباشر مخصص للمدير فقط. يتم إرسال توصيات المهندس للمراجعة الإدارية."
          : "⛔ Validation directe réservée à l'Administrateur. L'Ingénieur soumet ses recommandations en attente de validation."
      );
      return;
    }

    if (!appDate) return toast.error("Date d'application requise");
    if (cropGroups.length === 0) return toast.error(t("reco.form.errorCropRequired"));
    if (selectedPrescriptions.length === 0) return toast.error(t("reco.form.errorPrescriptionRequired"));

    // Contrôle cohérence des durées de fertigation
    if (anyFertDurationError) {
      toast.error(anyFertDurationError.message);
      return;
    }

    // Vérification de sécurité agronomique : Alerte incompatibilité chimique en cuve + DAR + Temporel
    if (selectedPrescriptions.includes("phytosanitaire")) {
      // Garde stricte : DAR par passage avant envoi
      if (blockingDarError) {
        toast.error(blockingDarError);
        return;
      }

      // Garde stricte : blocage temporel (<= 14j), rotation FRAC/IRAC (< 45j / consécutif) ou quota saison
      if (blockingTemporalConflict) {
        toast.error(blockingTemporalConflict.message);
        return;
      }

      for (const traitItem of phyPassages) {
        const activeProds = traitItem.products.filter(p => p.product);
        if (activeProds.length >= 2) {
          for (let i = 0; i < activeProds.length; i++) {
            for (let j = i + 1; j < activeProds.length; j++) {
              const check = checkTankMixCompatibility(
                activeProds[i].product,
                activeProds[j].product,
                (lang as "fr" | "ar") || "fr",
              );
              if (check && (check.isBlocking || check.status === "incompatible")) {
                toast.error(
                  check.isDoubleEmploi
                    ? isAr
                      ? "⛔ لا يمكن اعتماد التوصية: يوجد تكرار لنفس المادة الفعالة (Double Emploi). يرجى تغيير أو حذف أحد المنتجين."
                      : "⛔ Impossible de valider : double emploi de la même matière active détecté. Modifiez ou supprimez l'un des deux produits."
                    : isAr
                      ? `⛔ لا يمكن اعتماد التوصية: ${check.title}`
                      : `⛔ Impossible de valider : ${check.title}`,
                );
                return;
              }
            }
          }
        }
      }
    }

    setSubmitting(true);
    try {
      let photo_urls: string[] = [];
      if (files.length > 0) photo_urls = await uploadRecommendationPhotos(files);

      // Calculate time of day to preserve current time for ordering
      const now = new Date();
      const timeString = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;
      const createdAtIso = new Date(`${createdAtDate}T${timeString}`).toISOString();

      if (recoToEdit && !duplicateMode) {
        const presc = selectedPrescriptions[0];
        let currentKind: RecoKind = "fertilisation";
        let currentPayload: any = null;
        const cropNames = cropGroups.map((g) => t(`crop.${g}`)).join(", ");
        const autoBaseTitle = `${cropNames} - ${appDate}`;
        let currentTitle = autoBaseTitle;

        if (presc === "fert_irrigation") {
          const activeEntries = fertEntries.filter(e => e.items.length > 0);
          if (activeEntries.length === 0) {
            setSubmitting(false);
            return toast.error(t("reco.form.errorNoFertilizerAdded"));
          }
          currentKind = "fertilisation";
          currentTitle = `${autoBaseTitle} (${currentFertProg.label || "Irrigation"})`;
          currentPayload = {
            method: "irrigation",
            crop_group: cropGroups,
            program: {
              kind: "fertilisation",
              date: appDate,
              period: currentFertProg.period || "matin",
              label: currentFertProg.label,
              frequency: parseFloat(fertFrequency) || 2,
              pureIrrigationFrequency: parseFloat(pureIrrFreq) || 0,
              pureIrrigationTime: pureIrrTime,
              irrigationTime: fertIrrigationTime,
              injectionTime: fertInjectionTime,
              rinsingTime: fertRinsingTime,
              wettingTime: wettingMin,
              entries: activeEntries,
              total: 0
            }
          };
        } else if (presc === "fert_pulverisation") {
          const activeItems = pulvItems.filter(it => it.name && it.qty);
          if (activeItems.length === 0) {
            setSubmitting(false);
            return toast.error(t("reco.form.errorNoPulvElement"));
          }
          currentKind = "fertilisation";
          currentTitle = `${autoBaseTitle} (${currentPulvPassage.label || "Foliaire"})`;
          currentPayload = {
            method: "pulverisation",
            crop_group: cropGroups,
            program: {
              kind: "pulverisation",
              date: appDate,
              period: currentPulvPassage.period || "matin",
              label: currentPulvPassage.label,
              waterVolume: currentPulvPassage.waterVolume,
              items: activeItems,
              total: activeItems.reduce((s, it) => s + (parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0), 0),
              weatherOk: true,
              weatherNote: "Validé par l'Ingénieur"
            }
          };
        } else if (presc === "phytosanitaire") {
          const activeProducts = phyProducts.filter(p => p.product);
          if (activeProducts.length === 0) {
            setSubmitting(false);
            return toast.error(t("reco.form.errorNoPhytoProduct"));
          }
          currentKind = "phytosanitaire";
          const prodsLabel = activeProducts.map(p => p.product).filter(Boolean).join(" + ");
          currentTitle = prodsLabel
            ? `${autoBaseTitle} (${prodsLabel})`
            : `${autoBaseTitle} (${currentPhyPassage.label || "Phyto"})`;
          currentPayload = {
            method: "pulverisation",
            crop_group: cropGroups,
            program: {
              kind: "phytosanitaire",
              date: appDate,
              period: currentPhyPassage.period || "soir",
              label: currentPhyPassage.label,
              products: activeProducts,
              total: activeProducts.reduce((s, p) => s + (parseFloat((p.price || "").replace(",", ".")) || 0), 0),
              weatherOk: true,
              weatherNote: "Validé par l'Ingénieur"
            }
          };
        }

        // Sécurité opérationnelle : une recommandation validée/programmée (acceptee / transferee)
        // constitue un engagement opérationnel et ne peut plus être modifiée par l'Ingénieur
        // (dans les 3 catégories : fertigation, foliaire et phytosanitaire).
        if (!isAdminRole && (recoToEdit.status === "acceptee" || recoToEdit.status === "transferee")) {
          setSubmitting(false);
          toast.error(
            isAr
              ? "لا يمكن تعديل توصية معتمدة أو مبرمجة بالفعل (التزام تشغيلي). يرجى نسخها لإنشاء توصية جديدة."
              : "Modification interdite : cette recommandation est déjà validée ou programmée. Dupliquez-la pour créer une nouvelle prescription."
          );
          return;
        }

        const shouldReValidate = effectiveAutoValidate || (isAdminRole && recoToEdit.status === "acceptee");
        const resolvedParcelIds = targetParcels.map((p) => p.id);

        await update.mutateAsync({
          id: recoToEdit.id,
          title: currentTitle,
          comment: comment.trim() || `Recommandation agronomique pour les groupes ${cropGroups.join(", ")}`,
          parcel_ids: resolvedParcelIds,
          payload: currentPayload,
          photo_urls: [...recoToEdit.photo_urls, ...photo_urls],
          status: shouldReValidate ? "acceptee" : recoToEdit.status,
        });

        if (shouldReValidate) {
          const updatedReco: Recommendation = {
            ...recoToEdit,
            title: currentTitle,
            payload: currentPayload,
            status: "acceptee",
          };
          await validateRecommendationAndPurchases({
            reco: updatedReco,
            parcels,
            suppliers,
            addPurchase,
            acceptReco: async (id) => accept.mutateAsync(id),
            addModuleRecord,
            options: {
              supplierName: "Achat Validé (Historique Ingénieur)",
              markAsExecutedIfPast: true,
            },
          });
          toast.success("✅ Recommandation modifiée et mise à jour avec succès !");
        } else {
          toast.success(t("reco.form.successModified"));
        }
      } else {
        const cropNames = cropGroups.map((g) => t(`crop.${g}`)).join(", ");
        const autoBaseTitle = `${cropNames} - ${appDate}`;
        const resolvedParcelIds = targetParcels.map((p) => p.id);
        let totalCreatedPurchases = 0;
        let createdRecosCount = 0;

        for (const presc of selectedPrescriptions) {
          if (presc === "fert_irrigation") {
            for (const progItem of fertPrograms) {
              const activeEntries = progItem.entries.filter(e => e.items.length > 0);
              const pureFreqNum = parseFloat(progItem.pureIrrigationFrequency ?? "0") || 0;
              const isPureWaterOnly = activeEntries.length === 0 && pureFreqNum > 0;
              if (activeEntries.length === 0 && !isPureWaterOnly) continue;

              const totM =
                progItem.irrigationTime === "1h" ? 60
                  : progItem.irrigationTime === "1h30" ? 90
                    : progItem.irrigationTime === "2h" ? 120
                      : progItem.irrigationTime === "2h30" ? 150
                        : progItem.irrigationTime === "3h" ? 180 : 90;
              const wMin = Math.max(0, totM - progItem.injectionTime - progItem.rinsingTime);

              const currentTitle = isPureWaterOnly
                ? `${autoBaseTitle} (Eau claire seule)`
                : `${autoBaseTitle} (${progItem.label || "Irrigation"})`;
              const currentPayload = {
                method: "irrigation",
                crop_group: cropGroups,
                program: {
                  kind: isPureWaterOnly ? "irrigation" : "fertilisation",
                  date: appDate,
                  period: progItem.period || "matin",
                  label: isPureWaterOnly ? "Eau claire seule" : progItem.label,
                  frequency: isPureWaterOnly ? 0 : (parseFloat(progItem.frequency) || 2),
                  pureIrrigationFrequency: pureFreqNum,
                  pureIrrigationTime: progItem.pureIrrigationTime || "1h30",
                  irrigationTime: isPureWaterOnly ? (progItem.pureIrrigationTime || "1h30") : progItem.irrigationTime,
                  injectionTime: isPureWaterOnly ? 0 : progItem.injectionTime,
                  rinsingTime: isPureWaterOnly ? 0 : progItem.rinsingTime,
                  wettingTime: isPureWaterOnly ? 0 : wMin,
                  entries: activeEntries,
                  total: 0
                }
              };

              const created = await create.mutateAsync({
                kind: isPureWaterOnly ? "irrigation" : "fertilisation",
                title: currentTitle,
                comment: comment.trim() || `Recommandation agronomique pour les groupes ${cropGroups.join(", ")}`,
                parcel_ids: resolvedParcelIds,
                payload: currentPayload,
                photo_urls,
                created_at: createdAtIso,
                status: effectiveAutoValidate ? "acceptee" : "envoyee",
              });
              createdRecosCount++;

              if (effectiveAutoValidate && created) {
                const res = await validateRecommendationAndPurchases({
                  reco: created,
                  parcels,
                  suppliers,
                  addPurchase,
                  acceptReco: async (id) => accept.mutateAsync(id),
                  addModuleRecord,
                  options: {
                    supplierName: "Achat Validé (Historique Ingénieur)",
                    markAsExecutedIfPast: false,
                  },
                });
                totalCreatedPurchases += res.createdPurchasesCount;
              }
            }
          } else if (presc === "fert_pulverisation") {
            for (const passItem of pulvPassages) {
              const activeItems = passItem.items.filter(it => it.name && it.qty);
              if (activeItems.length === 0) continue;

              const currentTitle = `${autoBaseTitle} (${passItem.label || "Foliaire"})`;
              const currentPayload = {
                method: "pulverisation",
                crop_group: cropGroups,
                program: {
                  kind: "pulverisation",
                  date: appDate,
                  period: passItem.period || "matin",
                  label: passItem.label,
                  waterVolume: passItem.waterVolume,
                  items: activeItems,
                  total: activeItems.reduce((s, it) => s + (parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0), 0),
                  weatherOk: true,
                  weatherNote: "Validé par l'Ingénieur"
                }
              };

              const created = await create.mutateAsync({
                kind: "fertilisation",
                title: currentTitle,
                comment: comment.trim() || `Recommandation agronomique pour les groupes ${cropGroups.join(", ")}`,
                parcel_ids: resolvedParcelIds,
                payload: currentPayload,
                photo_urls,
                created_at: createdAtIso,
                status: effectiveAutoValidate ? "acceptee" : "envoyee",
              });
              createdRecosCount++;

              if (effectiveAutoValidate && created) {
                const res = await validateRecommendationAndPurchases({
                  reco: created,
                  parcels,
                  suppliers,
                  addPurchase,
                  acceptReco: async (id) => accept.mutateAsync(id),
                  addModuleRecord,
                  options: {
                    supplierName: "Achat Validé (Historique Ingénieur)",
                    markAsExecutedIfPast: false,
                  },
                });
                totalCreatedPurchases += res.createdPurchasesCount;
              }
            }
          } else if (presc === "phytosanitaire") {
            // Garde stricte : blocage temporel (<= 14j), rotation FRAC/IRAC (< 45j / consécutif) ou quota saison
            if (blockingTemporalConflict) {
              toast.error(blockingTemporalConflict.message);
              return;
            }

            for (const traitItem of phyPassages) {
              const activeProducts = traitItem.products.filter(p => p.product);
              if (activeProducts.length === 0) continue;

              const prodsLabel = activeProducts.map(p => p.product).filter(Boolean).join(" + ");
              const currentTitle = prodsLabel
                ? `${autoBaseTitle} (${prodsLabel})`
                : `${autoBaseTitle} (${traitItem.label || "Phyto"})`;
              const currentPayload = {
                method: "pulverisation",
                crop_group: cropGroups,
                program: {
                  kind: "phytosanitaire",
                  date: traitItem.date || appDate,
                  period: traitItem.period || "soir",
                  label: traitItem.label,
                  products: activeProducts,
                  total: activeProducts.reduce((s, p) => s + (parseFloat((p.price || "").replace(",", ".")) || 0), 0),
                  weatherOk: true,
                  weatherNote: "Validé par l'Ingénieur"
                }
              };

              const created = await create.mutateAsync({
                kind: "phytosanitaire",
                title: currentTitle,
                comment: comment.trim() || `Recommandation agronomique pour les groupes ${cropGroups.join(", ")}`,
                parcel_ids: resolvedParcelIds,
                payload: currentPayload,
                photo_urls,
                created_at: createdAtIso,
                status: effectiveAutoValidate ? "acceptee" : "envoyee",
              });
              createdRecosCount++;

              if (effectiveAutoValidate && created) {
                const res = await validateRecommendationAndPurchases({
                  reco: created,
                  parcels,
                  suppliers,
                  addPurchase,
                  acceptReco: async (id) => accept.mutateAsync(id),
                  addModuleRecord,
                  options: {
                    supplierName: "Achat Validé (Historique Ingénieur)",
                    markAsExecutedIfPast: false,
                  },
                });
                totalCreatedPurchases += res.createdPurchasesCount;
              }
            }
          }
        }

        if (createdRecosCount === 0) {
          setSubmitting(false);
          toast.error(
            isAr
              ? "لم يتم إنشاء أي توصية: أضف منتجاً واحداً على الأقل أو حدّد ريّاً بالماء الصافي."
              : "Aucune recommandation créée : ajoutez au moins un produit ou définissez un arrosage à l'eau claire."
          );
          return;
        }

        if (duplicateMode) {
          toast.success(
            isAr
              ? `✅ تم نسخ التوصية بنجاح وإنشاء برنامج جديد ! ${totalCreatedPurchases > 0 ? `(${totalCreatedPurchases} مشتريات مسجلة)` : ""}`
              : `✅ Recommandation dupliquée avec succès comme nouveau programme ! ${totalCreatedPurchases > 0 ? `(${totalCreatedPurchases} achats créés)` : ""}`
          );
        } else if (autoValidate) {
          toast.success(
            `✅ Recommandation passée validée avec succès ! ${totalCreatedPurchases > 0 ? `${totalCreatedPurchases} achat(s) de produits créé(s) et ` : ""}programmes parcelles enregistrés.`
          );
        } else {
          toast.success(t("reco.form.successSubmitted"));
        }
      }

      try {
        localStorage.removeItem(draftStorageKey);
      } catch {
        // ignore
      }
      setDraftRestored(false);
      reset();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("reco.form.errorProcessing"));
    } finally {
      setSubmitting(false);
    }
  }

  const currentBacEntry = fertEntries.find(e => e.bac === fertBac) || { bac: fertBac, items: [] };
  const bacDissolutionSummary = useMemo(
    () => computeBacTheoreticalWaterSummary(currentBacEntry.items, targetTotalHa || 1),
    [currentBacEntry.items, targetTotalHa]
  );

  const handleSafeClose = (newOpen: boolean) => {
    if (phytoAdvisorOpen) return;
    if (!newOpen) {
      const isDirty =
        Boolean(initialFormSnapshotRef.current) &&
        currentFormSnapshot !== initialFormSnapshotRef.current;

      if (isDirty && !submitting) {
        const confirmClose = window.confirm(
          isAr
            ? "هل أنت متأكد من إغلاق التوصية؟ التغييرات غير المحفوظة قد تُفقد."
            : "Êtes-vous sûr de vouloir fermer ce formulaire ? Les modifications non enregistrées seront perdues."
        );
        if (!confirmClose) return;
      }
      onOpenChange(false);
    } else {
      onOpenChange(true);
    }
  };

  return (
    <>
      <Dialog open={open && !phytoAdvisorOpen} onOpenChange={handleSafeClose}>
        <DialogContent
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
          className="fixed left-2 right-2 top-1/2 -translate-y-1/2 translate-x-0 w-auto max-w-[calc(100vw-1rem)] max-h-[90dvh] overflow-y-auto overflow-x-hidden p-3 sm:p-6 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-2xl rounded-2xl bg-card text-card-foreground"
        >
          <DialogHeader className="border-b pb-2 pr-6 min-w-0">
            <DialogTitle className="text-sm sm:text-base font-black uppercase tracking-wide flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                {duplicateMode ? (
                  <Copy className="h-5 w-5 text-amber-500 shrink-0" />
                ) : (
                  <Plus className="h-5 w-5 text-primary shrink-0" />
                )}
                <span className="break-words">
                  {duplicateMode
                    ? t("reco.form.duplicate")
                    : recoToEdit
                      ? t("reco.form.edit")
                      : t("reco.form.new")}
                </span>
              </div>
              {duplicateMode && (
                <span className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold px-2.5 py-0.5 rounded-full uppercase flex items-center gap-1 shrink-0">
                  <Copy className="h-3 w-3" />
                  <span>{isAr ? "وضع النسخ والتكرار" : "Mode Duplication"}</span>
                </span>
              )}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 text-xs min-w-0 w-full box-border">
            {duplicateMode && (
              <div className="w-full max-w-full min-w-0 box-border rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
                <Copy className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                <div className="min-w-0">
                  <p className="font-bold text-xs">
                    {isAr ? "وضع النسخ مفعل (Duplication)" : "Mode Duplication actif"}
                  </p>
                  <p className="text-[11px] opacity-90 mt-0.5 break-words">
                    {t("reco.form.duplicateDesc")}
                  </p>
                </div>
              </div>
            )}
            {/* 1. Kinds Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0 w-full">
              <div className="min-w-0 w-full">
                <p className="mb-1.5 font-bold uppercase text-muted-foreground">{t("reco.form.prescriptionType")}</p>
                <div className="grid grid-cols-3 gap-1.5 w-full min-w-0">
                  {[
                    { id: "fert_irrigation", label: t("reco.form.shortFertIrrigation"), icon: Droplet },
                    { id: "fert_pulverisation", label: t("reco.form.shortFertFoliar"), icon: SprayCan },
                    { id: "phytosanitaire", label: t("reco.form.shortPhyto"), icon: FlaskConical },
                  ].map(({ id, label, icon: Icon }) => {
                    const active = selectedPrescriptions.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setSelectedPrescriptions(prev =>
                            prev.includes(id)
                              ? prev.filter(x => x !== id)
                              : [...prev, id]
                          );
                        }}
                        className={`min-w-0 w-full flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center whitespace-normal break-words transition-all font-bold ${active ? "border-primary bg-primary/10 text-primary shadow-xs" : "border-input hover:bg-muted"
                          }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="text-[11px] sm:text-xs leading-tight break-words">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Espèce ciblée */}
              <div className="min-w-0 w-full">
                <p className="mb-1.5 font-bold uppercase text-muted-foreground">{t("reco.form.cropTargeted")}</p>
                <div className="flex flex-wrap gap-1.5 w-full min-w-0">
                  {CROP_GROUPS.map((g) => (
                    <button
                      key={g.v}
                      type="button"
                      onClick={() => {
                        setCropGroups(prev =>
                          prev.includes(g.v)
                            ? prev.filter(x => x !== g.v)
                            : [...prev, g.v]
                        );
                      }}
                      className={`max-w-full whitespace-normal break-words text-center rounded-full border px-2.5 py-1.5 font-bold text-[11px] sm:text-xs leading-snug uppercase transition-all ${cropGroups.includes(g.v)
                        ? "border-primary bg-primary text-primary-foreground shadow-xs"
                        : "border-input bg-background hover:bg-muted"
                        }`}
                    >
                      {t(`crop.${g.v}`)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Date d'application uniquement */}
            <div className="w-full max-w-full min-w-0 box-border rounded-2xl border border-primary/30 bg-primary/[0.03] p-3 sm:p-3.5 shadow-xs">
              <label className="block w-full min-w-0">
                <span className="font-extrabold uppercase text-primary text-xs flex items-center gap-1.5">
                  📅 {t("reco.form.globalAppDate")} *
                </span>
                <input
                  type="date"
                  value={appDate}
                  onChange={(e) => setAppDate(e.target.value)}
                  className="mt-1.5 w-full max-w-full min-w-0 box-border rounded-xl border border-input bg-background px-3 py-2.5 text-sm font-bold shadow-xs focus:ring-2 focus:ring-primary/20"
                />
              </label>

              {appDate && appDate < new Date().toISOString().slice(0, 10) && (
                <div className="mt-2.5 w-full max-w-full min-w-0 box-border rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <span className="text-base leading-none shrink-0">⏳</span>
                  <div className="min-w-0 flex-1 break-words">
                    <span className="font-extrabold block">
                      {isAr ? (
                        <>
                          تم اكتشاف الوضع التاريخي الخاص (<span dir="ltr" className="inline-block font-mono">{appDate}</span> أقدم من اليوم)
                        </>
                      ) : (
                        <>
                          Mode Spécial Historique Détecté (<span dir="ltr" className="inline-block font-mono">{appDate}</span> &lt; Aujourd&apos;hui)
                        </>
                      )}
                    </span>
                    <span className="text-[11px] text-amber-800 dark:text-amber-300 block mt-0.5 leading-relaxed">
                      {isAr ? (
                        <>
                          قاعدة مزرعة مالك : عند الاعتماد، ستقوم هذه التوصية تلقائياً بتعويض أي توصية سابقة لنفس الأصناف المختارة (
                          {cropGroups.length > 0 ? cropGroups.map((g) => t(`crop.${g}`)).join("، ") : "المختارة"}). سيتم إنشاء جميع مشتريات المنتجات بحيث تكون{" "}
                          <b>مطابقة تماماً للكميات الموصى بها</b> (مسددة 100%، بدون أي عجز مالي نظري — <span dir="ltr" className="inline-block">0 DA</span>).
                        </>
                      ) : (
                        <>
                          Règle Ferme Malek : Lors de la validation, cette recommandation remplacera automatiquement toute recommandation antérieure pour les espèces sélectionnées (
                          {cropGroups.join(", ") || "choisies"}). Tous les achats de produits seront générés pour être{" "}
                          <b>strictement égaux aux quantités prescrites</b> (100% réglés, 0 DA de déficit théorique).
                        </>
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Bloc Irrigation Seule (Sans fertilisation / Eau claire) - Positionné en haut après la date d'application */}
            {selectedPrescriptions.includes("fert_irrigation") && (
              <div className="w-full max-w-full min-w-0 box-border grid grid-cols-1 sm:grid-cols-2 gap-2 bg-blue-500/10 border-2 border-blue-500/30 p-3 rounded-2xl shadow-xs">
                <label className="block w-full min-w-0">
                  <span className="font-bold text-blue-700 dark:text-blue-300 text-xs flex items-center gap-1">
                    <span>💧</span> {t("reco.form.pureIrrigationFreq", "Irrigations seules (eau claire) / sem")}
                  </span>
                  <select
                    value={pureIrrFreq}
                    onChange={(e) => setPureIrrFreq(e.target.value)}
                    className="mt-1 w-full max-w-full min-w-0 box-border rounded-xl border border-input bg-background px-3 py-2 text-xs font-semibold"
                  >
                    <option value="0">{t("reco.freq.none", "0 (Aucune)")}</option>
                    <option value="1">{t("reco.freq.1perWeek", "1 fois par semaine")}</option>
                    <option value="2">{t("reco.freq.2perWeek", "2 fois par semaine")}</option>
                    <option value="3">{t("reco.freq.3perWeek", "3 fois par semaine")}</option>
                  </select>
                </label>
                {pureIrrFreq !== "0" && (
                  <label className="block w-full min-w-0">
                    <span className="font-bold text-blue-700 dark:text-blue-300 text-xs flex items-center gap-1">
                      <span>⏱️</span> {t("reco.form.pureIrrigationTime", "Durée irrigation seule")}
                    </span>
                    <select
                      value={pureIrrTime}
                      onChange={(e) => setPureIrrTime(e.target.value)}
                      className="mt-1 w-full max-w-full min-w-0 box-border rounded-xl border border-input bg-background px-3 py-2 text-xs font-semibold"
                    >
                      <option value="1h">1h</option>
                      <option value="1h30">1h30</option>
                      <option value="2h">2h</option>
                      <option value="2h30">2h30</option>
                      <option value="3h">3h</option>
                    </select>
                  </label>
                )}
              </div>
            )}

            {/* ========================================================= */}
            {/* NESTED FORM SECTION (EMBEDDING THE ADMIN INTERFACES)       */}
            {/* ========================================================= */}
            {cropGroups.length > 0 && selectedPrescriptions.length > 0 && (
              <div className="space-y-4">
                {selectedPrescriptions.map((presc) => {
                  if (presc === "fert_irrigation") {
                    return (
                      <div key={presc} className="border rounded-2xl p-3 sm:p-4 bg-muted/30 space-y-3 min-w-0">
                        <div className="flex flex-wrap justify-between items-center gap-2 border-b pb-1.5">
                          <h4 className="font-black text-xs text-primary uppercase flex items-center gap-1.5">
                            <Droplet className="h-4 w-4 text-sky-600" />
                            <span>{t("reco.form.fertilizerIrrigation")}</span>
                          </h4>
                          <button
                            type="button"
                            onClick={() => {
                              const existingNums = fertPrograms.map(fp => {
                                const m = (fp.label || "").match(/\d+/);
                                return m ? parseInt(m[0], 10) : null;
                              }).filter((n): n is number => n !== null);
                              let nextIndex = 1;
                              while (existingNums.includes(nextIndex)) nextIndex++;

                              const newProg = createDefaultFertProgram(
                                `fert_${Date.now()}`,
                                `Programme A${nextIndex}`,
                                appDate
                              );
                              setFertPrograms(prev => [...prev, newProg]);
                              setActiveFertProgIndex(fertPrograms.length);
                            }}
                            className="bg-primary hover:bg-primary/90 text-primary-foreground px-2.5 py-1 rounded-lg font-bold text-xs flex items-center gap-1 shadow-xs transition"
                          >
                            <Plus className="h-3.5 w-3.5" /> {t("reco.sub.addFert", "+ Ajouter un sous-programme")} (A{fertPrograms.length + 1})
                          </button>
                        </div>

                        {/* Sélecteur d'onglets des sous-programmes Fertigation */}
                        <div className="flex flex-wrap gap-1.5 p-1 bg-background/60 rounded-xl border">
                          {fertPrograms.map((fp, idx) => (
                            <div key={fp.id} className="flex items-center">
                              <button
                                type="button"
                                onClick={() => setActiveFertProgIndex(idx)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-1.5 ${activeFertProgIndex === idx
                                  ? "bg-primary text-primary-foreground shadow-xs"
                                  : "text-muted-foreground hover:bg-muted"
                                  }`}
                              >
                                <span>{fp.label}</span>
                                {fp.entries.some(e => e.items.length > 0) && (
                                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                                )}
                              </button>
                              {fertPrograms.length > 1 && (
                                <button
                                  type="button"
                                  title={t("reco.sub.deleteProgConfirm", "Supprimer ce sous-programme")}
                                  onClick={() => {
                                    setFertPrograms(prev => prev.filter((_, i) => i !== idx));
                                    setActiveFertProgIndex(0);
                                  }}
                                  className="text-muted-foreground hover:text-destructive p-1"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>

                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <label className="block">
                              <span className="font-bold text-muted-foreground text-xs">{t("reco.sub.fertProgName", "Nom du sous-programme")}</span>
                              <input
                                type="text"
                                value={currentFertProg.label}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setFertPrograms(prev => prev.map((p, i) => i === activeFertProgIndex ? { ...p, label: val } : p));
                                }}
                                className="mt-1 w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs font-bold"
                                placeholder={isAr ? "مثال: برنامج A1" : "Ex: Programme A1"}
                              />
                            </label>
                            <div className="block">
                              <span className="font-bold text-muted-foreground text-xs block mb-1">{t("reco.sub.appPeriod", "Période d'application")}</span>
                              <div className="flex gap-1.5 mt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFertPrograms(prev => prev.map((p, i) => i === activeFertProgIndex ? { ...p, period: "matin" } : p));
                                  }}
                                  className={`flex-1 py-1.5 px-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 transition-all ${(currentFertProg.period || "matin") === "matin"
                                    ? "bg-amber-500/20 border-amber-500 text-amber-700 dark:text-amber-300 font-extrabold shadow-xs"
                                    : "bg-background border-input text-muted-foreground hover:bg-muted"
                                    }`}
                                >
                                  <span>🌅</span> {isAr ? "صباحاً" : "Matin"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFertPrograms(prev => prev.map((p, i) => i === activeFertProgIndex ? { ...p, period: "soir" } : p));
                                  }}
                                  className={`flex-1 py-1.5 px-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 transition-all ${currentFertProg.period === "soir"
                                    ? "bg-indigo-500/20 border-indigo-500 text-indigo-700 dark:text-indigo-300 font-extrabold shadow-xs"
                                    : "bg-background border-input text-muted-foreground hover:bg-muted"
                                    }`}
                                >
                                  <span>🌙</span> {isAr ? "مساءً" : "Soir"}
                                </button>
                              </div>
                            </div>
                            <label className="block">
                              <span className="font-bold text-muted-foreground text-xs">{t("reco.form.fertIrrigationFreq", "Irrigations avec fertilisation / sem")}</span>
                              <select
                                value={fertFrequency}
                                onChange={(e) => setFertFrequency(e.target.value)}
                                className="mt-1 w-full rounded border border-input bg-background px-3 py-1.5 text-xs font-semibold"
                              >
                                <option value="3">{t("reco.freq.3perWeek", "3 fois par semaine")}</option>
                                <option value="2">{t("reco.freq.2perWeek", "2 fois par semaine")}</option>
                                <option value="1">{t("reco.freq.1perWeek", "1 fois par semaine")}</option>
                                <option value="3.5">{t("reco.freq.every2")}</option>
                                <option value="2.3">{t("reco.freq.every3")}</option>
                                <option value="7">{t("reco.freq.daily")}</option>
                              </select>
                            </label>
                          </div>


                          {/* Temps d'irrigation detail fields */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 border-t pt-2 mt-2">
                            <label className="block">
                              <span className="font-bold text-muted-foreground">{t("reco.form.irrigationTime")}</span>
                              <select
                                value={fertIrrigationTime}
                                onChange={(e) => setFertIrrigationTime(e.target.value)}
                                className="mt-1 w-full rounded border border-input bg-background px-2 py-1.5"
                              >
                                <option value="1h">1h</option>
                                <option value="1h30">1h30</option>
                                <option value="2h">2h</option>
                                <option value="2h30">2h30</option>
                                <option value="3h">3h</option>
                              </select>
                            </label>
                            <label className="block">
                              <span className="font-bold text-muted-foreground">{t("reco.form.injectionTime")}</span>
                              <input
                                type="number"
                                value={fertInjectionTime}
                                onChange={(e) => setFertInjectionTime(parseInt(e.target.value) || 0)}
                                className="mt-1 w-full rounded border border-input bg-background px-2 py-1.5"
                              />
                            </label>
                            <label className="block">
                              <span className="font-bold text-muted-foreground">{t("reco.form.rinsingTime")}</span>
                              <input
                                type="number"
                                value={fertRinsingTime}
                                onChange={(e) => setFertRinsingTime(parseInt(e.target.value) || 0)}
                                className="mt-1 w-full rounded border border-input bg-background px-2 py-1.5"
                              />
                            </label>
                            <label className="block">
                              <span className="font-bold text-muted-foreground">{t("reco.form.wettingTime")}</span>
                              <input
                                type="text"
                                disabled
                                value={
                                  fertDurationCheck.valid
                                    ? `${wettingMin} ${t("gen.minutes")}`
                                    : `${fertDurationCheck.wettingMin} ${t("gen.minutes")}`
                                }
                                className={`mt-1 w-full rounded border px-2 py-1.5 font-bold text-center ${fertDurationCheck.valid
                                  ? "bg-muted/40 text-foreground"
                                  : "border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                                  }`}
                              />
                            </label>
                          </div>

                          {!fertDurationCheck.valid && (
                            <div className="rounded-xl border border-red-400 bg-red-50 dark:bg-red-950/30 p-2.5 text-xs font-bold text-red-800 dark:text-red-200 flex items-start gap-2">
                              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                              <span>{isAr ? fertDurationCheck.errorAr : fertDurationCheck.errorFr}</span>
                            </div>
                          )}

                          {/* Bac Selector */}
                          <div className="space-y-1">
                            <span className="font-bold text-muted-foreground">{t("reco.form.bacSelect")}</span>
                            <div className="grid grid-cols-4 gap-1.5">
                              {(["A", "B", "C", "D"] as const).map((b) => {
                                const filled = fertEntries.find(e => e.bac === b && e.items.length > 0);
                                return (
                                  <button
                                    key={b}
                                    type="button"
                                    onClick={() => setFertBac(b)}
                                    className={`rounded-lg border py-2 font-black transition-all ${fertBac === b
                                      ? "border-primary bg-primary text-primary-foreground shadow-xs"
                                      : filled
                                        ? "border-olive-mid bg-olive-mid/10 text-olive-dark"
                                        : "border-input bg-background text-muted-foreground hover:bg-muted"
                                      }`}
                                  >
                                    {t("reco.form.bac")} {b}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Bac Items Table */}
                          <div className="rounded-xl border bg-card p-3 space-y-2 min-w-0">
                            <div className="flex flex-wrap justify-between items-center gap-1.5 border-b pb-1">
                              <span className="font-extrabold uppercase text-primary text-[10px]">{t("reco.form.bacAuthorized").replace("{bac}", fertBac)}</span>
                              <button
                                type="button"
                                onClick={addFertRow}
                                className="bg-olive-mid/10 hover:bg-olive-mid/20 text-olive-dark px-2 py-1 rounded font-bold text-[10px]"
                              >
                                {t("reco.form.addFertilizer")}
                              </button>
                            </div>

                            {currentBacEntry.items.length === 0 ? (
                              <p className="text-center py-4 text-muted-foreground">{t("reco.form.noFertilizer")}</p>
                            ) : (
                              <div className="space-y-2">
                                {currentBacEntry.items.map((it: any, idx: number) => (
                                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center border-b pb-2">
                                    <div className="sm:col-span-6 space-y-0.5 min-w-0">
                                      <select
                                        value={it.name}
                                        onChange={(e) => handleFertProductChange(idx, e.target.value)}
                                        className="w-full min-w-0 max-w-full rounded border bg-background px-2 py-1.5 sm:py-1 text-xs"
                                      >
                                        {getProductsForBac(fertBac).map(p => (
                                          <option key={p.name} value={p.name}>{p.name}</option>
                                        ))}
                                      </select>
                                      {it.name && (
                                        <span className={`text-[10px] block font-semibold ${getLiveStock(it.name) > 0 ? "text-emerald-600" : "text-amber-600"}`}>
                                          {getLiveStock(it.name) > 0
                                            ? `📦 Stock : ${getLiveStock(it.name).toFixed(1)} ${it.unit || "kg"}`
                                            : `⚠️ Rupture (0 kg) — Achat requis`}
                                        </span>
                                      )}
                                    </div>

                                    <div className="grid grid-cols-12 gap-2 items-center sm:contents">
                                      {/* Dose / Ha */}
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        placeholder={t("reco.form.doseHa")}
                                        value={it.qty}
                                        onChange={(e) => updateFertItem(idx, { qty: e.target.value })}
                                        className="col-span-6 sm:col-span-3 w-full min-w-0 rounded border bg-background px-2 py-1.5 sm:py-1 text-right text-xs"
                                      />

                                      <span className="col-span-4 sm:col-span-2 text-center font-bold text-muted-foreground text-xs">{it.unit}</span>

                                      <button
                                        type="button"
                                        onClick={() => removeFertRow(idx)}
                                        className="col-span-2 sm:col-span-1 text-muted-foreground hover:text-destructive flex justify-center py-1"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                                {bacDissolutionSummary.minWaterLiters !== null && (
                                  <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-2 text-[11px] text-sky-900 dark:text-sky-200 flex flex-wrap items-center justify-between gap-1">
                                    <span className="font-bold">
                                      💧{" "}
                                      {isAr
                                        ? `الحد الأدنى النظري لماء الإذابة (الخزان ${fertBac}) :`
                                        : `Eau minimale théorique de dissolution (Bac ${fertBac}) :`}
                                    </span>
                                    <span className="font-extrabold font-mono" dir="ltr">
                                      {bacDissolutionSummary.minWaterLiters.toFixed(1)} L
                                      <span className="font-normal opacity-80">
                                        {" "}
                                        ({bacDissolutionSummary.totalKg.toFixed(1)} kg ·{" "}
                                        {targetTotalHa > 0
                                          ? `${targetTotalHa.toFixed(2)} ha`
                                          : isAr
                                            ? "مرجع 1 هكتار"
                                            : "réf. 1 ha"}
                                        )
                                      </span>
                                    </span>
                                    <span className="w-full text-[10px] opacity-80">
                                      {isAr
                                        ? "حساب نظري مباشر حسب ذوبانية الكتالوج (غ/ل) دون إضافة هامش افتراضي."
                                        : "Calcul théorique direct d'après la solubilité catalogue (g/L), sans marge arbitraire ajoutée."}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (presc === "fert_pulverisation") {
                    return (
                      <div key={presc} className="border rounded-2xl p-3 sm:p-4 bg-muted/30 space-y-3 min-w-0">
                        <div className="flex flex-wrap justify-between items-center gap-2 border-b pb-1.5">
                          <h4 className="font-black text-xs text-primary uppercase flex items-center gap-1.5">
                            <SprayCan className="h-4 w-4 text-emerald-600" />
                            <span>{t("reco.form.fertilizerFoliar")}</span>
                          </h4>
                          <button
                            type="button"
                            onClick={() => {
                              const existingNums = pulvPassages.map(pp => {
                                const m = (pp.label || "").match(/\d+/);
                                return m ? parseInt(m[0], 10) : null;
                              }).filter((n): n is number => n !== null);
                              let nextIndex = 1;
                              while (existingNums.includes(nextIndex)) nextIndex++;

                              const newPass = createDefaultPulvPassage(
                                `pulv_${Date.now()}`,
                                `Pulvérisation ${nextIndex}`,
                                appDate
                              );
                              setPulvPassages(prev => [...prev, newPass]);
                              setActivePulvIndex(pulvPassages.length);
                            }}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg font-bold text-xs flex items-center gap-1 shadow-xs transition"
                          >
                            <Plus className="h-3.5 w-3.5" /> {t("reco.sub.addPulv", "+ Ajouter une pulvérisation")} ({pulvPassages.length + 1})
                          </button>
                        </div>

                        {/* Sélecteur de pulvérisations */}
                        <div className="flex flex-wrap gap-1.5 p-1 bg-background/60 rounded-xl border">
                          {pulvPassages.map((pp, idx) => (
                            <div key={pp.id} className="flex items-center">
                              <button
                                type="button"
                                onClick={() => setActivePulvIndex(idx)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-1.5 ${activePulvIndex === idx
                                  ? "bg-emerald-600 text-white shadow-xs"
                                  : "text-muted-foreground hover:bg-muted"
                                  }`}
                              >
                                <span>{pp.label}</span>
                                {pp.items.some(it => it.name && it.qty) && (
                                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                                )}
                              </button>
                              {pulvPassages.length > 1 && (
                                <button
                                  type="button"
                                  title={t("reco.sub.deletePassConfirm", "Supprimer ce passage")}
                                  onClick={() => {
                                    setPulvPassages(prev => prev.filter((_, i) => i !== idx));
                                    setActivePulvIndex(0);
                                  }}
                                  className="text-muted-foreground hover:text-destructive p-1"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>

                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <label className="block">
                              <span className="font-bold text-muted-foreground text-xs">{t("reco.sub.pulvPassName", "Nom du passage")}</span>
                              <input
                                type="text"
                                value={currentPulvPassage.label}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPulvPassages(prev => prev.map((p, i) => i === activePulvIndex ? { ...p, label: val } : p));
                                }}
                                className="mt-1 w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs font-bold"
                                placeholder={isAr ? "مثال: رشة 1" : "Ex: Passage 1"}
                              />
                            </label>
                            <div className="block">
                              <span className="font-bold text-muted-foreground text-xs block mb-1">{t("reco.sub.passPeriod", "Période de passage")}</span>
                              <div className="flex gap-1.5 mt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPulvPassages(prev => prev.map((p, i) => i === activePulvIndex ? { ...p, period: "matin" } : p));
                                  }}
                                  className={`flex-1 py-1.5 px-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 transition-all ${(currentPulvPassage.period || "matin") === "matin"
                                    ? "bg-amber-500/20 border-amber-500 text-amber-700 dark:text-amber-300 font-extrabold shadow-xs"
                                    : "bg-background border-input text-muted-foreground hover:bg-muted"
                                    }`}
                                >
                                  <span>🌅</span> {isAr ? "صباحاً" : "Matin"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPulvPassages(prev => prev.map((p, i) => i === activePulvIndex ? { ...p, period: "soir" } : p));
                                  }}
                                  className={`flex-1 py-1.5 px-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 transition-all ${currentPulvPassage.period === "soir"
                                    ? "bg-indigo-500/20 border-indigo-500 text-indigo-700 dark:text-indigo-300 font-extrabold shadow-xs"
                                    : "bg-background border-input text-muted-foreground hover:bg-muted"
                                    }`}
                                >
                                  <span>🌙</span> {isAr ? "مساءً" : "Soir"}
                                </button>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-2 min-w-0">
                            <div className="flex flex-wrap justify-between items-center gap-1.5 border-b pb-1">
                              <span className="font-extrabold uppercase text-primary text-[10px]">{t("reco.form.elementsPulv")}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setNewProductType("foliar");
                                  setNewProductName("");
                                  setNewProductPrice("");
                                  setNewProductUnit("kg");
                                  setNewProductDialogOpen(true);
                                }}
                                className="bg-primary/10 hover:bg-primary/20 text-primary px-2 py-0.5 rounded font-bold text-[10px]"
                              >
                                {t("reco.form.newFoliar")}
                              </button>
                            </div>
                            <div className="hidden sm:grid sm:grid-cols-12 gap-2 text-[10px] font-bold uppercase text-muted-foreground px-1 border-b">
                              <span className="col-span-5">{t("reco.form.element")}</span>
                              <span className="col-span-3 text-right">{t("reco.form.dosage")}</span>
                              <span className="col-span-2 text-center">{t("reco.form.unit")}</span>
                              <span className="col-span-2"></span>
                            </div>

                            {pulvItems.map((it, idx) => (
                              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center border-b sm:border-b-0 pb-2 sm:pb-0">
                                <select
                                  value={it.name}
                                  onChange={(e) => {
                                    const pName = e.target.value;
                                    const prod = products.find(p => p.name === pName);
                                    updatePulvItem(idx, {
                                      name: pName,
                                      unit: prod ? prod.unit : "kg",
                                      price: prod ? prod.price.toString() : "0"
                                    });
                                  }}
                                  className="sm:col-span-5 w-full min-w-0 max-w-full rounded border bg-background px-2 py-1.5 sm:py-1 text-xs"
                                >
                                  <option value="">{t("reco.form.choose")}</option>
                                  {foliarProducts.map((p) => {
                                    const lower = p.name.toLowerCase();
                                    let label = p.name;
                                    if (isAr && !/[\u0600-\u06FF]/.test(p.name)) {
                                      if (lower.includes("oligo")) label = `${p.name} / عناصر صغرى`;
                                      else if (lower.includes("phosphate de potas")) label = `${p.name} / فوسفات البوتاسيوم`;
                                      else if (lower.includes("acide ascorbique")) label = `${p.name} / حمض الأسكوربيك`;
                                      else if (lower.includes("citrate de potas")) label = `${p.name} / سيترات البوتاسيوم`;
                                      else if (lower.includes("borne") && lower.includes("zinc")) label = `${p.name} / بورون وزنك`;
                                      else if (lower.includes("sulfate de zinc")) label = `${p.name} / سلفات الزنك`;
                                    }
                                    return (
                                      <option key={p.name} value={p.name}>{label}</option>
                                    );
                                  })}
                                </select>
                                <div className="grid grid-cols-12 gap-2 items-center sm:contents">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={it.qty}
                                    onChange={(e) => updatePulvItem(idx, { qty: e.target.value })}
                                    placeholder={t("reco.form.qty")}
                                    className="col-span-6 sm:col-span-3 w-full min-w-0 rounded border bg-background px-2 py-1.5 sm:py-1 text-right text-xs"
                                  />
                                  <input
                                    value={it.unit}
                                    disabled
                                    placeholder={t("reco.form.unit")}
                                    className="col-span-4 sm:col-span-2 w-full min-w-0 rounded border bg-muted/40 px-2 py-1.5 sm:py-1 text-center text-xs text-muted-foreground"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => removePulvRow(idx)}
                                    className="col-span-2 sm:col-span-2 text-muted-foreground hover:text-destructive flex justify-center items-center py-1"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            ))}

                            <button
                              type="button"
                              onClick={addPulvRow}
                              className="bg-primary/5 hover:bg-primary/10 text-primary border border-dashed px-3 py-1.5 rounded-lg w-full font-bold text-[10px]"
                            >
                              {t("reco.form.addElementPulv")}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (presc === "phytosanitaire") {
                    return (
                      <div key={presc} className="border rounded-2xl p-3 sm:p-4 bg-muted/30 space-y-3 min-w-0">
                        <div className="flex flex-wrap justify-between items-center gap-2 border-b pb-1.5">
                          <h4 className="font-black text-xs text-primary uppercase flex items-center gap-1.5">
                            <FlaskConical className="h-4 w-4 text-violet-600" />
                            <span>{t("reco.form.phytosanitaire")}</span>
                          </h4>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPhytoAdvisorOpen(true)}
                              className="bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-2.5 py-1 rounded-lg font-bold text-xs flex items-center gap-1.5 shadow-xs transition"
                            >
                              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                              <span>{isAr ? "دليل المقاومة (IRAC/FRAC)" : "Guide Anti-Résistance (IRAC/FRAC)"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPhytoHistoryOpen(true)}
                              className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-2.5 py-1 rounded-lg font-bold text-xs flex items-center gap-1.5 shadow-xs transition"
                            >
                              <History className="h-3.5 w-3.5" />
                              <span>{t("reco.phyto.historyBtn", "Historique des traitements")}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const existingNums = phyPassages.map(ph => {
                                  const m = (ph.label || "").match(/\d+/);
                                  return m ? parseInt(m[0], 10) : null;
                                }).filter((n): n is number => n !== null);
                                let nextIndex = 1;
                                while (existingNums.includes(nextIndex)) nextIndex++;

                                const defaultLbl = isAr ? `معاملة ${nextIndex}` : `Traitement ${nextIndex}`;
                                const newPass = createDefaultPhytoPassage(
                                  `phy_${Date.now()}`,
                                  defaultLbl
                                );
                                setPhyPassages(prev => [...prev, newPass]);
                                setActivePhyIndex(phyPassages.length);
                              }}
                              className="bg-violet-600 hover:bg-violet-700 text-white px-2.5 py-1 rounded-lg font-bold text-xs flex items-center gap-1 shadow-xs transition"
                            >
                              <Plus className="h-3.5 w-3.5" /> {t("reco.sub.addPhyto", "+ Ajouter un traitement")} ({phyPassages.length + 1})
                            </button>
                          </div>
                        </div>

                        {/* Sélecteur de sous-programmes Phytosanitaire */}
                        <div className="flex flex-wrap gap-1.5 p-1 bg-background/60 rounded-xl border">
                          {phyPassages.map((ph, idx) => (
                            <div key={ph.id} className="flex items-center">
                              <button
                                type="button"
                                onClick={() => setActivePhyIndex(idx)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-1.5 ${activePhyIndex === idx
                                  ? "bg-violet-600 text-white shadow-xs"
                                  : "text-muted-foreground hover:bg-muted"
                                  }`}
                              >
                                <span>{ph.label}</span>
                                {ph.products.some(p => p.product) && (
                                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                                )}
                              </button>
                              {phyPassages.length > 1 && (
                                <button
                                  type="button"
                                  title={t("reco.sub.deleteTraitConfirm", "Supprimer ce traitement")}
                                  onClick={() => {
                                    setPhyPassages(prev => prev.filter((_, i) => i !== idx));
                                    setActivePhyIndex(0);
                                  }}
                                  className="text-muted-foreground hover:text-destructive p-1"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>

                        <div className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <label className="block">
                              <span className="font-bold text-muted-foreground text-xs">{t("reco.sub.phyTraitName", "Nom du traitement")}</span>
                              <input
                                type="text"
                                value={currentPhyPassage.label}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPhyPassages(prev => prev.map((p, i) => i === activePhyIndex ? { ...p, label: val } : p));
                                }}
                                className="mt-1 w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs font-bold"
                                placeholder={isAr ? "مثال: معاملة 1" : "Ex: Traitement 1"}
                              />
                            </label>
                            <label className="block">
                              <span className="font-bold text-muted-foreground text-xs">
                                {isAr ? "تاريخ هذا المرور" : "Date de ce passage"}
                              </span>
                              <input
                                type="date"
                                dir="ltr"
                                value={phyDate || appDate}
                                onChange={(e) => setPhyDate(e.target.value)}
                                className="mt-1 w-full rounded border border-input bg-background px-2.5 py-1.5 text-xs font-mono font-bold"
                              />
                            </label>
                            <div className="block">
                              <span className="font-bold text-muted-foreground text-xs block mb-1">{t("reco.sub.traitPeriod", "Période de traitement")}</span>
                              <div className="flex gap-1.5 mt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPhyPassages(prev => prev.map((p, i) => i === activePhyIndex ? { ...p, period: "matin" } : p));
                                  }}
                                  className={`flex-1 py-1.5 px-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 transition-all ${currentPhyPassage.period === "matin"
                                    ? "bg-amber-500/20 border-amber-500 text-amber-700 dark:text-amber-300 font-extrabold shadow-xs"
                                    : "bg-background border-input text-muted-foreground hover:bg-muted"
                                    }`}
                                >
                                  <span>🌅</span> {isAr ? "صباحاً" : "Matin"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPhyPassages(prev => prev.map((p, i) => i === activePhyIndex ? { ...p, period: "soir" } : p));
                                  }}
                                  className={`flex-1 py-1.5 px-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 transition-all ${(currentPhyPassage.period || "soir") === "soir"
                                    ? "bg-indigo-500/20 border-indigo-500 text-indigo-700 dark:text-indigo-300 font-extrabold shadow-xs"
                                    : "bg-background border-input text-muted-foreground hover:bg-muted"
                                    }`}
                                >
                                  <span>🌙</span> {isAr ? "مساءً" : "Soir"}
                                </button>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-3">
                            <div className="flex flex-wrap justify-between items-center gap-1.5 border-b pb-1">
                              <span className="font-extrabold uppercase text-primary text-[10px]">{t("reco.form.phytoActives")}</span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {phyProducts.length === 1 && (
                                  <button
                                    type="button"
                                    onClick={addSecondPhyProduct}
                                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-2 py-0.5 rounded font-bold text-[10px] flex items-center gap-1 shadow-xs transition active:scale-95"
                                    title="Associer un 2ème produit (mélange dans la même bouillie)"
                                  >
                                    <span>🧪</span>
                                    <span>{isAr ? "+ إضافة منتج ثانٍ (مادة مختلفة)" : "+ 2ème Produit"}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNewProductType("phyto");
                                    setNewProductName("");
                                    setNewProductPrice("");
                                    setNewProductCible("");
                                    setNewProductDosage("");
                                    setNewProductDar("");
                                    setNewProductUnit("kg");
                                    setNewProductDialogOpen(true);
                                  }}
                                  className="bg-primary/10 hover:bg-primary/20 text-primary px-2 py-0.5 rounded font-bold text-[10px]"
                                >
                                  {t("reco.form.newPhyto")}
                                </button>
                              </div>
                            </div>

                            {phyProducts.length >= 2 && (
                              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-2.5 flex flex-wrap items-center justify-between gap-2 text-indigo-900 dark:text-indigo-200">
                                <div className="flex items-center gap-2">
                                  <span className="text-base">🧪</span>
                                  <div>
                                    <p className="font-bold text-xs">
                                      {isAr
                                        ? "معاملة مشتركة بمنتجين (مادتان فعالتان مختلفتان في نفس الرش)"
                                        : "Recommandation à 2 produits (Mélange de 2 matières actives)"}
                                    </p>
                                    <p className="text-[10px] opacity-80">
                                      {isAr
                                        ? "يتم تطبيق المنتجين معاً في نفس خزان الماء (Bouillie commune)"
                                        : "Les 2 produits sont préparés ensemble dans la même cuve / bouillie"}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-[10px] font-bold bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-500/30">
                                  {isAr ? "خلط مشترك" : "Mélange 2 produits"}
                                </span>
                              </div>
                            )}

                            {phyProducts.map((p, idx) => (
                              <div key={idx} className="p-3 border rounded-xl bg-card space-y-2 relative">
                                <button
                                  type="button"
                                  onClick={() => removePhyRow(idx)}
                                  className="absolute right-2 top-2 text-muted-foreground hover:text-destructive"
                                >
                                  <X className="h-4 w-4" />
                                </button>

                                <div className="flex items-center justify-between pr-6">
                                  {idx === 0 ? (
                                    <span className="font-extrabold text-primary flex items-center gap-1.5 text-xs">
                                      <span className="h-5 w-5 rounded-md bg-primary/10 flex items-center justify-center text-[10px] font-bold">1</span>
                                      <span>{isAr ? "المنتج الأول (المادة الفعالة الأولى)" : "Produit 1 (Matière active 1)"}</span>
                                    </span>
                                  ) : idx === 1 ? (
                                    <span className="font-extrabold text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5 text-xs">
                                      <span className="h-5 w-5 rounded-md bg-indigo-500/20 flex items-center justify-center text-[10px] font-bold">2</span>
                                      <span>{isAr ? "المنتج الثاني (مادة فعالة مختلفة)" : "Produit 2 (Matière active différente)"}</span>
                                    </span>
                                  ) : (
                                    <span className="font-bold text-muted-foreground text-xs">
                                      {isAr ? `المنتج ${idx + 1}` : `Produit ${idx + 1}`}
                                    </span>
                                  )}
                                  {idx === 1 && (
                                    <span className="text-[10px] bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-bold px-2 py-0.5 rounded-full border border-indigo-500/30">
                                      {isAr ? "خلط مشترك" : "Association"}
                                    </span>
                                  )}
                                </div>

                                <div className="space-y-1">
                                  <select
                                    value={p.product}
                                    onChange={(e) => {
                                      const pName = e.target.value;
                                      const details = getPhytoProductDetails(pName, products);
                                      updatePhyItem(idx, {
                                        product: pName,
                                        price: details ? details.price : "0",
                                        dar: details ? details.dar : "",
                                        cible: details ? details.cible : "",
                                        dosage: details ? details.dosage : "",
                                      });
                                    }}
                                    className="w-full rounded border bg-background px-2 py-1 text-xs font-semibold"
                                  >
                                    <option value="">
                                      {isAr ? "-- اختيار المنتج التجاري / المادة الفعالة --" : "-- Choisir le produit / matière active --"}
                                    </option>
                                    {p.product && !phytoDropdownOptions.some(pr => pr.name === p.product) && (
                                      <option value={p.product}>
                                        {p.product} {getMatiereActive(p.product) ? `— (${getMatiereActive(p.product)})` : ""} {getIracFracCode(p.product) ? `[${getIracFracCode(p.product)}]` : ""}
                                      </option>
                                    )}
                                    {phytoDropdownOptions.map(pr => {
                                      const ma = pr.matiereActive || getMatiereActive(pr.name);
                                      const code = getIracFracCode(pr.name);
                                      return (
                                        <option key={pr.name} value={pr.name}>
                                          {pr.name} {ma ? `— (${ma})` : ""} {code ? `[${code}]` : ""}
                                        </option>
                                      );
                                    })}
                                  </select>
                                  {p.product && (() => {
                                    const activeIng = isAr ? getMatiereActiveAr(p.product) || getMatiereActive(p.product) : getMatiereActive(p.product);
                                    const iracFrac = getIracFracCode(p.product);
                                    const isFrac = iracFrac.includes("FRAC");
                                    const isMultiSite = iracFrac.includes("M0") || iracFrac.includes("M") || iracFrac.includes("M01") || iracFrac.includes("M04") || iracFrac.includes("M09");
                                    const stockInfo = getLiveStockStatus(p.product);
                                    const matchedProdStore = products.find((pr) => matchProductName(pr.name, p.product));
                                    const isPowderOrGranule = /\b(wg|wp|sg|sp|df|wdg|poudre|granul|soufre|cuivre|bouillie)\b/i.test(p.product);
                                    const stockUnit =
                                      stockInfo.unit ||
                                      (matchedProdStore?.unit === "kg" || isPowderOrGranule ? "kg" : "L");
                                    return (
                                      <div className="space-y-1.5 pt-0.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          {activeIng && (
                                            <span className="text-[10px] font-bold text-primary flex items-center gap-1 bg-primary/10 px-2 py-0.5 rounded-md">
                                              <span>🧪</span>
                                              <span>{isAr ? `المادة الفعالة : ${activeIng}` : `Matière active : ${activeIng}`}</span>
                                            </span>
                                          )}
                                          {iracFrac && (
                                            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md flex items-center gap-1 border shadow-xs ${isMultiSite
                                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                                              : isFrac
                                                ? "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/30"
                                                : "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30"
                                              }`}>
                                              <span>🛡️</span>
                                              <span>{isAr ? `تصنيف المقاومة : ${iracFrac}` : `Groupe : ${iracFrac}`}</span>
                                              {isMultiSite && (
                                                <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
                                                  ({isAr ? "متعدد المواقع / آمن" : "Multi-site"})
                                                </span>
                                              )}
                                            </span>
                                          )}
                                        </div>
                                        <span
                                          className={`text-[10px] block font-semibold ${stockInfo.status === "unknown"
                                              ? "text-muted-foreground"
                                              : stockInfo.qty > 0
                                                ? "text-emerald-600"
                                                : "text-amber-600"
                                            }`}
                                        >
                                          {stockInfo.status === "unknown"
                                            ? isAr
                                              ? `ℹ️ المخزون غير مُدرج في السجل (${stockUnit})`
                                              : `ℹ️ Stock inconnu (non renseigné — ${stockUnit})`
                                            : stockInfo.qty > 0
                                              ? isAr
                                                ? `📦 المخزون المتاح : ${stockInfo.qty.toFixed(1)} ${stockUnit}`
                                                : `📦 Stock dispo : ${stockInfo.qty.toFixed(1)} ${stockUnit}`
                                              : isAr
                                                ? `⚠️ المخزون نافد (0 ${stockUnit}) — يتطلب شراء`
                                                : `⚠️ Stock nul (0 ${stockUnit}) — Achat requis`}
                                        </span>
                                      </div>
                                    );
                                  })()}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-muted-foreground flex items-center gap-1">
                                      <span>🎯</span>
                                      <span>{isAr ? "الهدف (المرض / الآفة) :" : "Cible (Maladie / Ravageur) :"}</span>
                                    </label>
                                    <input
                                      placeholder={isAr ? "مثال: تثقب، بياض دقيقي، جرب..." : "Ex: Coryneum, Oïdium, Tavelure..."}
                                      value={p.cible}
                                      onChange={(e) => updatePhyItem(idx, { cible: e.target.value })}
                                      className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-xs font-semibold"
                                    />
                                  </div>

                                  <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-muted-foreground flex items-center gap-1">
                                      <span>⚖️</span>
                                      <span>{isAr ? "الجرعة (لكل 100 لتر ماء أو للهكتار) :" : "Dose (par hl ou par ha) :"}</span>
                                    </label>
                                    <input
                                      placeholder={isAr ? "مثال: 30 إلى 50 غ / 100 لتر" : "Ex: 30 à 50 g / hl"}
                                      value={p.dosage}
                                      onChange={(e) => updatePhyItem(idx, { dosage: e.target.value })}
                                      className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-xs font-semibold"
                                    />
                                  </div>

                                  <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-muted-foreground flex items-center gap-1">
                                      <span>💧</span>
                                      <span>{isAr ? "حجم الماء / المحلول (لتر) :" : "Volume de bouillie (Litres) :"}</span>
                                    </label>
                                    <input
                                      placeholder={isAr ? "مثال: 1000 لتر" : "Ex: 1000"}
                                      inputMode="decimal"
                                      value={p.volume}
                                      onChange={(e) => updatePhyItem(idx, { volume: e.target.value })}
                                      className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-xs font-semibold"
                                    />
                                  </div>

                                  <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-muted-foreground flex items-center gap-1">
                                      <span>⏳</span>
                                      <span>{isAr ? "فترة الأمان قبل الجني (DAR بالأيام) :" : "Délai Avant Récolte (DAR en jours) :"}</span>
                                    </label>
                                    <input
                                      placeholder={isAr ? "مثال: 7 أو 14 يوم" : "Ex: 7j"}
                                      value={p.dar}
                                      onChange={(e) => updatePhyItem(idx, { dar: e.target.value })}
                                      className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-xs font-semibold"
                                    />
                                  </div>
                                </div>
                              </div>
                            ))}

                            {/* Détection et Analyse Agronomique de Compatibilité (Tank Mix) */}
                            {phyProducts.length >= 2 && (!phyProducts[0]?.product || !phyProducts[1]?.product) && (
                              <div className="rounded-xl border border-dashed border-indigo-500/30 bg-indigo-500/5 p-2.5 text-center text-xs text-indigo-700 dark:text-indigo-300 flex items-center justify-center gap-2">
                                <span className="text-base">💡</span>
                                <span className="font-medium">
                                  {isAr
                                    ? "اختر المنتجين أعلاه للتحقق الفوري والآلي من التوافق الكيميائي في الخزان (Tank Mix)"
                                    : "Sélectionnez les 2 produits ci-dessus pour lancer la vérification automatique de compatibilité en cuve"}
                                </span>
                              </div>
                            )}

                            {tankMixCheck && (
                              <div
                                className={`rounded-2xl border-2 p-3.5 space-y-2.5 shadow-xs transition-all ${tankMixCheck.status === "compatible"
                                  ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-950 dark:text-emerald-100"
                                  : tankMixCheck.isBlocking || tankMixCheck.status === "incompatible"
                                    ? "bg-red-50 dark:bg-red-950/30 border-red-400 text-red-950 dark:text-red-100 ring-2 ring-red-500/20"
                                    : "bg-amber-500/15 border-amber-500/50 text-amber-950 dark:text-amber-100"
                                  }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2.5">
                                    <span className="text-2xl shrink-0 mt-0.5">
                                      {tankMixCheck.status === "compatible" ? "✅" : tankMixCheck.isBlocking || tankMixCheck.status === "incompatible" ? "⛔" : "⚠️"}
                                    </span>
                                    <div>
                                      <h5 className="font-extrabold text-xs sm:text-sm tracking-tight">
                                        {tankMixCheck.title}
                                      </h5>
                                      <p className="text-xs mt-1 font-medium leading-relaxed opacity-90">
                                        {tankMixCheck.message}
                                      </p>
                                    </div>
                                  </div>
                                  <span
                                    className={`shrink-0 text-[10px] font-black uppercase px-2.5 py-1 rounded-full border shadow-xs ${tankMixCheck.status === "compatible"
                                      ? "bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border-emerald-500/30"
                                      : tankMixCheck.isBlocking || tankMixCheck.status === "incompatible"
                                        ? "bg-red-600 text-white border-red-700 animate-pulse"
                                        : "bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-500/40"
                                      }`}
                                  >
                                    {tankMixCheck.status === "compatible"
                                      ? (isAr ? "خلط متوافق" : "Compatible")
                                      : tankMixCheck.isBlocking || tankMixCheck.status === "incompatible"
                                        ? (isAr ? "⛔ حظر / Bloquant" : "⛔ Bloquant")
                                        : (isAr ? "انتباه" : "Attention")}
                                  </span>
                                </div>

                                {tankMixCheck.advice && (
                                  <div
                                    className={`flex items-start gap-2 rounded-xl p-2.5 text-xs font-semibold ${tankMixCheck.status === "compatible"
                                      ? "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200"
                                      : tankMixCheck.isBlocking || tankMixCheck.status === "incompatible"
                                        ? "bg-red-100/80 dark:bg-red-900/40 text-red-900 dark:text-red-100 font-bold"
                                        : "bg-amber-500/20 text-amber-900 dark:text-amber-200"
                                      }`}
                                  >
                                    <span className="shrink-0 text-base">{tankMixCheck.status === "compatible" ? "📋" : "💡"}</span>
                                    <div className="space-y-0.5">
                                      <span className="font-extrabold text-[11px] block">
                                        {tankMixCheck.status === "compatible"
                                          ? (isAr ? "بروتوكول إذابة الخزان (Règle WALES) :" : "Ordre d'incorporation dans la cuve :")
                                          : (isAr ? "توجيه وقائي إلزامي :" : "Consigne agronomique obligatoire :")}
                                      </span>
                                      <span className="text-[11px] font-normal leading-normal">{tankMixCheck.advice}</span>
                                    </div>
                                  </div>
                                )}

                                {(tankMixCheck.codeA || tankMixCheck.codeB) && (
                                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-current/15 text-[10px]">
                                    <span className="font-bold opacity-80">{isAr ? "تصنيف المواد الفعالة :" : "Modes d'action (FRAC/IRAC) :"}</span>
                                    {tankMixCheck.codeA && (
                                      <span className="bg-background/80 px-2 py-0.5 rounded border font-mono font-bold">
                                        {phyProducts[0]?.product}: {tankMixCheck.codeA}
                                      </span>
                                    )}
                                    <span>+</span>
                                    {tankMixCheck.codeB && (
                                      <span className="bg-background/80 px-2 py-0.5 rounded border font-mono font-bold">
                                        {phyProducts[1]?.product}: {tankMixCheck.codeB}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Bannière ROUGE bloquante : Conflit temporel (<= 14j), Rotation FRAC/IRAC ou Quota annuel */}
                            {temporalConflicts.length > 0 && (
                              <div className="space-y-2">
                                {temporalConflicts.map((c, cIdx) => (
                                  <div
                                    key={`${c.rule}-${c.productName}-${c.conflictDate}-${cIdx}`}
                                    className="rounded-2xl border-2 border-red-400 bg-red-50 dark:bg-red-950/30 p-3.5 text-red-950 dark:text-red-100 ring-2 ring-red-500/20 space-y-1.5 shadow-xs"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-start gap-2 min-w-0">
                                        <span className="text-xl shrink-0">⛔</span>
                                        <div className="min-w-0">
                                          <h5 className="font-extrabold text-xs sm:text-sm tracking-tight break-words">
                                            {c.title}
                                          </h5>
                                          <p className="text-xs mt-0.5 font-medium leading-relaxed break-words">
                                            {c.message}
                                          </p>
                                        </div>
                                      </div>
                                      <span className="shrink-0 text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-red-600 text-white border border-red-700 animate-pulse">
                                        {isAr ? "⛔ حظر / Bloquant" : "⛔ Bloquant"}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-red-800 dark:text-red-200 pt-1 border-t border-red-300/60">
                                      <span>
                                        📅 {isAr ? "تاريخ التوصية المتعارضة:" : "Recommandation en conflit :"}{" "}
                                        <span dir="ltr" className="font-mono">{c.conflictDate}</span>
                                      </span>
                                      <span>·</span>
                                      <span>
                                        {isAr ? "الحالة:" : "Statut :"}{" "}
                                        {c.conflictStatus === "envoyee"
                                          ? isAr ? "قيد الانتظار" : "En attente"
                                          : c.conflictStatus === "acceptee"
                                            ? isAr ? "مقبولة" : "Acceptée"
                                            : isAr ? "منفذة" : "Exécutée"}
                                      </span>
                                      {c.sharedCode && (
                                        <>
                                          <span>·</span>
                                          <span dir="ltr" className="font-mono bg-red-100 dark:bg-red-900/50 px-1.5 py-0.5 rounded">
                                            {c.sharedCode}
                                          </span>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Bannière ROUGE bloquante : DAR par passage avant envoi */}
                            {!darCheck.isCompliant && darCheck.blockingErrors.length > 0 && (
                              <div className="space-y-2">
                                {darCheck.blockingErrors.map((err, dIdx) => (
                                  <div
                                    key={`dar-block-${dIdx}`}
                                    className="rounded-2xl border-2 border-red-400 bg-red-50 dark:bg-red-950/30 p-3.5 text-red-950 dark:text-red-100 ring-2 ring-red-500/20 space-y-1 shadow-xs"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-start gap-2 min-w-0">
                                        <span className="text-xl shrink-0">⏳</span>
                                        <p className="text-xs font-bold leading-relaxed break-words">{err}</p>
                                      </div>
                                      <span className="shrink-0 text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-red-600 text-white border border-red-700 animate-pulse">
                                        {isAr ? "⛔ حظر DAR" : "⛔ DAR Bloquant"}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}

                            {darCheck.isCompliant && darCheck.warnings.length > 0 && (
                              <div className="space-y-1.5">
                                {darCheck.warnings.map((warn, wIdx) => (
                                  <div
                                    key={`dar-warn-${wIdx}`}
                                    className="rounded-xl border border-amber-400 bg-amber-50 dark:bg-amber-950/30 p-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-start gap-2"
                                  >
                                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                                    <span className="break-words">{warn}</span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {phyProducts.length === 1 ? (
                              <button
                                type="button"
                                onClick={addSecondPhyProduct}
                                className="bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border-2 border-dashed border-indigo-500/40 p-2.5 rounded-xl w-full font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition active:scale-95"
                              >
                                <span className="text-base">🧪</span>
                                <span>
                                  {isAr
                                    ? "+ إضافة منتج ثانٍ بمادة فعالة مختلفة (معاملة ثنائية / خلط مشترك)"
                                    : "+ Ajouter un 2ème produit avec une matière active différente (Traitement combiné)"}
                                </span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={addPhyRow}
                                className="bg-primary/5 hover:bg-primary/10 text-primary border border-dashed px-3 py-1.5 rounded-lg w-full font-bold text-[10px] flex items-center justify-center gap-1"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>{isAr ? "+ إضافة مادة فعالة أخرى" : "+ Ajouter une autre matière active"}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }
                  return null;
                })}
              </div>
            )}

            {/* Photos Upload */}
            <div>
              <p className="mb-1 font-bold uppercase text-muted-foreground">
                {t("reco.form.photos")} ({files.length}/6)
              </p>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed px-3 py-2 text-muted-foreground hover:bg-muted/40 transition-all font-semibold">
                <Camera className="h-4 w-4" />
                {t("reco.form.addPhotos")}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const list = Array.from(e.target.files ?? []);
                    if (list.length) setFiles((f) => [...f, ...list].slice(0, 6));
                    e.currentTarget.value = "";
                  }}
                />
              </label>
              {files.length > 0 && (
                <ul className="mt-2 grid grid-cols-4 gap-2">
                  {files.map((f, i) => (
                    <li key={i} className="relative group border rounded-lg overflow-hidden">
                      <span className="truncate block p-1 max-w-full text-[9px] font-semibold bg-muted text-center">{f.name}</span>
                      <button
                        onClick={() => setFiles((arr) => arr.filter((_, idx) => idx !== i))}
                        className="absolute right-1 top-1 bg-destructive text-white rounded-full p-0.5"
                        type="button"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-col gap-2 pt-2 w-full min-w-0">
              {draftRestored && !recoToEdit && !duplicateMode && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/50 bg-sky-50 dark:bg-sky-950/30 px-3 py-2 text-[11px] text-sky-900 dark:text-sky-200">
                  <span className="font-semibold">
                    💾 {isAr ? "تم استرجاع مسودة محلية غير مرسلة." : "Brouillon local restauré automatiquement."}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        localStorage.removeItem(draftStorageKey);
                      } catch {
                        // ignore
                      }
                      setDraftRestored(false);
                      reset();
                    }}
                    className="font-bold underline hover:opacity-80 shrink-0"
                  >
                    {isAr ? "مسح المسودة" : "Effacer"}
                  </button>
                </div>
              )}

              {isAdminRole && (
                <button
                  type="button"
                  onClick={() => submit(true)}
                  disabled={submitting || anyPhytoBlocking}
                  className={`inline-flex min-h-11 w-full max-w-full box-border items-center justify-center gap-2 rounded-xl text-white font-bold text-xs uppercase px-3 py-2 text-center whitespace-normal active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed shadow-md transition ${anyPhytoBlocking ? "bg-red-600" : "bg-emerald-600 hover:bg-emerald-700"
                    }`}
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    {blockingTankMix
                      ? blockingTankMix.check.isDoubleEmploi
                        ? (isAr ? "⛔ مرفوض: تكرار نفس المادة الفعالة" : "⛔ Bloqué : Double emploi de matière active")
                        : (isAr ? "⛔ مرفوض: تعارض كيميائي في الخزان" : "⛔ Bloqué : Incompatibilité Tank-Mix")
                      : blockingDarError
                        ? (isAr ? "⛔ مرفوض: تجاوز فترة الأمان قبل الجني (DAR)" : "⛔ Bloqué : Délai Avant Récolte (DAR) dépassé")
                        : anyFertDurationError
                          ? (isAr ? "⛔ مرفوض: مدد الري غير متناسقة" : "⛔ Bloqué : Durées de fertigation incohérentes")
                          : blockingTemporalConflict
                            ? blockingTemporalConflict.rule === "interval_14d"
                              ? (isAr ? "⛔ مرفوض: تكرار خلال ≤ 14 يوماً" : "⛔ Bloqué : Répétition ≤ 14 jours")
                              : blockingTemporalConflict.rule === "quota_season"
                                ? (isAr ? "⛔ مرفوض: تم تجاوز الحد السنوي" : "⛔ Bloqué : Quota annuel dépassé")
                                : (isAr ? "⛔ مرفوض: نفس مجموعة المقاومة FRAC/IRAC" : "⛔ Bloqué : Rotation FRAC/IRAC obligatoire")
                            : submitting
                              ? (isAr ? "جارٍ الاعتماد..." : "Validation en cours...")
                              : duplicateMode
                                ? (isAr ? "تفعيل التوصية المنسوخة مع الشراء" : "Valider la copie & ses Achats")
                                : (isAr ? "اعتماد التوصية والمشتريات (الشهر السابق)" : "Valider Recommandation & Achats (Mois précédent)")}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => submit(false)}
                disabled={submitting || anyPhytoBlocking}
                className={`inline-flex min-h-10 w-full max-w-full box-border items-center justify-center gap-2 rounded-xl border text-xs font-bold uppercase px-3 py-2 text-center whitespace-normal active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed transition ${anyPhytoBlocking
                  ? "border-red-400 bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300"
                  : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"
                  }`}
              >
                <Send className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {blockingTankMix
                    ? blockingTankMix.check.isDoubleEmploi
                      ? (isAr ? "⛔ مرفوض: تكرار نفس المادة الفعالة" : "⛔ Bloqué : Double emploi de matière active")
                      : (isAr ? "⛔ مرفوض: تعارض كيميائي في الخزان" : "⛔ Bloqué : Incompatibilité Tank-Mix")
                    : blockingDarError
                      ? (isAr ? "⛔ مرفوض: تجاوز فترة الأمان قبل الجني (DAR)" : "⛔ Bloqué : Délai Avant Récolte (DAR) dépassé")
                      : anyFertDurationError
                        ? (isAr ? "⛔ مرفوض: مدد الري غير متناسقة" : "⛔ Bloqué : Durées de fertigation incohérentes")
                        : blockingTemporalConflict
                          ? blockingTemporalConflict.rule === "interval_14d"
                            ? (isAr ? "⛔ مرفوض: تكرار خلال ≤ 14 يوماً" : "⛔ Bloqué : Répétition ≤ 14 jours")
                            : blockingTemporalConflict.rule === "quota_season"
                              ? (isAr ? "⛔ مرفوض: تم تجاوز الحد السنوي" : "⛔ Bloqué : Quota annuel dépassé")
                              : (isAr ? "⛔ مرفوض: نفس مجموعة المقاومة FRAC/IRAC" : "⛔ Bloqué : Rotation FRAC/IRAC obligatoire")
                          : submitting
                            ? t("gen.sending")
                            : duplicateMode
                              ? (isAr ? "حفظ التوصية المنسوخة (قيد الانتظار)" : "Créer la recommandation dupliquée (En attente)")
                              : recoToEdit
                                ? t("reco.form.saveChanges")
                                : isAr
                                  ? `${t("reco.form.submit")} (قيد الانتظار)`
                                  : `${t("reco.form.submit")} (En attente)`}
                </span>
              </button>

              {recoToEdit && !duplicateMode && (
                <button
                  type="button"
                  onClick={() => {
                    setDuplicateMode(true);
                    setCreatedAtDate(new Date().toISOString().slice(0, 10));
                    toast.info(
                      isAr
                        ? "تم تفعيل وضع النسخ! يمكنك تعديل التاريخ أو القيم ثم الحفظ لإنشاء توصية جديدة."
                        : "Mode duplication activé ! Modifiez la date ou les valeurs puis enregistrez pour créer une nouvelle recommandation."
                    );
                  }}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 text-xs font-bold uppercase active:scale-95 transition"
                >
                  <Copy className="h-4 w-4" />
                  <span>{isAr ? "نسخ كتوصية جديدة" : "Dupliquer comme nouvelle recommandation"}</span>
                </button>
              )}
            </div>

            {recoToEdit && !duplicateMode && (
              <button
                type="button"
                onClick={async () => {
                  if (
                    !window.confirm(
                      isAr
                        ? "هل أنت متأكد من حذف هذه التوصية نهائياً؟"
                        : "Voulez-vous vraiment supprimer définitivement cette recommandation ?"
                    )
                  )
                    return;
                  try {
                    await remove.mutateAsync(recoToEdit.id);
                    toast.success(isAr ? "تم حذف التوصية بنجاح!" : "Recommandation supprimée avec succès !");
                    onOpenChange(false);
                  } catch (e) {
                    toast.error(isAr ? "حدث خطأ أثناء حذف التوصية" : "Erreur lors de la suppression de la recommandation");
                  }
                }}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/20 px-4 text-sm font-bold uppercase active:scale-95 transition"
              >
                <Trash2 className="h-4 w-4" />{" "}
                <span>{isAr ? "حذف هذه التوصية" : "Supprimer cette recommandation"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSafeClose(false)}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-muted-foreground/20 text-muted-foreground hover:bg-muted/30 text-xs font-semibold active:scale-95 transition"
            >
              <X className="h-3.5 w-3.5" />
              <span>{isAr ? "إلغاء وإغلاق" : "Annuler et fermer"}</span>
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Product Creation Dialog */}
      <Dialog open={newProductDialogOpen} onOpenChange={setNewProductDialogOpen}>
        <DialogContent
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          className="fixed left-2 right-2 top-1/2 -translate-y-1/2 translate-x-0 w-auto max-w-[calc(100vw-1rem)] max-h-[90dvh] overflow-y-auto overflow-x-hidden p-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-md rounded-2xl bg-card text-card-foreground text-xs"
        >
          <DialogHeader>
            <DialogTitle className="text-sm font-black uppercase tracking-wide">
              {newProductType === "foliar" ? t("reco.form.createFoliar") : t("reco.form.createPhyto")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label className="font-bold text-muted-foreground uppercase text-[10px]">{t("reco.form.productName")}</Label>
              <Input
                value={newProductName}
                onChange={(e) => setNewProductName(e.target.value)}
                placeholder={t("reco.form.productNamePlaceholder")}
                className="mt-1"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <Label className="font-bold text-muted-foreground uppercase text-[10px]">{t("reco.form.unit")}</Label>
                <select
                  value={newProductUnit}
                  onChange={(e) => setNewProductUnit(e.target.value)}
                  className="mt-1 w-full rounded border border-input bg-background px-3 py-2 text-sm font-semibold"
                >
                  <option value="kg">kg</option>
                  <option value="litres">litres</option>
                </select>
              </div>
              <div>
                <Label className="font-bold text-muted-foreground uppercase text-[10px]">{t("reco.form.price")}</Label>
                <Input
                  type="number"
                  value={newProductPrice}
                  onChange={(e) => setNewProductPrice(e.target.value)}
                  placeholder={t("reco.form.pricePlaceholder")}
                  className="mt-1"
                />
              </div>
            </div>
            {newProductType === "phyto" && (
              <>
                <div>
                  <Label className="font-bold text-muted-foreground uppercase text-[10px]">{t("reco.form.cibleLabel")}</Label>
                  <Input
                    value={newProductCible}
                    onChange={(e) => setNewProductCible(e.target.value)}
                    placeholder={t("reco.form.ciblePlaceholder")}
                    className="mt-1"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="font-bold text-muted-foreground uppercase text-[10px]">{t("reco.form.dosageDefault")}</Label>
                    <Input
                      value={newProductDosage}
                      onChange={(e) => setNewProductDosage(e.target.value)}
                      placeholder={t("reco.form.dosagePlaceholder")}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label className="font-bold text-muted-foreground uppercase text-[10px]">{t("reco.form.darLabel")}</Label>
                    <Input
                      type="number"
                      value={newProductDar}
                      onChange={(e) => setNewProductDar(e.target.value)}
                      placeholder={t("reco.form.darLabel")}
                      className="mt-1"
                    />
                  </div>
                </div>
              </>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setNewProductDialogOpen(false)}>
              {t("irr.cancel")}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                if (!newProductName.trim()) {
                  return toast.error(t("reco.form.errorProductNameRequired"));
                }
                const isPhyto = newProductType === "phyto";
                const noteValue = isPhyto
                  ? JSON.stringify({ cible: newProductCible.trim(), dosage: newProductDosage.trim() })
                  : "";

                addProduct({
                  name: newProductName.trim(),
                  type: isPhyto ? "phytosanitaire" : "foliaire",
                  solubility: isPhyto ? (parseFloat(newProductDar) || 0) : 0,
                  time: 0,
                  note: noteValue,
                  price: parseFloat(newProductPrice) || 0,
                  unit: newProductUnit as "kg" | "litres",
                });

                toast.success(t("reco.form.successProductCreated"));
                setNewProductDialogOpen(false);
              }}
            >
              {t("irr.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Historique des Traitements Phyto & Rotation Matières Actives */}
      <PhytoHistoryModal
        open={phytoHistoryOpen}
        onOpenChange={setPhytoHistoryOpen}
        currentCrops={cropGroups}
      />
      <PhytoAdvisorModal
        open={phytoAdvisorOpen}
        onOpenChange={setPhytoAdvisorOpen}
        cropGroup={cropGroups[0]}
        plannedDate={phyDate || appDate}
        initialSpecies={(() => {
          const joined = cropGroups.map((g) => String(g).toLowerCase()).join(" ");
          if (joined.includes("oliv") || /\bp[1-4]\b/.test(joined)) return "olivier";
          if (joined.includes("pomm") || /\bp[78]\b/.test(joined)) return "pommier";
          if (joined.includes("nablara") || joined.includes("redix") || joined.includes("nectar") || /\bp[56]\b/.test(joined)) {
            return "nectarinier";
          }
          return "nectarinier";
        })()}
        selectedSpecies={(() => {
          const list: Array<"olivier" | "pommier" | "nectarinier"> = [];
          for (const g of cropGroups) {
            const s = String(g).toLowerCase();
            if ((s.includes("oliv") || /^p[1-4]$/.test(s)) && !list.includes("olivier")) list.push("olivier");
            if ((s.includes("pomm") || /^p[78]$/.test(s)) && !list.includes("pommier")) list.push("pommier");
            if ((s.includes("nablara") || s.includes("redix") || s.includes("nectar") || /^p[56]$/.test(s)) && !list.includes("nectarinier")) {
              list.push("nectarinier");
            }
          }
          return list;
        })()}
        estimatedSprayVolumeL={(() => {
          let vol = 0;
          for (const g of cropGroups) {
            const s = String(g).toLowerCase();
            if (s === "oliviers") vol += 4 * 500; // P1–P4 : 4 parcelles × 500 L
            else if (s === "pommiers") vol += 2 * 500; // P7–P8 : 2 parcelles × 500 L
            else if (s === "nablara" || s === "redix25") vol += 1000; // 1 parcelle × 1 000 L
            else if (s === "nectarinier") vol += 2 * 1000;
            else if (/^p[1-4]$/.test(s) || /^p[78]$/.test(s)) vol += 500;
            else if (/^p[56]$/.test(s)) vol += 1000;
          }
          return vol;
        })()}
        onSelectIngredient={handleSelectFromAdvisor}
      />
    </>
  );
}
