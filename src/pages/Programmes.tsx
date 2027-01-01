import { useEffect, useMemo, useState } from "react";
import ReactDOM from "react-dom";
import { Link, useNavigate } from "@/lib/router-compat";
import { formatDateFR, formatNumber } from "@/lib/format";
import { useSearchParams, Navigate } from "react-router-dom";
import {
  Droplets,
  Sprout,
  ArrowRight,
  Plus,
  Pencil,
  Trash2,
  SprayCan,
  Bug,
  Search,
  Database,
  CircleDollarSign,
  Coins,
  Clock,
  AlertCircle,
  TrendingUp,
  Sparkles,
  Layers,
  ShoppingCart,
  Check,
  CheckCircle2,
  CheckSquare,
  X,
  Calendar,
  RefreshCw,
  FileText,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { useAllModuleRecords, useModuleActions } from "@/lib/modules-store";
import { useParcels, useParcelActions } from "@/lib/parcel-store";
import {
  ListPageShell,
  ProgramFiltersBar,
  matchesFilters,
  useFilters,
  useYearsFromDates,
  MONTHS_FR,
} from "@/components/programs/ProgramFiltersBar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { useDisplayRole } from "@/lib/display-role";
import { useProducts, useProductActions } from "@/lib/products-store";
import { useSuppliers, useSupplierReadNotice, useSupplierActions, type SupplierPurchase, debitProductStock } from "@/lib/suppliers-store";
import { checkRecoStock, parsePhytoProductQuantity, safeParseFloat } from "@/lib/stock-alerts";
import { SPECIES_SUMMARIES } from "@/data/extra_farm_data";
import { type FertilizerProduct } from "@/data/fertilizers";
import { toast } from "sonner";
import { useRecommendations, useRecommendationActions, type Recommendation } from "@/lib/cloud/recommendations";
import { useProfilesMap } from "@/lib/cloud/alerts";
import { RecommendationDetailDialog } from "@/components/RecommendationDetailDialog";
import { StatsModule } from "@/components/stats/StatsModule";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { getMatiereActive, PHYTO_DATABASE } from "@/data/phytosanitaires";
import { AgronomicPlanningCalendar } from "@/components/programs/AgronomicPlanningCalendar";
import { validateRecommendationAndPurchases, syncPurchasesForAcceptedRecos } from "@/lib/reco-validation";

interface IrrRec {
  id: string;
  parcelId: string;
  createdAt: number;
  mode: "date" | "mensuel";
  date?: string;
  duration?: string;
  month?: string;
  year?: string;
  days?: string[];
  startHour?: string;
}

interface FertRec {
  id: string;
  parcelId: string;
  createdAt: number;
  date: string;
  total: number;
}

function irrDate(r: IrrRec): string | undefined {
  if (r.date) return r.date;
  if (r.year && r.month) {
    const idx = MONTHS_FR.indexOf(r.month);
    if (idx >= 0) return `${r.year}-${String(idx + 1).padStart(2, "0")}-01`;
  }
  return undefined;
}

type TypeFilter = "all" | "irrigation" | "fertilisation" | "pulverisation" | "phytosanitaire";

function formatMoney(val: number) {
  return new Intl.NumberFormat("fr-DZ", {
    style: "currency",
    currency: "DZD",
    maximumFractionDigits: 0
  })
    .format(val)
    .replace("DZD", "DA");
}

const CROP_GROUP_LABELS: Record<string, string> = {
  oliviers: "Oliviers",
  pommiers: "Pommiers",
  nectarinier: "Nectarinier",
  redix25: "REDIX 25",
  nablara: "NABLARA",
  casuarina: "Casuarina",
  autres: "Autres",
};

function EditPurchaseInlineForm({
  purchase,
  onSave,
  onCancel,
  supplierOptions = [],
}: {
  purchase: SupplierPurchase;
  onSave: (id: string, patch: Partial<SupplierPurchase>) => void;
  onCancel: () => void;
  supplierOptions?: string[];
}) {
  const [supplierName, setSupplierName] = useState(purchase.supplierName);
  const [isNewSupplier, setIsNewSupplier] = useState(false);
  const allSupplierOptions = Array.from(
    new Set([purchase.supplierName, ...supplierOptions].filter((s) => Boolean(s && s.trim())))
  );
  const [purchaseDate, setPurchaseDate] = useState(purchase.purchaseDate);
  const [productName, setProductName] = useState(purchase.productName);
  const [quantity, setQuantity] = useState<number | string>(purchase.quantity);
  const [unit, setUnit] = useState<"kg" | "litres">(purchase.unit || "kg");
  const initialPu = purchase.pricePerUnit > 0
    ? purchase.pricePerUnit
    : purchase.quantity > 0
      ? Math.round((purchase.totalCost / purchase.quantity) * 100) / 100
      : 0;
  const [pricePerUnit, setPricePerUnit] = useState<number | string>(initialPu);
  const [consumed, setConsumed] = useState<number | string>(purchase.consumed ?? 0);
  const [paidAmount, setPaidAmount] = useState<number | string>(purchase.paidAmount ?? 0);

  const numQty = parseFloat(String(quantity)) || 0;
  const numPu = parseFloat(String(pricePerUnit)) || 0;
  const numConsumed = parseFloat(String(consumed)) || 0;
  const numPaid = parseFloat(String(paidAmount)) || 0;

  const totalCost = parseFloat((numQty * numPu).toFixed(2));
  const remainingPay = parseFloat((totalCost - numPaid).toFixed(2));
  const remainingQty = parseFloat((numQty - numConsumed).toFixed(2));

  const handleSolder = () => {
    setPaidAmount(totalCost);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!productName.trim()) return toast.error("Nom du produit requis");
    if (numQty <= 0) return toast.error("La quantité achetée doit être supérieure à 0");
    if (numPu < 0) return toast.error("Le prix unitaire ne peut pas être négatif");

    onSave(purchase.id, {
      supplierName: supplierName.trim() || purchase.supplierName,
      purchaseDate,
      productName: productName.trim(),
      quantity: numQty,
      unit,
      pricePerUnit: numPu,
      totalCost,
      consumed: numConsumed,
      paidAmount: numPaid,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="p-3.5 mb-3 rounded-2xl border-2 border-primary/40 bg-primary/5 space-y-3 shadow-md animate-in fade-in">
      <div className="flex items-center justify-between border-b border-primary/20 pb-2">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
            <Pencil className="h-4 w-4" />
          </div>
          <div>
            <h4 className="font-bold text-sm text-foreground flex items-center gap-1.5">
              <span>Modifier la ligne :</span>
              <span className="text-primary font-black underline">{purchase.productName}</span>
            </h4>
            <p className="text-[10px] text-muted-foreground">
              Ajustez le fournisseur, la quantité, le prix unitaire ou la situation de paiement. Les totaux sont recalculés en direct.
            </p>
          </div>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} className="h-7 w-7 p-0 rounded-full hover:bg-muted" title="Fermer">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
        <div>
          <Label className="text-[10px] font-bold text-primary">Fournisseur</Label>
          {!isNewSupplier ? (
            <select
              value={supplierName}
              onChange={(e) => {
                if (e.target.value === "__NEW_SUPPLIER__") {
                  setIsNewSupplier(true);
                  setSupplierName("");
                } else {
                  setSupplierName(e.target.value);
                }
              }}
              className="mt-1 h-8 w-full rounded-lg border border-input bg-background px-2 text-xs font-semibold outline-none focus:ring-2 focus:ring-primary/30"
            >
              {allSupplierOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              <option value="__NEW_SUPPLIER__">+ Nouveau fournisseur…</option>
            </select>
          ) : (
            <div className="mt-1 flex gap-1">
              <Input
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Nom du fournisseur..."
                className="h-8 rounded-lg bg-background text-xs font-semibold"
                autoFocus
                required
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsNewSupplier(false);
                  setSupplierName(purchase.supplierName);
                }}
                className="h-8 px-2 rounded-lg text-[10px]"
                title="Revenir à la liste"
              >
                Liste
              </Button>
            </div>
          )}
        </div>

        <div>
          <Label className="text-[10px] font-bold text-muted-foreground">Date d'achat</Label>
          <Input
            type="date"
            value={purchaseDate}
            onChange={(e) => setPurchaseDate(e.target.value)}
            className="mt-1 h-8 rounded-lg bg-background text-xs"
            required
          />
        </div>

        <div>
          <Label className="text-[10px] font-bold text-muted-foreground">Nom du Produit</Label>
          <Input
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
            className="mt-1 h-8 rounded-lg bg-background text-xs font-semibold"
            required
          />
        </div>

        <div>
          <Label className="text-[10px] font-bold text-muted-foreground">Quantité Achetée</Label>
          <div className="flex gap-1 mt-1">
            <Input
              type="number"
              step="any"
              min="0.001"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="h-8 rounded-lg bg-background text-xs font-bold text-foreground"
              required
            />
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as "kg" | "litres")}
              className="h-8 rounded-lg border bg-background px-2 text-xs font-semibold"
            >
              <option value="kg">kg</option>
              <option value="litres">L</option>
            </select>
          </div>
        </div>

        <div>
          <Label className="text-[10px] font-bold text-primary flex items-center justify-between">
            <span>Prix Unitaire (DA)</span>
            <span className="text-[9px] font-mono text-muted-foreground">P.U.</span>
          </Label>
          <Input
            type="number"
            step="any"
            min="0"
            value={pricePerUnit}
            onChange={(e) => setPricePerUnit(e.target.value)}
            className="mt-1 h-8 rounded-lg bg-background font-mono font-bold text-primary text-xs"
            required
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs pt-1">
        <div>
          <Label className="text-[10px] font-bold text-amber-700 dark:text-amber-400 flex items-center justify-between">
            <span>Quantité Consommée</span>
            <span className="text-[9px] text-muted-foreground font-mono">Restant : {remainingQty} {unit}</span>
          </Label>
          <Input
            type="number"
            step="any"
            min="0"
            value={consumed}
            onChange={(e) => setConsumed(e.target.value)}
            className="mt-1 h-8 rounded-lg bg-background font-medium text-xs"
          />
        </div>

        <div>
          <Label className="text-[10px] font-bold text-emerald-600 flex items-center justify-between">
            <span>Montant Payé / Avance (DA)</span>
            <button
              type="button"
              onClick={handleSolder}
              className="text-[9px] underline text-emerald-600 hover:text-emerald-700 font-bold"
            >
              Tout solder
            </button>
          </Label>
          <Input
            type="number"
            step="any"
            min="0"
            value={paidAmount}
            onChange={(e) => setPaidAmount(e.target.value)}
            className="mt-1 h-8 rounded-lg bg-background font-mono font-semibold text-xs"
          />
        </div>

        <div className="p-2 rounded-xl bg-background border flex flex-col justify-center text-xs space-y-0.5">
          <div className="flex justify-between items-center text-[11px]">
            <span className="text-muted-foreground font-medium">Total Facturé :</span>
            <span className="font-mono font-black text-foreground">{formatMoney(totalCost)}</span>
          </div>
          <div className="flex justify-between items-center text-[11px]">
            <span className="text-muted-foreground font-medium">Reste à payer :</span>
            <span className={`font-mono font-black ${remainingPay > 0 ? "text-destructive" : "text-emerald-600"}`}>
              {formatMoney(remainingPay)}
            </span>
          </div>
        </div>
      </div>

      <div className="flex justify-end items-center gap-2 pt-2 border-t border-primary/20">
        <Button type="button" variant="outline" size="sm" onClick={onCancel} className="rounded-xl h-8 px-3 text-xs font-medium">
          Annuler
        </Button>
        <Button type="submit" size="sm" className="rounded-xl h-8 px-4 font-bold bg-primary text-primary-foreground hover:bg-primary/90 gap-1.5 text-xs shadow-xs">
          <Check className="h-3.5 w-3.5" />
          Enregistrer les modifications
        </Button>
      </div>
    </form>
  );
}

function formatProductNote(note: string | null | undefined): string | null {
  if (!note) return null;
  const trimmed = note.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed);
      const parts: string[] = [];
      if (parsed.cible && String(parsed.cible).trim()) parts.push(String(parsed.cible).trim());
      if (parsed.dosage && String(parsed.dosage).trim()) parts.push(`Dosage : ${String(parsed.dosage).trim()}`);
      if (parts.length > 0) return parts.join(" · ");
      return null;
    } catch { }
  }
  return trimmed;
}

function ProgrammesPage() {
  const irr = useAllModuleRecords<IrrRec>("irrigation");
  const fert = useAllModuleRecords<FertRec>("fertilisation");
  const pulv = useAllModuleRecords<any>("pulverisation");
  const phyto = useAllModuleRecords<any>("phytosanitaire");
  const recolte = useAllModuleRecords<any>("recolte");
  const parcels = useParcels();
  const navigate = useNavigate();
  const role = useDisplayRole();

  // Recommendations & Actions
  const { data: recos = [] } = useRecommendations();
  const { accept } = useRecommendationActions();
  const { add: addModuleRecord } = useModuleActions();
  const { setStatus } = useParcelActions();
  const { data: profiles = {} } = useProfilesMap();

  // Reactive Stores
  const products = useProducts();
  const { update: updateProduct, add: addProduct } = useProductActions();
  const purchases = useSuppliers();
  const supplierReadNotice=useSupplierReadNotice();
  const suppliers = purchases;
  const { addPurchase, updatePurchase, deletePurchase, deleteAllPurchases, realignPurchases } = useSupplierActions();

  if (role !== "admin") {
    if (role === "ingenieur") {
      return <Navigate to="/recommandations" replace />;
    }
    return <Navigate to="/" replace />;
  }
  const isAdmin = role === "admin";
  const canEdit = isAdmin || role === "ingenieur";

  // Dashboard Tabs
  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const isValidTab = ["planning", "archive", "database", "suppliers", "species", "purchase", "stats"].includes(tabParam || "");
  const initialTab = isValidTab ? (tabParam as "planning" | "archive" | "database" | "suppliers" | "species" | "purchase" | "stats") : "planning";

  const [activeTab, setActiveTab] = useState<"planning" | "archive" | "database" | "suppliers" | "species" | "purchase" | "stats">(initialTab);
  const effectiveTab = activeTab;

  // State for detail dialog & helper actions
  const [selectedReco, setSelectedReco] = useState<Recommendation | null>(null);

  const getTargetParcels = (reco: Recommendation) => {
    const payload = (reco.payload ?? {}) as any;
    const groups = Array.isArray(payload.crop_group)
      ? payload.crop_group
      : payload.crop_group
        ? [payload.crop_group]
        : [];

    if (groups.length === 0) {
      return parcels.filter(p => reco.parcel_ids?.includes(p.id) ?? false);
    }

    const target = parcels.filter((p) => {
      const parcelMatchesCropGroup = (parcelItem: typeof p, group: string) => {
        if (group === "oliviers") return parcelItem.type === "olivier";
        if (group === "pommiers") return parcelItem.type === "pommier";
        if (group === "nectarinier") return parcelItem.type === "nectarine";
        if (group === "redix25") return parcelItem.id === "redix25";
        if (group === "nablara") return parcelItem.id === "nablara";
        if (group === "casuarina") return parcelItem.name.toUpperCase().includes("CASUARINA") || parcelItem.id === "brisevent";
        return false;
      };
      return groups.some((group: string) => parcelMatchesCropGroup(p, group));
    });

    if (target.length === 0) {
      return parcels.filter(p => reco.parcel_ids?.includes(p.id) ?? false);
    }
    return target;
  };

  const handleValidatePurchase = async (reco: Recommendation) => {
    try {
      const res = await validateRecommendationAndPurchases({
        reco,
        parcels,
        suppliers,
        addPurchase,
        acceptReco: async (id) => accept.mutateAsync(id),
        addModuleRecord,
        setParcelStatus: setStatus,
        options: {
          supplierName: "Achat Validé (Historique Ingénieur)",
          markAsExecutedIfPast: false,
        },
      });
      toast.success(`Achat et prescription validés ! (${res.clonedCount} tâches planifiées, ${res.createdPurchasesCount} bons d'achat enregistrés).`);
    } catch (e: any) {
      toast.error(e instanceof Error ? e.message : "Erreur lors de la validation");
    }
  };

  const [selectedPurchaseRecoIds, setSelectedPurchaseRecoIds] = useState<Set<string>>(new Set());
  const [isValidatingPurchaseBatch, setIsValidatingPurchaseBatch] = useState(false);

  const toggleSelectPurchaseReco = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedPurchaseRecoIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchValidatePurchases = async () => {
    const toValidate = purchaseRecos.filter((r) => selectedPurchaseRecoIds.has(r.id));
    if (toValidate.length === 0) return toast.info("Aucun achat sélectionné.");

    const count = toValidate.length;
    if (
      !window.confirm(
        `Voulez-vous vraiment valider simultanément les ${count} achats et prescriptions sélectionnés ?\n\nDes Bons d'Achat individuels seront générés pour chaque intervention et les programmes correspondants seront créés pour chaque parcelle.`
      )
    ) {
      return;
    }

    setIsValidatingPurchaseBatch(true);
    let successCount = 0;
    let totalTasks = 0;
    let totalPurchases = 0;
    const errors: string[] = [];

    try {
      toast.info(`Validation groupée en cours (0/${count})...`);
      for (let i = 0; i < toValidate.length; i++) {
        const r = toValidate[i];
        try {
          const res = await validateRecommendationAndPurchases({
            reco: r,
            parcels,
            suppliers,
            addPurchase,
            acceptReco: async (id) => accept.mutateAsync(id),
            addModuleRecord,
            setParcelStatus: setStatus,
            options: {
              supplierName: "Achat Validé (Historique Ingénieur)",
              markAsExecutedIfPast: false,
            },
          });
          successCount++;
          totalTasks += res.clonedCount;
          totalPurchases += res.createdPurchasesCount;
        } catch (err: any) {
          errors.push(`${r.title}: ${err?.message || "Erreur"}`);
        }
      }

      if (successCount > 0) {
        toast.success(
          `${successCount} achat(s) et prescription(s) validé(s) avec succès ! (${totalTasks} tâches créées, ${totalPurchases} bons d'achat enregistrés).`
        );
        setSelectedPurchaseRecoIds(new Set());
      }

      if (errors.length > 0) {
        toast.error(`${errors.length} erreur(s) :\n${errors.join("\n")}`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de la validation groupée");
    } finally {
      setIsValidatingPurchaseBatch(false);
    }
  };

  const purchaseRecos = useMemo(() => {
    return recos
      .filter((r) => {
        if (!r) return false;
        // N'afficher dans l'onglet Achats que les recommandations explicitement mises en Approvisionnement
        // (ne plus générer automatiquement de faux bons d'achat temporaires pour les recommandations non validées).
        return r.status === "rejetee";
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [recos]);

  // Tab 1: Archive Filtering
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [filters, setFilters] = useFilters();

  // Tab 2: Database Search & Filtering
  const [dbSearch, setDbSearch] = useState("");
  const [dbType, setDbType] = useState<string>("all");
  const [dbFamily, setDbFamily] = useState<"all" | "fertigation" | "phyto">("all");
  const [editingProduct, setEditingProduct] = useState<FertilizerProduct | null>(null);
  const [editProductOpen, setEditProductOpen] = useState(false);
  const [newProductOpen, setNewProductOpen] = useState(false);

  // Tab 3: Suppliers States & Dialogs
  const [selectedSupplier, setSelectedSupplier] = useState<string | null>(null);
  const [addPurchaseOpen, setAddPurchaseOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<SupplierPurchase | null>(null);
  const [supplierViewMode, setSupplierViewMode] = useState<"cumul" | "bons">("cumul");
  const [selectedBonFilter, setSelectedBonFilter] = useState<string>("all");

  // Purchase Form Input States
  const [pSupplierName, setPSupplierName] = useState("");
  const [pProductName, setPProductName] = useState("");
  const [pPurchaseDate, setPPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [pQuantity, setPQuantity] = useState("");
  const [pUnit, setPUnit] = useState<"kg" | "litres">("kg");
  const [pPricePerUnit, setPPricePerUnit] = useState("");
  const [pPaidAmount, setPPaidAmount] = useState("");

  const handleProductSelect = (name: string) => {
    setPProductName(name);
    const prod = products.find(p => p.name === name);
    if (prod) {
      setPUnit(prod.unit);
      setPPricePerUnit(prod.price.toString());
    }
  };

  const years = useYearsFromDates([
    ...irr.map(irrDate),
    ...fert.map((r) => r.date),
    ...pulv.map((r) => r.date),
    ...phyto.map((r) => r.date),
  ]);

  type Unified = {
    id: string;
    kind: "irrigation" | "fertilisation" | "pulverisation" | "phytosanitaire";
    parcelId: string;
    createdAt: number;
    date?: string;
    label: string;
    total?: number;
  };

  const archiveItems: Unified[] = useMemo(() => {
    const list: Unified[] = [];
    if (typeFilter === "all" || typeFilter === "irrigation") {
      for (const r of irr) {
        list.push({
          id: r.id,
          kind: "irrigation",
          parcelId: r.parcelId,
          createdAt: r.createdAt,
          date: irrDate(r),
          label:
            r.mode === "date"
              ? `Durée: ${r.duration || "—"}`
              : `Jours: ${(r.days ?? []).join(", ") || "—"}${r.startHour ? ` • ${r.startHour}` : ""}`,
        });
      }
    }
    if (typeFilter === "all" || typeFilter === "fertilisation") {
      for (const r of fert) {
        list.push({
          id: r.id,
          kind: "fertilisation",
          parcelId: r.parcelId,
          createdAt: r.createdAt,
          date: r.date,
          label: `Total: ${formatMoney(r.total ?? 0)}`,
          total: r.total,
        });
      }
    }
    if (typeFilter === "all" || typeFilter === "pulverisation") {
      for (const r of pulv) {
        list.push({
          id: r.id,
          kind: "pulverisation",
          parcelId: r.parcelId,
          createdAt: r.createdAt,
          date: r.date,
          label: `Pulvérisation — ${(r.items ?? []).length} éléments`,
          total: r.total,
        });
      }
    }
    if (typeFilter === "all" || typeFilter === "phytosanitaire") {
      for (const r of phyto) {
        list.push({
          id: r.id,
          kind: "phytosanitaire",
          parcelId: r.parcelId,
          createdAt: r.createdAt,
          date: r.date,
          label: `Phytosanitaire — ${(r.products ?? []).length} produits`,
          total: r.total,
        });
      }
    }
    return list
      .filter((it) => matchesFilters(it.date, it.parcelId, filters))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [irr, fert, pulv, phyto, typeFilter, filters]);

  // Close supplier portal modal on Escape
  useEffect(() => {
    if (!selectedSupplier) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedSupplier(null);
        setEditingPurchase(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedSupplier]);

  // Tab 2: Merge products-store with PHYTO_DATABASE (INPV) so all 165 specialties are browsable & price-editable
  const mergedProducts = useMemo<FertilizerProduct[]>(() => {
    const map = new Map<string, FertilizerProduct>();
    for (const p of products) {
      if (!p?.name) continue;
      map.set(p.name.trim().toLowerCase(), p);
    }
    for (const phytoItem of PHYTO_DATABASE) {
      if (!phytoItem?.name) continue;
      const key = phytoItem.name.trim().toLowerCase();
      if (map.has(key)) continue;
      const parsedPrice = parseFloat(String(phytoItem.price || "0").replace(/[^\d.,]/g, "").replace(",", ".")) || 0;
      const parsedDar = parseInt(String(phytoItem.dar || "0").replace(/[^\d]/g, ""), 10) || 0;
      const isPowder = /wg|wp|sp|sg|df/i.test(phytoItem.formulation || phytoItem.name);
      const badge = phytoItem.validationStatus === "validated" ? "Validé FITO" : "Indicatif";
      const noteParts = [
        phytoItem.codeGroup ? `[${phytoItem.codeGroup}]` : "",
        phytoItem.cible ? `Cible : ${phytoItem.cible}` : "",
        phytoItem.dosage ? `Dose : ${phytoItem.dosage}` : "",
        `(${badge})`,
      ].filter(Boolean);
      map.set(key, {
        name: phytoItem.name,
        type: "Phytosanitaire (INPV)",
        unit: isPowder ? "kg" : "litres",
        price: parsedPrice,
        solubility: parsedDar,
        time: 0,
        note: noteParts.join(" · "),
        matiereActive: phytoItem.matiereActive || getMatiereActive(phytoItem.name) || "",
      });
    }
    return Array.from(map.values());
  }, [products]);

  // Tab 2: Database computed items
  const filteredProducts = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    return mergedProducts.filter((prod) => {
      const isPhyto =
        prod.type.toLowerCase().includes("phyto") ||
        prod.type.toLowerCase().includes("inpv");

      if (dbFamily === "fertigation" && isPhyto) return false;
      if (dbFamily === "phyto" && !isPhyto) return false;

      const matchesSearch =
        !q ||
        prod.name.toLowerCase().includes(q) ||
        prod.type.toLowerCase().includes(q) ||
        (prod.matiereActive || "").toLowerCase().includes(q) ||
        (prod.note || "").toLowerCase().includes(q);

      const matchesType =
        dbType === "all"
          ? true
          : prod.type.toLowerCase().includes(dbType.toLowerCase());

      return matchesSearch && matchesType;
    });
  }, [mergedProducts, dbSearch, dbType, dbFamily]);

  const dbTypesList = useMemo(() => {
    const types = new Set<string>();
    mergedProducts.forEach((p) => {
      if (p.type.includes("Bac A")) types.add("Bac A");
      else if (p.type.includes("Bac B")) types.add("Bac B");
      else if (p.type.includes("Bac C")) types.add("Bac C");
      else if (p.type.includes("Bac D")) types.add("Bac D");
      else types.add(p.type);
    });
    return Array.from(types);
  }, [mergedProducts]);

  // Tab 4: Dynamic Species Costs (safe against empty data, offline, division by zero, excludes P9-P12 non-planted)
  const dynamicSpeciesCosts = useMemo(() => {
    const NON_PLANTED_IDS = new Set(["p9", "p10", "p11", "p12"]);
    const parseSurfaceHa = (raw?: string | number): number => {
      const n = parseFloat(String(raw ?? "0").trim().replace(",", "."));
      return Number.isFinite(n) && n > 0 ? n : 0;
    };

    const plantedParcels = (parcels ?? []).filter((p) => {
      if (!p?.id) return false;
      if (NON_PLANTED_IDS.has(p.id.toLowerCase())) return false;
      if (p.type === "vide") return false;
      return true;
    });

    const speciesBuckets = [
      {
        key: "oliviers",
        label: "Oliviers",
        icon: "🫒",
        match: (p: (typeof plantedParcels)[number]) => p.type === "olivier",
      },
      {
        key: "pommiers",
        label: "Pommiers Gala One",
        icon: "🍏",
        match: (p: (typeof plantedParcels)[number]) => p.type === "pommier",
      },
      {
        key: "nablara",
        label: "Nectarine Nablara",
        icon: "🍑",
        match: (p: (typeof plantedParcels)[number]) =>
          p.id === "nablara" ||
          ((p.type === "nectarine" || (p.type as string) === "nectarinier") &&
            p.name.toLowerCase().includes("nablara")),
      },
      {
        key: "redix25",
        label: "Nectarine Redix 25",
        icon: "🍑",
        match: (p: (typeof plantedParcels)[number]) =>
          p.id === "redix25" ||
          ((p.type === "nectarine" || (p.type as string) === "nectarinier") &&
            p.name.toLowerCase().includes("redix")),
      },
    ];

    const recordCost = (r: any): number => {
      const t = Number(r?.total ?? 0);
      if (Number.isFinite(t) && t > 0) return t;
      const items = Array.isArray(r?.items) ? r.items : Array.isArray(r?.products) ? r.products : [];
      return items.reduce((acc: number, it: any) => {
        const sub = Number(it?.cost ?? it?.total ?? 0);
        if (Number.isFinite(sub) && sub > 0) return acc + sub;
        const q = parseFloat(String(it?.qty ?? it?.quantity ?? it?.volume ?? "0").replace(",", ".")) || 0;
        const pr = parseFloat(String(it?.price ?? "0").replace(",", ".")) || 0;
        return acc + (Number.isFinite(q * pr) ? q * pr : 0);
      }, 0);
    };

    return speciesBuckets.map((bucket) => {
      const matched = plantedParcels.filter(bucket.match);
      const parcelIds = new Set(matched.map((p) => p.id));
      const surfaceHa = matched.reduce((sum, p) => sum + parseSurfaceHa(p.info?.surface), 0);

      const fertCost = (fert ?? [])
        .filter((r) => r?.parcelId && parcelIds.has(r.parcelId))
        .reduce((sum, r) => sum + recordCost(r), 0);
      const pulvCost = (pulv ?? [])
        .filter((r) => r?.parcelId && parcelIds.has(r.parcelId))
        .reduce((sum, r) => sum + recordCost(r), 0);
      const phytoCost = (phyto ?? [])
        .filter((r) => r?.parcelId && parcelIds.has(r.parcelId))
        .reduce((sum, r) => sum + recordCost(r), 0);

      const speciesRecolte = (recolte ?? []).filter((r) => r?.parcelId && parcelIds.has(r.parcelId));
      const recolteCharges = speciesRecolte.reduce((sum, r) => {
        const baseCh =
          typeof r.totalCharges === "number"
            ? r.totalCharges
            : (parseFloat(r.mainOeuvre || "0") || 0) +
              (parseFloat(r.emballages || "0") || 0) +
              (parseFloat(r.transport || "0") || 0) +
              (parseFloat(r.autres || "0") || 0) +
              (Number(r.frigoCost) || 0) +
              (Number(r.commissionAmount) || 0);
        const exitsComm = Array.isArray(r.frigoExits)
          ? r.frigoExits.reduce((s: number, e: any) => s + (Number(e.commissionAmount) || 0), 0)
          : 0;
        return sum + baseCh + exitsComm;
      }, 0);
      const recolteRecettes = speciesRecolte.reduce((sum, r) => {
        const baseV =
          typeof r.totalVente === "number"
            ? r.totalVente
            : (parseFloat(r.qty || "0") || 0) * (parseFloat(r.price || "0") || 0);
        const exitsV = Array.isArray(r.frigoExits)
          ? r.frigoExits.reduce((s: number, e: any) => s + (Number(e.grossAmount) || 0), 0)
          : 0;
        return sum + baseV + exitsV;
      }, 0);

      const total = Math.round(fertCost + pulvCost + phytoCost + recolteCharges);
      const costPerHa = surfaceHa > 0 ? Math.round(total / surfaceHa) : 0;

      return {
        key: bucket.key,
        label: bucket.label,
        icon: bucket.icon,
        parcelNames: matched.map((p) => p.name),
        surfaceHa: Number(surfaceHa.toFixed(2)),
        fertigation: Math.round(fertCost),
        foliar: Math.round(pulvCost),
        phyto: Math.round(phytoCost),
        recolteCharges: Math.round(recolteCharges),
        recolteRecettes: Math.round(recolteRecettes),
        total,
        costPerHa,
      };
    });
  }, [parcels, fert, pulv, phyto, recolte]);

  // Tab 3: Suppliers dynamic calculations
  const supplierSummaries = useMemo(() => {
    const map = new Map<string, { name: string; totalCost: number; paidAmount: number; debt: number; baNumbers: Set<string> }>();
    let grandTotal = 0;

    for (const p of purchases) {
      if (
        !p.supplierName ||
        p.supplierName.startsWith("__SYSTEM_") ||
        p.supplierName.startsWith("sys-") ||
        p.id.startsWith("del_reco_") ||
        (p.quantity <= 0 && p.totalCost <= 0)
      ) {
        continue;
      }
      const normName = p.supplierName.trim().toLowerCase();
      const current = map.get(normName) || { name: p.supplierName.trim(), totalCost: 0, paidAmount: 0, debt: 0, baNumbers: new Set<string>() };
      current.totalCost += p.totalCost;
      current.paidAmount += p.paidAmount;
      current.debt = current.totalCost - current.paidAmount;
      if (p.orderNumber) {
        current.baNumbers.add(p.orderNumber);
      } else if (p.id.startsWith("p-ba-")) {
        const parts = p.id.split("-");
        const datePart = parts.find((pt) => /^\d{4}-\d{2}-\d{2}$/.test(pt));
        if (datePart) current.baNumbers.add("BA-" + datePart);
      }
      map.set(normName, current);
      grandTotal += p.totalCost;
    }

    return Array.from(map.values()).map(s => ({
      ...s,
      percentage: grandTotal > 0 ? s.totalCost / grandTotal : 0
    })).sort((a, b) => b.totalCost - a.totalCost);
  }, [purchases]);

  const [addOpen, setAddOpen] = useState(false);
  const [addKind, setAddKind] = useState<"irrigation" | "fertilisation">("irrigation");
  const [addParcel, setAddParcel] = useState<string>("");

  function openAdd() {
    setAddKind("irrigation");
    setAddParcel(parcels[0]?.id ?? "");
    setAddOpen(true);
  }

  function confirmAdd() {
    if (!addParcel) return;
    setAddOpen(false);
    navigate(`/parcelle/${addParcel}?tab=${addKind}`);
  }

  return (
    <ListPageShell title="Programmation & Agronomie">

      {/* Premium Segmented Controls Top Tabs */}
      <div className="mb-4 grid grid-cols-2 min-[400px]:grid-cols-3 gap-1 rounded-2xl bg-muted p-1 sm:flex sm:grid-cols-none">
        <button
          onClick={() => setActiveTab("planning")}
          className={`flex-1 sm:flex-initial px-3.5 py-2 text-center text-xs font-black rounded-xl transition-all flex items-center justify-center gap-1.5 ${effectiveTab === "planning"
            ? "bg-emerald-600 text-white shadow-xs"
            : "text-muted-foreground hover:text-foreground"
            }`}
        >
          <Calendar className="h-4 w-4" />
          <span>Planning</span>
        </button>
        <button
          onClick={() => setActiveTab("archive")}
          className={`flex-1 sm:flex-initial px-3 py-2 text-center text-xs font-bold rounded-xl transition-all ${effectiveTab === "archive"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
            }`}
        >
          Programmes Archivés
        </button>
        <button
          onClick={() => setActiveTab("database")}
          className={`flex-1 sm:flex-initial px-3 py-2 text-center text-xs font-bold rounded-xl transition-all ${effectiveTab === "database"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
            }`}
        >
          Base Produits
        </button>
        {isAdmin && (
          <>
            <button
              onClick={() => setActiveTab("suppliers")}
              className={`flex-1 sm:flex-initial px-3 py-2 text-center text-xs font-bold rounded-xl transition-all ${effectiveTab === "suppliers"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
                }`}
            >
              Dépenses Fournisseurs
            </button>
            <button
              onClick={() => setActiveTab("species")}
              className={`flex-1 sm:flex-initial px-3 py-2 text-center text-xs font-bold rounded-xl transition-all ${effectiveTab === "species"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
                }`}
            >
              Coûts par Espèce
            </button>
            <button
              onClick={() => setActiveTab("purchase")}
              className={`flex-1 sm:flex-initial px-3 py-2 text-center text-xs font-bold rounded-xl transition-all ${effectiveTab === "purchase"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
                }`}
            >
              Achats
            </button>
            <button
              onClick={() => setActiveTab("stats")}
              className={`flex-1 sm:flex-initial px-3 py-2 text-center text-xs font-bold rounded-xl transition-all ${effectiveTab === "stats"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
                }`}
            >
              Statistiques & Graphes
            </button>
          </>
        )}
      </div>

      {/* TAB 0: PLANNING AGRONOMIQUE */}
      <p role="status" className="rounded-lg border border-amber-500 p-2 text-xs">{supplierReadNotice==="declared"?"Montants et quantités déclarés : aucune correction automatique ; stock et paiements non certifiés.":"Cache historique ou lecture incomplète : achats et stock non qualifiés. Les données anciennes restent conservées."}</p>
      {effectiveTab === "planning" && (
        <AgronomicPlanningCalendar
          recos={recos}
          parcels={parcels}
          onSelectReco={(r) => setSelectedReco(r)}
        />
      )}

      {/* TAB 1: ARCHIVE */}
      {effectiveTab === "archive" && (
        <div className="space-y-3">
          <Card className="p-3 flex items-center gap-2">
            <div className="flex-1">
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Filtrer par Type</Label>
              <select
                className="mt-1 w-full rounded-xl border bg-background px-2.5 py-1.5 text-sm outline-none focus:ring-1 focus:ring-primary"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
              >
                <option value="all">Tous les programmes</option>
                <option value="irrigation">Irrigation</option>
                <option value="fertilisation">Fertilisation au sol</option>
                <option value="pulverisation">Pulvérisation foliaire</option>
                <option value="phytosanitaire">Phytosanitaire</option>
              </select>
            </div>
            {canEdit && (
              <Button onClick={openAdd} className="mt-5 shrink-0 rounded-xl font-bold">
                <Plus className="h-4 w-4 mr-1" /> Nouveau
              </Button>
            )}
          </Card>

          <ProgramFiltersBar value={filters} onChange={setFilters} years={years} />

          {archiveItems.length === 0 ? (
            <Card className="p-6 text-center text-sm text-muted-foreground">
              Aucun programme archivé correspondant.
            </Card>
          ) : (
            <ul className="space-y-2">
              {archiveItems.map((it) => {
                const parcel = parcels.find((p) => p.id === it.parcelId);
                const Icon =
                  it.kind === "irrigation"
                    ? Droplets
                    : it.kind === "fertilisation"
                      ? Sprout
                      : it.kind === "pulverisation"
                        ? SprayCan
                        : Bug;

                const kindLabel =
                  it.kind === "irrigation"
                    ? "Irrigation"
                    : it.kind === "fertilisation"
                      ? "Fertilisation"
                      : it.kind === "pulverisation"
                        ? "Pulvérisation"
                        : "Phytosanitaire";

                return (
                  <li key={`${it.kind}-${it.id}`}>
                    <Link
                      to={`/parcelle/${it.parcelId}?tab=${it.kind}`}
                      className="block"
                    >
                      <Card className="p-3 flex items-center gap-3 hover:shadow-md transition-shadow">
                        <div className="rounded-xl bg-primary/10 p-2">
                          <Icon className="h-4 w-4 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-sm truncate">
                              {parcel?.name ?? it.parcelId}
                            </span>
                            <span className="text-xs text-muted-foreground shrink-0">
                              {it.date ?? "—"}
                            </span>
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-0.5 truncate">
                            <span className="font-semibold text-primary/80">{kindLabel}</span> • {it.label}
                          </div>
                        </div>
                        <ArrowRight className="h-4 w-4 text-muted-foreground" />
                      </Card>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* TAB 2: DATABASE */}
      {effectiveTab === "database" && (
        <div className="space-y-3">
          {/* Filtre Famille : Tous / Fertigation / Phytosanitaire (INPV) */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "Tous", count: mergedProducts.length },
                {
                  id: "fertigation",
                  label: "Fertigation & Foliaire",
                  count: mergedProducts.filter(
                    (p) => !p.type.toLowerCase().includes("phyto") && !p.type.toLowerCase().includes("inpv")
                  ).length,
                },
                {
                  id: "phyto",
                  label: "Phytosanitaire (INPV)",
                  count: mergedProducts.filter(
                    (p) => p.type.toLowerCase().includes("phyto") || p.type.toLowerCase().includes("inpv")
                  ).length,
                },
              ] as const
            ).map((fam) => (
              <button
                key={fam.id}
                type="button"
                onClick={() => {
                  setDbFamily(fam.id);
                  setDbType("all");
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  dbFamily === fam.id
                    ? "bg-primary text-primary-foreground border-primary shadow-xs"
                    : "bg-card text-muted-foreground border-border hover:bg-muted"
                }`}
              >
                {fam.label} <span className="opacity-75">({fam.count})</span>
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Rechercher un produit ou matière active..."
                value={dbSearch}
                onChange={(e) => setDbSearch(e.target.value)}
                className="pl-9 rounded-xl"
              />
            </div>
            <select
              value={dbType}
              onChange={(e) => setDbType(e.target.value)}
              className="rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none shrink-0"
            >
              <option value="all">Toutes catégories</option>
              {dbTypesList.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <Button
              onClick={() => {
                setNewProductOpen(true);
              }}
              className="rounded-xl font-bold gap-1 shrink-0 bg-primary hover:opacity-90"
            >
              <Plus className="h-4 w-4" /> Nouveau Produit
            </Button>
          </div>

          <div className="text-xs text-muted-foreground font-semibold px-1">
            {filteredProducts.length} produit{filteredProducts.length > 1 ? "s" : ""} trouvé{filteredProducts.length > 1 ? "s" : ""}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {filteredProducts.map((prod, idx) => {
              const isBac = prod.type.includes("Bac");
              const isPhyto = prod.type.toLowerCase().includes("phyto");
              const isFoliar = prod.type.toLowerCase().includes("foliar") || prod.type.toLowerCase().includes("pulv");

              const badgeColor = isBac
                ? "bg-sky-500/10 text-sky-600 dark:text-sky-400"
                : isPhyto
                  ? "bg-red-500/10 text-red-600 dark:text-red-400"
                  : isFoliar
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "bg-purple-500/10 text-purple-600 dark:text-purple-400";

              return (
                <Card key={idx} className="p-3.5 flex flex-col justify-between hover:shadow-md transition-shadow">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-sm leading-snug">{prod.name}</span>
                      <button
                        onClick={() => {
                          setEditingProduct(prod);
                          setEditProductOpen(true);
                        }}
                        className="rounded-lg p-1.5 text-muted-foreground hover:bg-primary/10 hover:text-primary transition-all shrink-0"
                        title="Modifier le produit"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Matière active (Substance active) */}
                    {(prod.matiereActive || getMatiereActive(prod.name)) && (
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-primary bg-primary/10 px-2.5 py-1 rounded-lg">
                        <span>🧪</span>
                        <span className="truncate">
                          Matière active : {prod.matiereActive || getMatiereActive(prod.name)}
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${badgeColor}`}>
                        {prod.type}
                      </span>
                      {isPhyto ? (
                        <span className="rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                          DAR: {prod.solubility} Jours
                        </span>
                      ) : (
                        <>
                          {prod.solubility > 0 && prod.solubility < 5000 && (
                            <span className="rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                              Solubilité: {prod.solubility} g/L
                            </span>
                          )}
                          {prod.solubility >= 5000 && (
                            <span className="rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                              Liquide / Acide
                            </span>
                          )}
                        </>
                      )}
                      {prod.time > 0 && (
                        <span className="rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground flex items-center gap-0.5">
                          <Clock className="h-3 w-3" /> Agitation: {prod.time}m
                        </span>
                      )}
                    </div>

                    {formatProductNote(prod.note) && (
                      <div className="rounded-lg bg-yellow-500/10 p-2 flex items-start gap-1.5 text-[10px] text-amber-800 dark:text-amber-300">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{formatProductNote(prod.note)}</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 border-t pt-2 flex items-center justify-between">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Prix indicatif</span>
                    <span className="font-mono font-bold text-sm text-foreground">
                      {formatMoney(prod.price)} <span className="text-xs text-muted-foreground font-normal">/ {prod.unit}</span>
                    </span>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: SUPPLIERS */}
      {effectiveTab === "suppliers" && (
        <div className="space-y-3">
          {/* Header Summary Dashboard */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border bg-card p-3 shadow-xs">
              <span className="text-[10px] font-bold text-muted-foreground uppercase">Dépenses déclarées</span>
              <p className="font-mono font-black text-sm text-foreground mt-0.5">
                {formatMoney(supplierSummaries.reduce((sum, s) => sum + s.totalCost, 0))}
              </p>
            </div>
            <div className="rounded-2xl border bg-card p-3 shadow-xs">
              <span className="text-[10px] font-bold text-muted-foreground uppercase">Montants versés déclarés</span>
              <p className="font-mono font-black text-sm text-emerald-600 dark:text-emerald-400 mt-0.5">
                {formatMoney(supplierSummaries.reduce((sum, s) => sum + s.paidAmount, 0))}
              </p>
            </div>
            <div className="rounded-2xl border bg-card p-3 shadow-xs relative">
              <span className="text-[10px] font-bold text-muted-foreground uppercase">Dette calculée sur fiches visibles</span>
              <p className="font-mono font-black text-sm text-destructive mt-0.5">
                {formatMoney(supplierSummaries.reduce((sum, s) => sum + s.debt, 0))}
              </p>
            </div>
          </div>

          <div className="flex justify-between items-center px-1">
            <h3 className="text-xs font-black uppercase tracking-wider text-muted-foreground">
              Liste des Fournisseurs ({supplierSummaries.length})
            </h3>
            <div className="flex gap-2">
              {supplierSummaries.length > 0 && (
                <Button
                  variant="destructive"
                  onClick={() => {
                    if (window.confirm("Voulez-vous vraiment supprimer TOUS les achats de fournisseurs ? Cette action est irréversible et effacera tous les enregistrements de cette catégorie.")) {
                      try {
                        deleteAllPurchases();
                        toast.success("Tous les achats ont été supprimés avec succès.");
                      } catch (err: any) {
                        toast.error("Erreur lors de la suppression : " + err.message);
                      }
                    }
                  }}
                  className="rounded-xl font-bold text-xs h-8 gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Tout Effacer
                </Button>
              )}
              <Button
                onClick={() => {
                  setPSupplierName("");
                  setAddPurchaseOpen(true);
                }}
                className="rounded-xl font-bold text-xs h-8 gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Enregistrer un Achat
              </Button>
            </div>
          </div>

          {supplierSummaries.length === 0 ? (
            <Card className="p-6 text-center text-sm text-muted-foreground">
              Aucun achat enregistré pour le moment.
            </Card>
          ) : (
            <div className="space-y-2.5">
              {supplierSummaries.map((supp, idx) => {
                const percentage = supp.percentage * 100;
                const paidPercent = supp.totalCost > 0 ? (supp.paidAmount / supp.totalCost) * 100 : 0;
                const hue = (idx * 45) % 360;
                const colorStyle = {
                  backgroundColor: `hsla(${hue}, 70%, 50%, 0.1)`,
                  color: `hsl(${hue}, 70%, 40%)`
                };
                const barColor = `hsl(${hue}, 75%, 45%)`;

                return (
                  <Card
                    key={supp.name}
                    onClick={() => setSelectedSupplier(supp.name)}
                    className="p-4 space-y-3 cursor-pointer hover:border-primary/50 hover:shadow-md transition-all active:scale-[0.99]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          style={colorStyle}
                          className="rounded-lg px-2.5 py-1 text-xs font-black uppercase"
                        >
                          {supp.name}
                        </span>
                        {supp.baNumbers && supp.baNumbers.size > 0 && (
                          <span className="rounded-full bg-primary/10 text-primary border border-primary/20 px-2 py-0.5 text-[10px] font-bold">
                            {supp.baNumbers.size} Bon{supp.baNumbers.size > 1 ? "s" : ""} d'Achat
                          </span>
                        )}
                      </div>
                      <div className="text-right">
                        <span className="font-mono font-black text-sm text-foreground">
                          {formatMoney(supp.totalCost)}
                        </span>
                        {supp.debt > 0 && (
                          <div className="text-[10px] text-destructive font-semibold">
                            Dette : {formatMoney(supp.debt)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] text-muted-foreground font-bold">
                        <span>Paiement : {paidPercent.toFixed(0)}% effectué</span>
                        <span>{percentage.toFixed(1)}% des dépenses</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          style={{ width: `${paidPercent}%`, backgroundColor: barColor }}
                          className="h-full rounded-full transition-all"
                        />
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SPECIES */}
      {effectiveTab === "species" && (
        <ErrorBoundary fallbackTitle="Coûts par Espèce — Erreur de calcul">
          <div className="space-y-5">
            {/* Coûts réels enregistrés par espèce (parcelles plantées P1–P8 uniquement, P9–P12 exclues) */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <h3 className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                  Coûts réels par Espèce — Parcelles plantées (P1–P8)
                </h3>
                <span className="text-[11px] text-muted-foreground">
                  Parcelles non plantées (P9–P12) exclues des calculs / ha
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {dynamicSpeciesCosts.map((sp) => (
                  <Card key={sp.key} className="p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{sp.icon}</span>
                        <div>
                          <div className="font-bold text-sm text-foreground">{sp.label}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {sp.surfaceHa > 0 ? `${sp.surfaceHa} ha` : "Surface non renseignée"}
                            {sp.parcelNames.length > 0 ? ` · ${sp.parcelNames.join(", ")}` : ""}
                          </div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono font-black text-sm text-primary">
                          {formatMoney(sp.total ?? 0)}
                        </div>
                        <div className="text-[10px] font-mono text-muted-foreground">
                          {formatMoney(sp.costPerHa ?? 0)} / ha
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 border-t pt-2 text-[10px]">
                      <div className="rounded-lg bg-muted/40 px-2 py-1">
                        <span className="text-muted-foreground block">Fertigation</span>
                        <span className="font-mono font-bold text-foreground">{formatMoney(sp.fertigation ?? 0)}</span>
                      </div>
                      <div className="rounded-lg bg-muted/40 px-2 py-1">
                        <span className="text-muted-foreground block">Foliaire</span>
                        <span className="font-mono font-bold text-foreground">{formatMoney(sp.foliar ?? 0)}</span>
                      </div>
                      <div className="rounded-lg bg-muted/40 px-2 py-1">
                        <span className="text-muted-foreground block">Phyto</span>
                        <span className="font-mono font-bold text-foreground">{formatMoney(sp.phyto ?? 0)}</span>
                      </div>
                    </div>
                    {((sp.recolteRecettes ?? 0) > 0 || (sp.recolteCharges ?? 0) > 0) && (
                      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-2 py-1">
                          <span className="text-emerald-700 dark:text-emerald-300 block font-bold">Recettes Récolte</span>
                          <span className="font-mono font-black text-emerald-700 dark:text-emerald-300">+{formatMoney(sp.recolteRecettes ?? 0)}</span>
                        </div>
                        <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 px-2 py-1">
                          <span className="text-amber-800 dark:text-amber-300 block font-bold">Charges Récolte</span>
                          <span className="font-mono font-black text-amber-800 dark:text-amber-300">−{formatMoney(sp.recolteCharges ?? 0)}</span>
                        </div>
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            </div>

            {/* Budgets estimatifs annuels de référence */}
            {(SPECIES_SUMMARIES ?? []).map((spec) => {
              const subtotal = spec?.subtotal ?? { fertigation: 0, foliar: 0, phyto: 0, total: 0 };
              const entries = Array.isArray(spec?.entries) ? spec.entries : [];
              const specIcon = spec?.species === "NECTARINE" ? "🍑" : spec?.species === "POMMIER" ? "🍏" : "🫒";
              return (
                <div key={spec?.species ?? "unknown"} className="space-y-2">
                  {/* Header Species */}
                  <div className="flex items-center gap-2 pl-1 mt-2">
                    <span className="text-xl">{specIcon}</span>
                    <h3 className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                      {spec?.species ?? "Espèce"} — Budget estimatif
                    </h3>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-2xl border bg-card p-3 shadow-sm">
                      <span className="text-[10px] font-bold text-muted-foreground uppercase">Fertigation Sol</span>
                      <p className="font-mono font-bold text-xs text-foreground mt-0.5">
                        {formatMoney(subtotal.fertigation ?? 0)}
                      </p>
                    </div>
                    <div className="rounded-2xl border bg-card p-3 shadow-sm">
                      <span className="text-[10px] font-bold text-muted-foreground uppercase">Foliaires / Pulv</span>
                      <p className="font-mono font-bold text-xs text-foreground mt-0.5">
                        {formatMoney(subtotal.foliar ?? 0)}
                      </p>
                    </div>
                    <div className="rounded-2xl border bg-card p-3 shadow-sm">
                      <span className="text-[10px] font-bold text-muted-foreground uppercase">Traitement Phyto</span>
                      <p className="font-mono font-bold text-xs text-foreground mt-0.5">
                        {formatMoney(subtotal.phyto ?? 0)}
                      </p>
                    </div>
                    <div className="rounded-2xl border bg-primary/10 border-primary/20 p-3 shadow-sm">
                      <span className="text-[10px] font-extrabold text-primary uppercase flex items-center gap-1">
                        <Sparkles className="h-3 w-3" /> Total Espèce
                      </span>
                      <p className="font-mono font-extrabold text-sm text-primary mt-0.5">
                        {formatMoney(subtotal.total ?? 0)}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {entries.map((entry, eIdx) => {
                      const entryTotal = entry?.total ?? 0;
                      const hasCosts = entryTotal > 0;
                      return (
                        <Card key={eIdx} className={`p-3 ${!hasCosts ? "opacity-60 bg-muted/20" : ""}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs text-foreground">{entry?.program ?? "Programme"}</span>
                            <span className="font-mono font-bold text-xs text-foreground bg-muted/60 px-2 py-0.5 rounded-lg">
                              {formatMoney(entryTotal)}
                            </span>
                          </div>
                          {hasCosts && (
                            <div className="mt-2 grid grid-cols-3 text-[9px] text-muted-foreground border-t border-dashed pt-1.5">
                              <div>
                                <span className="font-medium">Fertigation:</span> {formatMoney(entry?.fertigation ?? 0)}
                              </div>
                              <div className="text-center">
                                <span className="font-medium">Foliaires:</span> {formatMoney(entry?.foliar ?? 0)}
                              </div>
                              <div className="text-right">
                                <span className="font-medium">Phyto:</span> {formatMoney(entry?.phyto ?? 0)}
                              </div>
                            </div>
                          )}
                        </Card>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </ErrorBoundary>
      )}

      {/* TAB 5: PURCHASE */}
      {effectiveTab === "purchase" && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2 px-1">
            <h3 className="text-xs font-black uppercase tracking-wider text-muted-foreground">
              Achats en attente d'approvisionnement ({purchaseRecos.length})
            </h3>

            {purchaseRecos.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedPurchaseRecoIds.size === purchaseRecos.length) {
                      setSelectedPurchaseRecoIds(new Set());
                    } else {
                      setSelectedPurchaseRecoIds(new Set(purchaseRecos.map((r) => r.id)));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-xl border bg-muted/60 hover:bg-muted text-foreground transition active:scale-95 cursor-pointer"
                >
                  <CheckSquare className="h-3.5 w-3.5 text-primary" />
                  <span>
                    {selectedPurchaseRecoIds.size === purchaseRecos.length
                      ? "Tout désélectionner"
                      : `Tout cocher (${purchaseRecos.length})`}
                  </span>
                </button>

                {selectedPurchaseRecoIds.size > 0 && (
                  <Button
                    size="sm"
                    disabled={isValidatingPurchaseBatch}
                    onClick={handleBatchValidatePurchases}
                    className="h-8 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 shadow-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isValidatingPurchaseBatch
                      ? "Validation..."
                      : `Valider la sélection (${selectedPurchaseRecoIds.size})`}
                  </Button>
                )}
              </div>
            )}
          </div>

          {purchaseRecos.length === 0 ? (
            <Card className="p-6 text-center text-sm text-muted-foreground">
              Aucun achat en attente d'approvisionnement.
            </Card>
          ) : (
            <div className="space-y-4">
              {purchaseRecos.map((reco) => {
                const targetParcels = getTargetParcels(reco);
                const targetNames = targetParcels.map((p) => p.name).join(", ");
                const payload = (reco.payload ?? {}) as any;
                const cropGroups = Array.isArray(payload.crop_group)
                  ? payload.crop_group
                  : payload.crop_group
                    ? [payload.crop_group]
                    : [];

                const authorName = profiles[reco.created_by] || "Ingénieur";
                const recoDate = new Date(reco.created_at).toLocaleDateString("fr-FR");

                // Compute sums
                const productSums: Array<{ name: string; qty: number; unit: string; price: number; type: string }> = [];
                const sumsMap: Record<string, { name: string; qty: number; unit: string; price: number; type: string }> = {};
                const program = payload.program || {};

                if (reco.kind === "fertilisation") {
                  if (payload.method === "irrigation") {
                    const frequency = parseFloat(String(program.frequency || "1")) || 1;
                    if (Array.isArray(program.entries)) {
                      for (const entry of program.entries) {
                        if (Array.isArray(entry.items)) {
                          for (const it of entry.items) {
                            const name = it.name;
                            const doseHa = parseFloat(String(it.qty || "0")) || 0;
                            const price = parseFloat(String(it.price || "0")) || 0;
                            const unit = it.unit || "kg";

                            for (const parcel of targetParcels) {
                              const surface = parseFloat(String(parcel.info?.surface || "1").trim().replace(",", ".")) || 1;
                              const totalQty = parseFloat((doseHa * surface * frequency).toFixed(2));
                              if (!sumsMap[name]) {
                                sumsMap[name] = { name, qty: 0, unit, price, type: `Bac ${entry.bac}` };
                              }
                              sumsMap[name].qty += totalQty;
                            }
                          }
                        }
                      }
                    }
                  } else {
                    if (Array.isArray(program.items)) {
                      for (const it of program.items) {
                        const name = it.name;
                        const qty = parseFloat(String(it.qty || "0")) || 0;
                        const price = parseFloat(String(it.price || "0")) || 0;
                        const unit = it.unit || "kg";
                        if (!sumsMap[name]) {
                          sumsMap[name] = { name, qty: 0, unit, price, type: "Foliaire" };
                        }
                        sumsMap[name].qty += qty;
                      }
                    }
                  }
                } else if (reco.kind === "phytosanitaire") {
                  if (Array.isArray(program.products)) {
                    for (const p of program.products) {
                      const name = p.product;
                      const dosage = parseFloat(String(p.dosage || "0")) || 0;
                      const volume = parseFloat(String(p.volume || "0")) || 0;
                      const qty = volume || dosage;
                      const price = parseFloat(String(p.price || "0")) || 0;
                      const unit = "litres";
                      if (!sumsMap[name]) {
                        sumsMap[name] = { name, qty: 0, unit, price, type: "Phyto" };
                      }
                      sumsMap[name].qty += qty;
                    }
                  }
                }

                for (const key in sumsMap) {
                  productSums.push({
                    ...sumsMap[key],
                    qty: parseFloat(sumsMap[key].qty.toFixed(2)),
                    price: Math.round(sumsMap[key].price),
                  });
                }

                const grandTotal = productSums.reduce((sum, item) => sum + Math.round(item.qty * item.price), 0);

                const RecoIcon = reco.kind === "irrigation" ? Droplets : reco.kind === "phytosanitaire" ? Bug : Sprout;

                return (
                  <Card
                    key={reco.id}
                    className={`p-4 space-y-4 hover:shadow-md transition-shadow ${
                      selectedPurchaseRecoIds.has(reco.id) ? "ring-2 ring-primary border-primary bg-primary/5" : ""
                    }`}
                  >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-3 border-b pb-3">
                      <div className="flex items-center gap-3">
                        <div
                          onClick={(e) => toggleSelectPurchaseReco(reco.id, e)}
                          className="cursor-pointer shrink-0"
                          title={selectedPurchaseRecoIds.has(reco.id) ? "Désélectionner" : "Cocher pour valider"}
                        >
                          <div
                            className={`h-5 w-5 rounded-lg border-2 flex items-center justify-center transition-all ${
                              selectedPurchaseRecoIds.has(reco.id)
                                ? "bg-primary border-primary text-primary-foreground shadow-xs"
                                : "border-muted-foreground/40 hover:border-primary bg-background"
                            }`}
                          >
                            {selectedPurchaseRecoIds.has(reco.id) && <CheckSquare className="h-3.5 w-3.5" />}
                          </div>
                        </div>

                        <div className="rounded-xl bg-amber-500/10 p-2.5 text-amber-600 shrink-0">
                          <RecoIcon className="h-5 w-5" />
                        </div>
                        <div>
                          <h4 className="font-bold text-sm text-foreground">{reco.title}</h4>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Par <span className="font-semibold">{authorName}</span> • le {recoDate}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-400 px-2.5 py-0.5 text-[10px] font-bold uppercase">
                          Approvisionnement
                        </span>
                      </div>
                    </div>

                    {/* Metadata & comment */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-muted/20 rounded-xl p-3">
                      <div>
                        <span className="font-semibold text-muted-foreground uppercase text-[9px] block">Parcelles Ciblées</span>
                        <span className="font-medium text-foreground">{targetNames || "Aucune"}</span>
                      </div>
                      {cropGroups.length > 0 && (
                        <div>
                          <span className="font-semibold text-muted-foreground uppercase text-[9px] block">Cultures</span>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {cropGroups.map((g: string) => (
                              <span key={g} className="bg-primary/10 text-primary rounded px-1.5 py-0.5 text-[9px] font-bold uppercase">
                                {CROP_GROUP_LABELS[g] || g}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      {reco.comment && (
                        <div className="md:col-span-2 border-t pt-2 mt-1">
                          <span className="font-semibold text-muted-foreground uppercase text-[9px] block">Commentaire ingénieur</span>
                          <p className="italic text-foreground mt-0.5">{reco.comment}</p>
                        </div>
                      )}
                    </div>

                    {/* Table of items to buy */}
                    {productSums.length > 0 && (
                      <div className="space-y-2">
                        <span className="font-bold text-xs text-foreground uppercase tracking-wider block">
                          Produits et Quantités Requis
                        </span>
                        <div className="overflow-x-auto rounded-xl border bg-muted/10">
                          <table className="w-full text-xs text-left border-collapse">
                            <thead>
                              <tr className="bg-muted text-muted-foreground border-b uppercase font-bold text-[9px]">
                                <th className="p-2 border">Produit</th>
                                <th className="p-2 border text-center">Catégorie</th>
                                <th className="p-2 border text-center">Qté à acheter</th>
                                <th className="p-2 border text-right">Prix Unit.</th>
                                <th className="p-2 border text-right">Coût Estimé</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y font-medium text-foreground">
                              {productSums.map((item, idx) => (
                                <tr key={idx} className="hover:bg-muted/30">
                                  <td className="p-2 border font-semibold">{item.name}</td>
                                  <td className="p-2 border text-center">
                                    <span className="bg-muted px-2 py-0.5 rounded text-[10px]">
                                      {item.type}
                                    </span>
                                  </td>
                                  <td className="p-2 border text-center font-bold text-amber-700">
                                    {item.qty} {item.unit}
                                  </td>
                                  <td className="p-2 border text-right font-mono text-muted-foreground">
                                    {formatMoney(item.price)}
                                  </td>
                                  <td className="p-2 border text-right font-mono font-bold text-foreground">
                                    {formatMoney(Math.round(item.qty * item.price))}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            {grandTotal > 0 && (
                              <tfoot>
                                <tr className="bg-primary/5 font-extrabold text-foreground border-t">
                                  <td colSpan={4} className="p-2 border text-right uppercase text-[10px]">
                                    Total Estimé de l'Achat :
                                  </td>
                                  <td className="p-2 border text-right font-mono font-black text-primary text-sm">
                                    {formatMoney(grandTotal)}
                                  </td>
                                </tr>
                              </tfoot>
                            )}
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Actions */}
                    <div className="flex gap-2 justify-end pt-2 border-t">
                      <Button
                        variant="outline"
                        onClick={() => setSelectedReco(reco)}
                        className="rounded-xl text-xs font-bold shrink-0 h-9"
                      >
                        Consulter Détails
                      </Button>
                      <Button
                        onClick={() => {
                          if (window.confirm("Valider l'achat de ces produits et transférer le programme à l'exécutant ?")) {
                            void handleValidatePurchase(reco);
                          }
                        }}
                        disabled={accept.isPending}
                        className="rounded-xl text-xs font-bold bg-primary hover:opacity-90 text-white flex items-center gap-1.5 h-9"
                      >
                        <Check className="h-4 w-4" /> Valider l'achat et Accepter
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {effectiveTab === "stats" && (
        <StatsModule />
      )}

      {/* SUPPLIER DETAILS PORTAL MODAL (centrée, z-[9999], jamais décalée hors écran) */}
      {selectedSupplier && typeof document !== "undefined" && ReactDOM.createPortal((() => {
          const supplierPurchases = purchases.filter(p => p.supplierName.trim().toLowerCase() === selectedSupplier.trim().toLowerCase());
          const totalCost = Math.round(supplierPurchases.reduce((sum, p) => sum + (p.totalCost ?? 0), 0));
          const totalPaid = Math.round(supplierPurchases.reduce((sum, p) => sum + (p.paidAmount ?? 0), 0));
          const remainingDebt = totalCost - totalPaid;

          // Helper to extract or resolve the Bon d'Achat order number
          const getBonNumber = (p: SupplierPurchase) => {
            if (p.orderNumber && p.orderNumber.trim()) return p.orderNumber.trim();
            if (p.id.startsWith("p-ba-")) {
              const parts = p.id.split("-");
              const datePart = parts.find((pt) => /^\d{4}-\d{2}-\d{2}$/.test(pt));
              if (datePart) return "BA-" + datePart;
            }
            return `Achat Direct (${p.purchaseDate})`;
          };

          // Group by distinct Bons d'Achat
          const bonMap = new Map<string, { orderNumber: string; date: string; items: SupplierPurchase[]; totalCost: number; paidAmount: number }>();
          for (const p of supplierPurchases) {
            const bNum = getBonNumber(p);
            const bEntry = bonMap.get(bNum) || { orderNumber: bNum, date: p.purchaseDate, items: [], totalCost: 0, paidAmount: 0 };
            bEntry.items.push(p);
            bEntry.totalCost = Math.round(bEntry.totalCost + (p.totalCost ?? 0));
            bEntry.paidAmount = Math.round(bEntry.paidAmount + (p.paidAmount ?? 0));
            bonMap.set(bNum, bEntry);
          }
          const distinctBons = Array.from(bonMap.values()).sort((a, b) => b.date.localeCompare(a.date));

          // Group by Product for automatic cumulative summary (Vue Synthèse Cumulée)
          const aggMap = new Map<string, {
            productName: string;
            unit: string;
            quantity: number;
            consumed: number;
            totalCost: number;
            paidAmount: number;
            bonNumbers: Set<string>;
            dates: Set<string>;
            rawPurchases: SupplierPurchase[];
          }>();

          for (const p of supplierPurchases) {
            const norm = p.productName.trim().toLowerCase();
            const existing = aggMap.get(norm) || {
              productName: p.productName.trim(),
              unit: p.unit || "kg",
              quantity: 0,
              consumed: 0,
              totalCost: 0,
              paidAmount: 0,
              bonNumbers: new Set<string>(),
              dates: new Set<string>(),
              rawPurchases: [],
            };
            existing.quantity = parseFloat((existing.quantity + p.quantity).toFixed(2));
            existing.consumed = parseFloat((existing.consumed + p.consumed).toFixed(2));
            existing.totalCost = parseFloat((existing.totalCost + p.totalCost).toFixed(2));
            existing.paidAmount = parseFloat((existing.paidAmount + p.paidAmount).toFixed(2));
            existing.bonNumbers.add(getBonNumber(p));
            if (p.purchaseDate) existing.dates.add(p.purchaseDate);
            existing.rawPurchases.push(p);
            aggMap.set(norm, existing);
          }

          const aggregatedProducts = Array.from(aggMap.values()).map(item => {
            const avgPu = item.quantity > 0 ? Math.round(item.totalCost / item.quantity) : 0;
            const harmonizedTotal = item.quantity > 0 && Math.abs(item.totalCost - item.quantity * avgPu) <= 2
              ? Math.round(item.quantity * avgPu)
              : Math.round(item.totalCost);
            const remainingQty = parseFloat((item.quantity - item.consumed).toFixed(2));
            const roundedPaid = Math.round(item.paidAmount);
            const remainingDebt = harmonizedTotal - roundedPaid;
            const isSolded = roundedPaid >= harmonizedTotal;
            return {
              ...item,
              totalCost: harmonizedTotal,
              paidAmount: roundedPaid,
              avgPu,
              remainingQty,
              remainingDebt,
              isSolded,
            };
          }).sort((a, b) => a.productName.localeCompare(b.productName));

          // Filtered list of Bons for the "bons" view mode
          const displayedBons = selectedBonFilter === "all"
            ? distinctBons
            : distinctBons.filter(b => b.orderNumber === selectedBonFilter);

          return (
            <div
              className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
              onClick={() => {
                setSelectedSupplier(null);
                setEditingPurchase(null);
              }}
            >
              <div
                className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl border bg-card text-card-foreground p-5 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="border-b pb-3 mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-black uppercase tracking-wide text-foreground">
                    Détails Fournisseur — {selectedSupplier}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        realignPurchases();
                        const restored = await syncPurchasesForAcceptedRecos({
                          recos,
                          parcels,
                          suppliers,
                          addPurchase,
                          acceptReco: async (id) => accept.mutateAsync(id),
                          addModuleRecord,
                          setParcelStatus: setStatus,
                        });
                        if (restored > 0) {
                          toast.success(`Stocks et achats réalignés : ${restored} achat(s) restauré(s) pour les recommandations validées.`);
                        } else {
                          toast.success("Quantités réalignées : Acheté = Consommé (0 reste)");
                        }
                      }}
                      className="text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                      title="Réaligner automatiquement les achats pour que Acheté = Consommé et restaurer les achats manquants"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Réaligner les stocks
                    </button>
                    <span className="text-xs bg-primary/10 text-primary px-3 py-1 rounded-xl font-bold">
                      Situation Financière
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSupplier(null);
                        setEditingPurchase(null);
                      }}
                      className="rounded-xl p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
                      aria-label="Fermer"
                      title="Fermer (Échap)"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>

              {/* Financial situation summary cards */}
              <div className="grid grid-cols-3 gap-3 my-2 text-xs">
                <div className="rounded-xl border bg-muted/20 p-2.5">
                  <span className="font-semibold text-muted-foreground uppercase text-[9px]">Total Facturé</span>
                  <p className="font-mono font-bold text-sm text-foreground mt-0.5">
                    {formatMoney(totalCost)}
                  </p>
                </div>
                <div className="rounded-xl border bg-muted/20 p-2.5">
                  <span className="font-semibold text-muted-foreground uppercase text-[9px]">Total Payé</span>
                  <p className="font-mono font-bold text-sm text-emerald-600 mt-0.5">
                    {formatMoney(totalPaid)}
                  </p>
                </div>
                <div className="rounded-xl border bg-muted/20 p-2.5">
                  <span className="font-semibold text-muted-foreground uppercase text-[9px]">Reste à Payer</span>
                  <p className={`font-mono font-bold text-sm mt-0.5 ${remainingDebt > 0 ? "text-destructive" : "text-emerald-600"}`}>
                    {formatMoney(remainingDebt)}
                  </p>
                </div>
              </div>

              {/* Mode Switcher: Cumul Automatique vs Bons d'Achat */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-y py-2.5 my-1">
                <div className="flex items-center gap-1.5 bg-muted/70 p-1 rounded-xl border">
                  <button
                    type="button"
                    onClick={() => setSupplierViewMode("cumul")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      supplierViewMode === "cumul"
                        ? "bg-card text-primary shadow-xs font-black border border-primary/20"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Vue Synthèse Cumulée (Comptable)
                    <span className="ml-1 text-[10px] bg-primary/10 text-primary px-1.5 py-0.2 rounded-full">
                      {aggregatedProducts.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSupplierViewMode("bons")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      supplierViewMode === "bons"
                        ? "bg-card text-primary shadow-xs font-black border border-primary/20"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Vue par Bon d'Achat (Détail Interventions)
                    <span className="ml-1 text-[10px] bg-primary/10 text-primary px-1.5 py-0.2 rounded-full">
                      {distinctBons.length}
                    </span>
                  </button>
                </div>

                {supplierViewMode === "bons" && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-muted-foreground">Filtrer par Bon :</span>
                    <select
                      value={selectedBonFilter}
                      onChange={(e) => setSelectedBonFilter(e.target.value)}
                      className="h-8 rounded-xl border bg-background px-3 text-xs font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    >
                      <option value="all">Tous les Bons d'Achat ({distinctBons.length})</option>
                      {distinctBons.map((b) => (
                        <option key={b.orderNumber} value={b.orderNumber}>
                          {b.orderNumber} ({formatDateFR(b.date)}) — {b.items.length} produit{b.items.length > 1 ? "s" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Panneau de modification de ligne sélectionnée */}
              {editingPurchase && (
                <EditPurchaseInlineForm
                  key={editingPurchase.id}
                  purchase={editingPurchase}
                  supplierOptions={supplierSummaries.map((s) => s.name)}
                  onSave={(id, patch) => {
                    const prevSupplier = editingPurchase.supplierName;
                    updatePurchase(id, patch);
                    if (patch.supplierName && patch.supplierName !== prevSupplier) {
                      toast.success(`Achat transféré vers « ${patch.supplierName} » !`);
                    } else {
                      toast.success("Ligne d'achat modifiée avec succès !");
                    }
                    setEditingPurchase(null);
                  }}
                  onCancel={() => setEditingPurchase(null)}
                />
              )}

              {/* VIEW MODE 1: SYNTHÈSE CUMULÉE PAR PRODUIT */}
              {supplierViewMode === "cumul" && (
                <div className="space-y-2">
                  <div className="overflow-x-auto rounded-xl border bg-muted/10 shadow-xs">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-muted text-muted-foreground border-b uppercase font-bold text-[9px]">
                          <th className="p-2.5 border">Produit & Unité</th>
                          <th className="p-2.5 border text-right whitespace-nowrap bg-primary/5 text-primary font-black">P.U. Moyen</th>
                          <th className="p-2.5 border text-center whitespace-nowrap bg-emerald-50/50 dark:bg-emerald-950/20 font-black text-emerald-800 dark:text-emerald-300">Total Acheté</th>
                          <th className="p-2.5 border text-center whitespace-nowrap text-amber-700 font-bold">Total Consommé</th>
                          <th className="p-2.5 border text-center whitespace-nowrap">Restant</th>
                          <th className="p-2.5 border text-right whitespace-nowrap font-black">Total Facturé</th>
                          <th className="p-2.5 border text-right whitespace-nowrap text-emerald-600 font-bold">Total Payé</th>
                          <th className="p-2.5 border text-right whitespace-nowrap">Reste à Payer</th>
                          <th className="p-2.5 border text-center whitespace-nowrap">Statut</th>
                          <th className="p-2.5 border whitespace-nowrap">Bons d'Achat Associés</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y font-medium text-foreground">
                        {aggregatedProducts.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="p-6 text-center text-muted-foreground italic">
                              Aucun produit acheté enregistré pour ce fournisseur.
                            </td>
                          </tr>
                        ) : (
                          aggregatedProducts.map((item) => (
                            <tr key={item.productName} className="hover:bg-muted/40 transition-colors">
                              <td className="p-2.5 border font-bold text-foreground">
                                <div className="flex flex-col">
                                  <span>{item.productName.split("/")[0]}</span>
                                  <span className="text-[10px] text-muted-foreground font-normal">
                                    {item.rawPurchases.length} intervention{item.rawPurchases.length > 1 ? "s" : ""} planifiée{item.rawPurchases.length > 1 ? "s" : ""}
                                  </span>
                                </div>
                              </td>
                              <td className="p-2.5 border text-right font-mono font-bold text-primary whitespace-nowrap bg-primary/5">
                                {formatMoney(item.avgPu)}
                              </td>
                              <td className="p-2.5 border text-center whitespace-nowrap font-black bg-emerald-50/40 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300 text-[13px]">
                                {formatNumber(item.quantity)} {item.unit}
                              </td>
                              <td className="p-2.5 border text-center text-amber-700 whitespace-nowrap font-bold">
                                {formatNumber(item.consumed)} {item.unit}
                              </td>
                              <td className={`p-2.5 border text-center whitespace-nowrap font-bold ${item.remainingQty > 0 ? "text-emerald-700" : "text-muted-foreground"}`}>
                                {formatNumber(item.remainingQty)} {item.unit}
                              </td>
                              <td className="p-2.5 border text-right font-mono font-black whitespace-nowrap">
                                {formatMoney(item.totalCost)}
                              </td>
                              <td className="p-2.5 border text-right font-mono text-emerald-600 font-bold whitespace-nowrap">
                                {formatMoney(item.paidAmount)}
                              </td>
                              <td className={`p-2.5 border text-right font-mono font-bold whitespace-nowrap ${item.remainingDebt > 0 ? "text-destructive" : "text-emerald-600"}`}>
                                {formatMoney(item.remainingDebt)}
                              </td>
                              <td className="p-2.5 border text-center whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${item.isSolded ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400" : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"}`}>
                                  {item.isSolded ? "Soldé" : "Dette"}
                                </span>
                              </td>
                              <td className="p-2.5 border">
                                <div className="flex flex-wrap gap-1">
                                  {Array.from(item.bonNumbers).map((bNum) => (
                                    <button
                                      type="button"
                                      key={bNum}
                                      onClick={() => {
                                        setSelectedBonFilter(bNum);
                                        setSupplierViewMode("bons");
                                      }}
                                      className="text-[10px] bg-primary/10 hover:bg-primary/20 text-primary font-mono font-bold px-2 py-0.5 rounded-md border border-primary/20 transition-colors cursor-pointer"
                                      title="Cliquer pour voir le détail de ce bon"
                                    >
                                      {bNum}
                                    </button>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground px-1">
                    <span>
                      💡 Cumul automatique sur l'ensemble des bons d'achat d'interventions ({distinctBons.length} bon{distinctBons.length > 1 ? "s" : ""}).
                    </span>
                    <span className="font-semibold">
                      Total Articles : {formatNumber(aggregatedProducts.reduce((sum, it) => sum + it.quantity, 0))} (kg/L)
                    </span>
                  </div>
                </div>
              )}

              {/* VIEW MODE 2: DÉTAIL PAR BON D'ACHAT */}
              {supplierViewMode === "bons" && (
                <div className="space-y-4">
                  {displayedBons.length === 0 ? (
                    <div className="p-8 text-center text-muted-foreground border rounded-xl bg-muted/10">
                      Aucun bon d'achat correspondant.
                    </div>
                  ) : (
                    displayedBons.map((bon) => {
                      const isBonSolded = bon.paidAmount >= bon.totalCost;
                      const bonDebt = bon.totalCost - bon.paidAmount;

                      return (
                        <div key={bon.orderNumber} className="rounded-xl border bg-card shadow-xs overflow-hidden">
                          {/* Bon d'Achat Header */}
                          <div className="bg-muted/40 border-b p-3 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="bg-primary text-primary-foreground text-xs font-mono font-black px-2.5 py-1 rounded-lg flex items-center gap-1.5 shadow-xs">
                                <FileText className="h-3.5 w-3.5" />
                                {bon.orderNumber}
                              </span>
                              <span className="text-xs font-bold text-foreground">
                                Intervention du {formatDateFR(bon.date)}
                              </span>
                              <span className="text-[11px] text-muted-foreground font-medium">
                                ({bon.items.length} produit{bon.items.length > 1 ? "s" : ""})
                              </span>
                            </div>
                            <div className="flex items-center gap-3 text-xs">
                              <div className="font-mono">
                                <span className="text-muted-foreground text-[10px] uppercase font-bold mr-1">Montant Bon :</span>
                                <span className="font-bold text-foreground">{formatMoney(bon.totalCost)}</span>
                              </div>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${isBonSolded ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400" : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"}`}>
                                {isBonSolded ? "Soldé" : `Reste : ${formatMoney(bonDebt)}`}
                              </span>
                            </div>
                          </div>

                          {/* Items Table for this Bon */}
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left border-collapse">
                              <thead>
                                <tr className="bg-muted/20 text-muted-foreground border-b uppercase font-bold text-[9px]">
                                  <th className="p-2 border whitespace-nowrap">Date</th>
                                  <th className="p-2 border">Produit</th>
                                  <th className="p-2 border text-right whitespace-nowrap bg-primary/5 text-primary font-black">P.U. (DA)</th>
                                  <th className="p-2 border text-center whitespace-nowrap font-bold">Acheté</th>
                                  <th className="p-2 border text-center whitespace-nowrap">Consommé</th>
                                  <th className="p-2 border text-center whitespace-nowrap">Restant</th>
                                  <th className="p-2 border text-right whitespace-nowrap">Total (DA)</th>
                                  <th className="p-2 border text-right whitespace-nowrap text-emerald-600">Payé</th>
                                  <th className="p-2 border text-right whitespace-nowrap">Reste</th>
                                  <th className="p-2 border text-center whitespace-nowrap">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y font-medium text-foreground">
                                {bon.items.map((p) => {
                                  const remainingQty = parseFloat((p.quantity - p.consumed).toFixed(2));
                                  const rawPu = p.pricePerUnit > 0 ? p.pricePerUnit : (p.quantity > 0 ? p.totalCost / p.quantity : 0);
                                  const pu = Math.round(rawPu);
                                  const displayedTotal = p.quantity > 0 && Math.abs(p.totalCost - p.quantity * pu) <= 2
                                    ? Math.round(p.quantity * pu)
                                    : Math.round(p.totalCost);
                                  const roundedPaid = Math.round(p.paidAmount);
                                  const remainingPay = displayedTotal - roundedPaid;
                                  const isEditing = editingPurchase?.id === p.id;

                                  return (
                                    <tr
                                      key={p.id}
                                      className={`hover:bg-muted/40 transition-colors ${isEditing ? "bg-primary/10 ring-2 ring-primary/40 font-bold" : ""}`}
                                      onDoubleClick={() => setEditingPurchase(p)}
                                      title="Double-cliquer pour modifier cette ligne"
                                    >
                                      <td className="p-2 border whitespace-nowrap font-mono text-[11px]">{p.purchaseDate}</td>
                                      <td className="p-2 border font-bold truncate max-w-[170px]" title={p.productName}>
                                        {p.productName.split("/")[0]}
                                      </td>
                                      <td className="p-2 border text-right font-mono font-bold text-primary whitespace-nowrap bg-primary/5">
                                        {formatMoney(pu)}
                                      </td>
                                      <td className="p-2 border text-center whitespace-nowrap font-semibold">
                                        {p.quantity} {p.unit}
                                      </td>
                                      <td className="p-2 border text-center text-amber-700 whitespace-nowrap font-semibold">
                                        {p.consumed} {p.unit}
                                      </td>
                                      <td className={`p-2 border text-center whitespace-nowrap font-bold ${remainingQty > 0 ? "text-emerald-700" : "text-muted-foreground"}`}>
                                        {remainingQty} {p.unit}
                                      </td>
                                      <td className="p-2 border text-right font-mono font-bold whitespace-nowrap">
                                        {formatMoney(displayedTotal)}
                                      </td>
                                      <td className="p-2 border text-right font-mono text-emerald-600 font-bold whitespace-nowrap">
                                        {formatMoney(roundedPaid)}
                                      </td>
                                      <td className={`p-2 border text-right font-mono font-bold whitespace-nowrap ${remainingPay > 0 ? "text-destructive" : "text-emerald-600"}`}>
                                        {formatMoney(remainingPay)}
                                      </td>
                                      <td className="p-2 border text-center whitespace-nowrap">
                                        <div className="flex items-center justify-center gap-1">
                                          <Button
                                            size="sm"
                                            variant={isEditing ? "default" : "outline"}
                                            onClick={() => setEditingPurchase(isEditing ? null : p)}
                                            className={`h-7 px-2.5 text-[11px] font-bold gap-1 rounded-lg ${isEditing ? "bg-primary text-primary-foreground shadow-xs" : "bg-primary/10 border-primary/20 text-primary hover:bg-primary hover:text-white"}`}
                                            title="Modifier cette transaction"
                                          >
                                            <Pencil className="h-3 w-3" />
                                            {isEditing ? "En cours" : "Modifier"}
                                          </Button>
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            onClick={() => {
                                              if (window.confirm(`Voulez-vous vraiment supprimer l'achat de "${p.productName}" ?`)) {
                                                deletePurchase(p.id);
                                                if (editingPurchase?.id === p.id) setEditingPurchase(null);
                                                toast.success("Achat supprimé avec succès !");
                                              }
                                            }}
                                            className="h-7 w-7 p-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                            title="Supprimer la transaction"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </Button>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

                <div className="mt-4 pt-3 border-t flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSelectedSupplier(null);
                      setEditingPurchase(null);
                    }}
                    className="rounded-xl"
                  >
                    Fermer
                  </Button>
                  <Button
                    onClick={() => {
                      setPSupplierName(selectedSupplier || "");
                      setAddPurchaseOpen(true);
                    }}
                    className="rounded-xl font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    + Enregistrer un Achat
                  </Button>
                </div>
              </div>
            </div>
          );
        })(),
        document.body
      )}

      {/* EDIT PRODUCT DIALOG */}
      <Dialog open={editProductOpen} onOpenChange={setEditProductOpen}>
        <DialogContent className="rounded-2xl bg-card text-card-foreground">
          <DialogHeader>
            <DialogTitle className="text-base font-black uppercase tracking-wide flex items-center gap-1.5">
              <Pencil className="h-4 w-4 text-primary" /> Modifier les informations du produit
            </DialogTitle>
          </DialogHeader>
          {editingProduct && (() => {
            return (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const price = parseFloat((form.elements.namedItem("price") as HTMLInputElement).value) || 0;
                  const solubility = parseFloat((form.elements.namedItem("solubility") as HTMLInputElement).value) || 0;
                  const time = parseFloat((form.elements.namedItem("time") as HTMLInputElement).value) || 0;
                  const note = (form.elements.namedItem("note") as HTMLTextAreaElement).value || "";
                  const type = (form.elements.namedItem("type") as HTMLInputElement).value || "";
                  const unit = (form.elements.namedItem("unit") as HTMLSelectElement).value as "kg" | "litres";
                  const matiereActive = (form.elements.namedItem("matiereActive") as HTMLInputElement)?.value.trim() || "";

                  const existsInStore = products.some(
                    (p) => p.name.trim().toLowerCase() === editingProduct.name.trim().toLowerCase()
                  );
                  if (existsInStore) {
                    updateProduct(editingProduct.name, { price, solubility, time, note, type, unit, matiereActive });
                  } else {
                    addProduct({
                      name: editingProduct.name,
                      price,
                      solubility,
                      time,
                      note,
                      type,
                      unit,
                      matiereActive,
                    });
                  }
                  toast.success("Informations du produit enregistrées avec succès !");
                  setEditProductOpen(false);
                  setEditingProduct(null);
                }}
                className="space-y-3 text-xs"
              >
                <div>
                  <Label className="text-xs font-semibold">Nom du Produit (Non modifiable)</Label>
                  <Input value={editingProduct.name} disabled className="mt-1 rounded-xl bg-muted" />
                </div>

                <div>
                  <Label className="text-xs font-semibold">Matière Active (Substance active)</Label>
                  <Input
                    name="matiereActive"
                    defaultValue={editingProduct.matiereActive || getMatiereActive(editingProduct.name)}
                    placeholder="Ex: Boscalide + Pyraclostrobine, Deltaméthrine..."
                    className="mt-1 rounded-xl font-medium"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs font-semibold">Catégorie / Type</Label>
                    <Input name="type" defaultValue={editingProduct.type} className="mt-1 rounded-xl" />
                  </div>
                  <div>
                    <Label className="text-xs font-semibold">Unité</Label>
                    <select
                      name="unit"
                      defaultValue={editingProduct.unit}
                      className="mt-1 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none"
                    >
                      <option value="kg">kg</option>
                      <option value="litres">litres</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Label className="text-xs font-semibold">Prix Indicatif (DA)</Label>
                    <Input name="price" type="number" defaultValue={editingProduct.price} className="mt-1 rounded-xl" />
                  </div>
                  <div>
                    <Label className="text-xs font-semibold">
                      {editingProduct.type.toLowerCase().includes("phyto") ? "DAR (Jours)" : "Solubilité (g/L)"}
                    </Label>
                    <Input name="solubility" type="number" defaultValue={editingProduct.solubility} className="mt-1 rounded-xl" />
                  </div>
                  <div>
                    <Label className="text-xs font-semibold">Agitation (min)</Label>
                    <Input name="time" type="number" defaultValue={editingProduct.time} className="mt-1 rounded-xl" />
                  </div>
                </div>

                <div>
                  <Label className="text-xs font-semibold">Note / Consigne de sécurité</Label>
                  <textarea
                    name="note"
                    defaultValue={editingProduct.note}
                    rows={2}
                    className="mt-1 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <DialogFooter className="mt-4 gap-2">
                  <Button type="button" variant="outline" onClick={() => setEditProductOpen(false)} className="rounded-xl">
                    Annuler
                  </Button>
                  <Button type="submit" className="rounded-xl font-bold bg-primary text-white">
                    Enregistrer les modifications
                  </Button>
                </DialogFooter>
              </form>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* ADD NEW PRODUCT DIALOG */}
      <Dialog open={newProductOpen} onOpenChange={setNewProductOpen}>
        <DialogContent className="rounded-2xl bg-card text-card-foreground">
          <DialogHeader>
            <DialogTitle className="text-base font-black uppercase tracking-wide flex items-center gap-1.5">
              <Plus className="h-4 w-4 text-primary" /> Ajouter un produit à la base
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const name = (form.elements.namedItem("name") as HTMLInputElement).value.trim();
              const type = (form.elements.namedItem("type") as HTMLInputElement).value.trim();
              const unit = (form.elements.namedItem("unit") as HTMLSelectElement).value as "kg" | "litres";
              const price = parseFloat((form.elements.namedItem("price") as HTMLInputElement).value) || 0;
              const solubility = parseFloat((form.elements.namedItem("solubility") as HTMLInputElement).value) || 0;
              const time = parseFloat((form.elements.namedItem("time") as HTMLInputElement).value) || 0;
              const note = (form.elements.namedItem("note") as HTMLTextAreaElement).value.trim();
              const matiereActive = (form.elements.namedItem("matiereActive") as HTMLInputElement)?.value.trim() || "";

              if (!name) return toast.error("Nom du produit requis");

              addProduct({ name, type, unit, price, solubility, time, note, matiereActive });
              toast.success("Produit ajouté à la base avec succès !");
              setNewProductOpen(false);
              form.reset();
            }}
            className="space-y-3 text-xs"
          >
            <div>
              <Label className="text-xs font-semibold">Nom du Produit</Label>
              <Input name="name" placeholder="ex: Nitrate de Potasse" className="mt-1 rounded-xl" />
            </div>

            <div>
              <Label className="text-xs font-semibold">Matière Active (Substance active)</Label>
              <Input name="matiereActive" placeholder="Ex: Boscalide + Pyraclostrobine" className="mt-1 rounded-xl" />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs font-semibold">Catégorie / Type</Label>
                <Input name="type" placeholder="ex: Fertigation - Bac B" className="mt-1 rounded-xl" />
              </div>
              <div>
                <Label className="text-xs font-semibold">Unité</Label>
                <select
                  name="unit"
                  className="mt-1 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none"
                >
                  <option value="kg">kg</option>
                  <option value="litres">litres</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label className="text-xs font-semibold">Prix Indicatif (DA)</Label>
                <Input name="price" type="number" placeholder="ex: 150" className="mt-1 rounded-xl" />
              </div>
              <div>
                <Label className="text-xs font-semibold">Solubilité (g/L) / DAR (Jours)</Label>
                <Input name="solubility" type="number" placeholder="ex: 120" className="mt-1 rounded-xl" />
              </div>
              <div>
                <Label className="text-xs font-semibold">Agitation (min)</Label>
                <Input name="time" type="number" placeholder="ex: 10" className="mt-1 rounded-xl" />
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold">Note / Consigne de sécurité</Label>
              <textarea
                name="note"
                placeholder="Consignes particulières..."
                rows={2}
                className="mt-1 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <DialogFooter className="mt-4 gap-2">
              <Button type="button" variant="outline" onClick={() => setNewProductOpen(false)} className="rounded-xl">
                Annuler
              </Button>
              <Button type="submit" className="rounded-xl font-bold bg-primary text-white">
                Ajouter le produit
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ADD NEW PURCHASE DIALOG */}
      <Dialog
        open={addPurchaseOpen}
        onOpenChange={(open) => {
          setAddPurchaseOpen(open);
          if (!open) {
            setPSupplierName("");
            setPProductName("");
            setPQuantity("");
            setPPricePerUnit("");
            setPPaidAmount("");
          }
        }}
      >
        <DialogContent className="rounded-2xl bg-card text-card-foreground">
          <DialogHeader>
            <DialogTitle className="text-base font-black uppercase tracking-wide flex items-center gap-1.5">
              <Plus className="h-4 w-4 text-emerald-600" /> Enregistrer un Achat Fournisseur
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();

              if (!pSupplierName.trim()) return toast.error("Nom du fournisseur requis");
              if (!pProductName) return toast.error("Veuillez sélectionner ou saisir un produit");
              if (!pQuantity || parseFloat(pQuantity) <= 0) return toast.error("Quantité invalide");
              if (!pPricePerUnit || parseFloat(pPricePerUnit) <= 0) return toast.error("Prix unitaire invalide");
              if (!pPurchaseDate) return toast.error("Date requise");

              const quantity = parseFloat(pQuantity);
              const pricePerUnit = parseFloat(pPricePerUnit);
              const paidAmount = parseFloat(pPaidAmount) || 0;
              const totalCost = quantity * pricePerUnit;

              addPurchase({
                supplierName: pSupplierName.trim(),
                productName: pProductName,
                purchaseDate: pPurchaseDate,
                quantity,
                unit: pUnit,
                pricePerUnit,
                totalCost,
                paidAmount,
              });

              toast.success("Achat enregistré avec succès !");
              setAddPurchaseOpen(false);

              setPSupplierName("");
              setPProductName("");
              setPQuantity("");
              setPPricePerUnit("");
              setPPaidAmount("");
            }}
            className="space-y-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs font-semibold">Nom du Fournisseur</Label>
                <Input
                  value={pSupplierName}
                  onChange={(e) => setPSupplierName(e.target.value)}
                  placeholder="ex: Agrimax, BLIDA..."
                  className="mt-1 rounded-xl"
                  required
                  disabled={selectedSupplier !== null}
                  list="suppliers-list"
                />
                <datalist id="suppliers-list">
                  {supplierSummaries.map((s) => (
                    <option key={s.name} value={s.name} />
                  ))}
                </datalist>
              </div>
              <div>
                <Label className="text-xs font-semibold">Date d'achat</Label>
                <Input
                  type="date"
                  value={pPurchaseDate}
                  onChange={(e) => setPPurchaseDate(e.target.value)}
                  className="mt-1 rounded-xl"
                  required
                />
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold">Sélectionner un produit existant</Label>
              <select
                value={pProductName}
                onChange={(e) => handleProductSelect(e.target.value)}
                className="mt-1 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none"
              >
                <option value="">-- Choisir un produit --</option>
                {products.map(p => (
                  <option key={p.name} value={p.name}>{p.name}</option>
                ))}
              </select>
            </div>

            <div>
              <Label className="text-xs font-semibold">Ou saisir un nouveau produit</Label>
              <Input
                value={pProductName}
                onChange={(e) => setPProductName(e.target.value)}
                placeholder="Nom du produit"
                className="mt-1 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs font-semibold">Quantité</Label>
                <Input
                  type="number"
                  step="any"
                  value={pQuantity}
                  onChange={(e) => setPQuantity(e.target.value)}
                  placeholder="ex: 1000"
                  className="mt-1 rounded-xl"
                  required
                />
              </div>
              <div>
                <Label className="text-xs font-semibold">Unité</Label>
                <select
                  value={pUnit}
                  onChange={(e) => setPUnit(e.target.value as "kg" | "litres")}
                  className="mt-1 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none"
                >
                  <option value="kg">kg</option>
                  <option value="litres">litres</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs font-semibold">Prix Unitaire (DA)</Label>
                <Input
                  type="number"
                  step="any"
                  value={pPricePerUnit}
                  onChange={(e) => setPPricePerUnit(e.target.value)}
                  placeholder="ex: 160"
                  className="mt-1 rounded-xl"
                  required
                />
              </div>
              <div>
                <Label className="text-xs font-semibold">Paiement Effectué / Avance (DA)</Label>
                <Input
                  type="number"
                  step="any"
                  value={pPaidAmount}
                  onChange={(e) => setPPaidAmount(e.target.value)}
                  placeholder="ex: 100000"
                  className="mt-1 rounded-xl"
                />
              </div>
            </div>

            {pQuantity && pPricePerUnit && (
              <div className="rounded-xl bg-primary/5 p-3 flex justify-between items-center text-sm font-bold text-primary">
                <span>Coût Total :</span>
                <span>{formatMoney(parseFloat(pQuantity) * parseFloat(pPricePerUnit))}</span>
              </div>
            )}

            <DialogFooter className="mt-4 gap-2">
              <Button type="button" variant="outline" onClick={() => setAddPurchaseOpen(false)} className="rounded-xl">
                Annuler
              </Button>
              <Button type="submit" className="rounded-xl font-bold bg-emerald-600 hover:bg-emerald-700 text-white">
                Enregistrer l'achat
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* NEW PROGRAM DIALOG */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle>Nouveau programme</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Type</Label>
              <select
                className="mt-1 w-full rounded-xl border bg-background px-2 py-1.5 text-sm outline-none"
                value={addKind}
                onChange={(e) =>
                  setAddKind(e.target.value as "irrigation" | "fertilisation")
                }
              >
                <option value="irrigation">Irrigation</option>
                <option value="fertilisation">Fertilisation</option>
              </select>
            </div>
            <div>
              <Label className="text-xs">Parcelle</Label>
              <select
                className="mt-1 w-full rounded-xl border bg-background px-2 py-1.5 text-sm outline-none"
                value={addParcel}
                onChange={(e) => setAddParcel(e.target.value)}
              >
                {parcels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter className="mt-2 flex gap-2">
            <Button variant="outline" onClick={() => setAddOpen(false)} className="rounded-xl">
              Annuler
            </Button>
            <Button onClick={confirmAdd} disabled={!addParcel} className="rounded-xl">
              Continuer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RecommendationDetailDialog
        reco={selectedReco}
        onOpenChange={(open) => !open && setSelectedReco(null)}
      />
    </ListPageShell>
  );
}

export default ProgrammesPage;
