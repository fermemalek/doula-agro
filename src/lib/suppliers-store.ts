import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { enqueueOp } from "./offline/sync-engine";
import { AGRIMAX_PURCHASES } from "@/data/agrimax-purchases";
import { matchProductName } from "@/lib/stock-alerts";

const KEY = "doula-suppliers";
const AGRIMAX_SEED_KEY = "doula-agrimax-seeded-v1";

export interface SupplierPurchase {
  id: string;
  recoId?: string;
  orderNumber?: string; // N° de Bon d'Achat (ex: "BA-2026-03-10")
  supplierName: string;
  productName: string;
  purchaseDate: string;
  quantity: number;
  unit: "kg" | "litres";
  pricePerUnit: number;
  totalCost: number;
  paidAmount: number; // Advance / montant effectué
  consumed: number; // quantity consumed
}

let purchases: SupplierPurchase[] = [];
const listeners = new Set<() => void>();

function mapFromDb(dbItem: any): SupplierPurchase {
  const idStr = String(dbItem.id || "");
  let recoId = dbItem.reco_id;
  let orderNumber = dbItem.order_number;

  if (idStr.startsWith("p-ba-")) {
    const parts = idStr.split("-");
    if (!recoId && parts[2]) recoId = parts[2];
    if (!orderNumber && parts[3]) orderNumber = `BA-${parts[3]}`;
  } else if (idStr.startsWith("p-reco-")) {
    const parts = idStr.split("-");
    if (!recoId && parts[2]) recoId = parts[2];
  }

  return {
    id: dbItem.id,
    recoId,
    orderNumber,
    supplierName: dbItem.supplier_name,
    productName: dbItem.product_name,
    purchaseDate: dbItem.purchase_date,
    quantity: dbItem.quantity,
    unit: dbItem.unit,
    pricePerUnit: dbItem.price_per_unit,
    totalCost: dbItem.total_cost,
    paidAmount: dbItem.paid_amount,
    consumed: dbItem.consumed,
  };
}

function mapToDb(p: SupplierPurchase) {
  return {
    id: p.id,
    supplier_name: p.supplierName,
    product_name: p.productName,
    purchase_date: p.purchaseDate,
    quantity: p.quantity,
    unit: p.unit,
    price_per_unit: p.pricePerUnit,
    total_cost: p.totalCost,
    paid_amount: p.paidAmount,
    consumed: p.consumed,
    farm_id: '00000000-0000-0000-0000-000000000001',
  };
}

function dbChanges(original: SupplierPurchase, changed: SupplierPurchase, allowDateEdit = false) {
  const before = mapToDb(original);
  const after = mapToDb(changed);
  return Object.fromEntries(Object.entries(after).filter(([key, value]) =>
    key !== "id" && key !== "farm_id" && (allowDateEdit || key !== "purchase_date") &&
    before[key as keyof typeof before] !== value
  ));
}

function safeParseFloat(val: any): number {
  const n = parseFloat(val);
  return isNaN(n) ? 0 : n;
}

// These rows belong to other stores; they are never supplier purchases.
function isTechnicalPurchase(p: SupplierPurchase): boolean {
  return (p.id || "").startsWith("__SYSTEM_") ||
    (p.supplierName || "").startsWith("__SYSTEM_") ||
    (p.id || "").startsWith("del_reco_") ||
    (p.supplierName || "").startsWith("sys-");
}

function cleanBuggyPurchases(sourceList: SupplierPurchase[]): { clean: SupplierPurchase[]; removed: SupplierPurchase[] } {
  const removed: SupplierPurchase[] = [];
  const clean = sourceList.filter((p) => {
    // 1. Filtrer les marqueurs techniques internes ou enregistrements de suppression
    if (
      !p.supplierName ||
      isTechnicalPurchase(p) ||
      (p.quantity <= 0 && p.totalCost <= 0)
    ) {
      removed.push(p);
      return false;
    }

    const sNorm = (p.supplierName || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    // Purge automatique des anciens résidus obsolètes "Achat Validé (Historique Ingénieur)" (avant bascule Agrimax)
    if (!p.id.startsWith("agrimax-") && (sNorm.includes("achat valide") || sNorm.includes("historique ingenieur"))) {
      removed.push(p);
      return false;
    }

    const isRecoPurchase = p.supplierName.includes("Achat Validé") || (p.id && p.id.startsWith("p-reco-"));
    const isAbnormalVolume = p.quantity >= 500;
    if (isRecoPurchase && isAbnormalVolume) {
      removed.push(p);
      return false;
    }
    return true;
  });
  return { clean, removed };
}

/**
 * Réaligne strictement les achats générés par les recommandations :
 * Règle d'or : J'achète ce que je valide dans la recommandation (Acheté = Consommé = Validé, Restant = 0).
 * Pour l'historique : 100% payé, aucune dette restante fictive.
 */
export function reconcilePurchases(sourceList: SupplierPurchase[]): { clean: SupplierPurchase[]; changedItems: SupplierPurchase[] } {
  const changedItems: SupplierPurchase[] = [];
  const list = sourceList.map((item) => ({ ...item }));

  for (const p of list) {
    const sNorm = (p.supplierName || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const isRecoPurchase =
      sNorm.includes("achat valide") ||
      sNorm.includes("historique") ||
      Boolean(p.recoId) ||
      (p.id && (p.id.startsWith("p-reco-") || p.id.startsWith("p-ba-")));
    let itemChanged = false;

    // Soldes Agrimax réglés (confirmé par le propriétaire) : 0 DA de dette restante
    if ((p.id && p.id.startsWith("agrimax-")) || sNorm.includes("agrimax")) {
      if (p.paidAmount !== p.totalCost) {
        p.paidAmount = p.totalCost;
        itemChanged = true;
      }
    }

    // Réalignement de la dette pour l'historique ingénieur :
    // Si un achat issu d'une recommandation est resté affecté à "Fournisseur à désigner" ou a une dette
    if (isRecoPurchase) {
      if (sNorm.includes("designer")) {
        p.supplierName = "Achat Validé (Historique Ingénieur)";
        itemChanged = true;
      }
      if (p.paidAmount !== p.totalCost) {
        p.paidAmount = p.totalCost; // 100% payé = 0 DA de dette
        itemChanged = true;
      }
    }

    // Cas 1 : Produits foliaires où le débit initial a été multiplié par le nombre de parcelles (ex: Algreen ou Calcium-Bore 1.5 L acheté vs 3 L consommé)
    const norm = (p.productName || "").trim().toLowerCase();
    if (norm.includes("algreen") || norm.includes("calcium-bore") || norm.includes("calcium bore") || norm.includes("foliaire")) {
      if (p.consumed === 3 && p.quantity === 1.5) {
        p.consumed = 1.5;
        itemChanged = true;
      }
    }

    // Cas 2 : Recommandations validées où Acheté != Consommé
    // Règle d'or : On achète exactement le volume consommé validé par le programme (Restant = 0)
    if (isRecoPurchase) {
      if (p.consumed > 0 && p.quantity !== p.consumed) {
        p.quantity = p.consumed;
        p.totalCost = parseFloat((p.quantity * (p.pricePerUnit || 0)).toFixed(2));
        p.paidAmount = p.totalCost;
        itemChanged = true;
      }
    } else {
      // Pour tout achat général, si consommé dépasse quantity (reste négatif), on réaligne pour assainir le stock
      if (p.consumed > p.quantity) {
        p.quantity = p.consumed;
        p.totalCost = parseFloat((p.quantity * (p.pricePerUnit || 0)).toFixed(2));
        itemChanged = true;
      }
    }

    if (itemChanged) {
      changedItems.push(p);
    }
  }

  return { clean: list, changedItems };
}

function ensureAgrimaxPurchases(sourceList: SupplierPurchase[], authoritative = false): { merged: SupplierPurchase[]; added: SupplierPurchase[] } {
  const existingIds = new Set(sourceList.map((p) => p.id));
  const added: SupplierPurchase[] = [];

  const alreadySeeded = typeof window !== "undefined" && localStorage.getItem(AGRIMAX_SEED_KEY) === "1";
  const hasAnyAgrimax = sourceList.some((p) => p.id.startsWith("agrimax-"));

  // Injecter les achats Agrimax s'ils n'ont pas encore été initialisés ou si aucun achat Agrimax n'est présent
  if (!alreadySeeded || !hasAnyAgrimax) {
    for (const item of AGRIMAX_PURCHASES) {
      if (!existingIds.has(item.id)) {
        added.push({ ...item });
      }
    }
    if (authoritative && typeof window !== "undefined") {
      localStorage.setItem(AGRIMAX_SEED_KEY, "1");
    }
  }

  if (added.length === 0) {
    return { merged: sourceList, added: [] };
  }

  return { merged: [...sourceList, ...added], added };
}

export function getSuppliersSnapshot(): SupplierPurchase[] {
  return [...purchases];
}

function load() {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      purchases = JSON.parse(raw);
    } else {
      purchases = [];
    }
  } catch {
    purchases = [];
  }

  // Local cache may be stale. Loading it must never delete or overwrite cloud rows.
  // Keep the existing business view and defer migration writes until a successful fetch.
  const { clean } = cleanBuggyPurchases(purchases);
  const { merged } = ensureAgrimaxPurchases(clean);
  purchases = reconcilePurchases(merged).clean;

}
load();

/**
 * Supprime tous les achats fournisseurs générés par une recommandation
 * (utilisé lors de la suppression ou ré-évaluation d'une recommandation).
 */
export function deletePurchasesForReco(recoId: string, recoProductNames?: string[]) {
  const toDelete = purchases.filter((p) => {
    if (p.recoId && p.recoId === recoId) return true;
    if (p.id.includes(recoId)) return true;
    const sNorm = (p.supplierName || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const isRecoPurchase = sNorm.includes("achat valide") || sNorm.includes("historique") || (p.id && (p.id.startsWith("p-reco-") || p.id.startsWith("p-ba-")));
    if (recoProductNames && recoProductNames.length > 0 && isRecoPurchase) {
      const pNorm = p.productName.trim().toLowerCase();
      if (recoProductNames.some((rName) => {
        const rn = rName.trim().toLowerCase();
        return pNorm === rn || pNorm.includes(rn) || rn.includes(pNorm);
      })) {
        return true;
      }
    }
    return false;
  });

  if (toDelete.length > 0) {
    const deleteIds = new Set(toDelete.map((p) => p.id));
    purchases = purchases.filter((p) => !deleteIds.has(p.id));
    persist();

    for (const p of toDelete) {
      void (async () => {
        try {
          await supabase.from("supplier_purchases" as any).delete().eq("id" as never, p.id as never);
        } catch (err) {
          console.warn("Direct delete of reco purchase failed:", err);
        }
        if (!p.id.startsWith("p-reco-")) {
          void enqueueOp({
            op: "purchase.delete",
            table: "supplier_purchases",
            record_id: p.id,
            payload: { id: p.id },
          });
        }
      })();
    }
  }
}

function persist() {
  if (typeof window !== "undefined") {
    localStorage.setItem(KEY, JSON.stringify(purchases));
  }
  listeners.forEach((l) => l());
}

async function fetchOnline() {
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess?.session) return;
    const { data: dbData, error } = await supabase
      .from("supplier_purchases" as any)
      .select("*")
      .order("purchase_date" as any, { ascending: false });
    if (!error && dbData) {
      const mapped = dbData.map(mapFromDb);
      // Filtering technical or legacy rows is a presentation operation, not a deletion.
      const { clean } = cleanBuggyPurchases(mapped);
      const { clean: reconciled, changedItems } = reconcilePurchases(clean);
      const { merged: withAgrimax, added: addedAgrimax } = ensureAgrimaxPurchases(reconciled, true);

      purchases = withAgrimax;
      persist();

      // Existing migrations remain available, but cannot overwrite purchase_date or
      // recreate existing records. Use only changed reconciliation fields.
      for (const item of changedItems) {
        const original = clean.find(p => p.id === item.id);
        if (original) {
          const patch = dbChanges(original, item);
          if (Object.keys(patch).length) {
            try {
              await supabase.from("supplier_purchases" as any).update(patch as never).eq("id" as never, item.id as never);
            } catch { }
          }
        }
      }
      for (const item of addedAgrimax) {
        try {
          await supabase.from("supplier_purchases" as any).upsert(mapToDb(item) as never, {
            onConflict: "id", ignoreDuplicates: true,
          });
        } catch { }
      }
    }
  } catch (err) {
    console.warn("Erreur lors de la récupération des achats en ligne", err);
  }
}

// Lancement de la récupération en arrière-plan au chargement
fetchOnline();

if (typeof window !== "undefined") {
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
      void fetchOnline();
    }
  });
}

// Abonnement en temps réel aux changements de la table
if (typeof window !== "undefined") {
  supabase
    .channel("realtime-supplier-purchases")
    .on(
      "postgres_changes" as never,
      { event: "*", schema: "public", table: "supplier_purchases" } as never,
      (payload: any) => {
        const { eventType, new: newRecord, old: oldRecord } = payload;
        if (eventType === "INSERT") {
          const mapped = mapFromDb(newRecord);
          if (!isTechnicalPurchase(mapped) && !purchases.some((p) => p.id === mapped.id)) {
            purchases.unshift(mapped);
            purchases = [...purchases];
            persist();
          }
        } else if (eventType === "UPDATE") {
          const mapped = mapFromDb(newRecord);
          const idx = purchases.findIndex((p) => p.id === mapped.id);
          if (idx >= 0 && !isTechnicalPurchase(mapped)) {
            purchases[idx] = mapped;
            purchases = [...purchases];
            persist();
          }
        } else if (eventType === "DELETE") {
          const idx = purchases.findIndex((p) => p.id === oldRecord.id);
          if (idx >= 0) {
            purchases.splice(idx, 1);
            purchases = [...purchases];
            persist();
          }
        }
      }
    )
    .subscribe();
}

export function useSuppliers(): SupplierPurchase[] {
  const [data, setData] = useState<SupplierPurchase[]>(() => [...purchases]);
  useEffect(() => {
    // Initial fetch on mount
    void fetchOnline();

    // Fetch on focus
    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        void fetchOnline();
      }
    };

    // Fetch on online status recovery
    const handleOnline = () => {
      void fetchOnline();
    };

    window.addEventListener("visibilitychange", handleFocus);
    window.addEventListener("online", handleOnline);

    const fn = () => setData([...purchases]);
    listeners.add(fn);

    return () => {
      window.removeEventListener("visibilitychange", handleFocus);
      window.removeEventListener("online", handleOnline);
      listeners.delete(fn);
    };
  }, []);
  return data;
}

/**
 * Débite une quantité consommée du stock en méthode FIFO.
 */
export function debitProductStock(productName: string, quantityToDebit: number) {
  if (!Number.isFinite(quantityToDebit) || quantityToDebit <= 0) return;
  const matches = purchases.filter(
    (p) => matchProductName(p.productName, productName) && p.quantity > p.consumed
  );

  const availableTotal = matches.reduce((sum, p) => sum + Math.max(0, p.quantity - p.consumed), 0);
  if (availableTotal + 1e-8 < quantityToDebit) {
    throw new Error("Stock insuffisant pour " + productName + " : débit refusé.");
  }

  matches.sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate));

  let remainingToDebit = quantityToDebit;
  const updatedPurchases: { id: string; consumed: number }[] = [];

  for (const purchase of matches) {
    if (remainingToDebit <= 0) break;

    const available = purchase.quantity - purchase.consumed;
    const toConsume = Math.min(remainingToDebit, available);

    const idx = purchases.findIndex((p) => p.id === purchase.id);
    if (idx >= 0) {
      purchases[idx].consumed = parseFloat((purchases[idx].consumed + toConsume).toFixed(2));
      remainingToDebit -= toConsume;
      updatedPurchases.push({ id: purchase.id, consumed: purchases[idx].consumed });
    }
  }


  purchases = [...purchases];
  persist();

  // Envoi des mises à jour à Supabase (directement si en ligne, sinon file hors-ligne)
  for (const item of updatedPurchases) {
    void (async () => {
      let directDone = false;
      try {
        const { error } = await supabase
          .from("supplier_purchases" as any)
          .update({ consumed: item.consumed } as never)
          .eq("id" as never, item.id as never);
        if (!error) directDone = true;
      } catch (err) {
        console.warn("Direct purchase update failed:", err);
      }
      if (!directDone) {
        void enqueueOp({
          op: "purchase.update",
          table: "supplier_purchases",
          record_id: item.id,
          payload: {
            id: item.id,
            patch: { consumed: item.consumed },
          },
        });
      }
    })();
  }
}

export function useSupplierActions() {
  const addPurchase = useCallback((purchase: Omit<SupplierPurchase, "id" | "consumed">) => {
    const newPurchase: SupplierPurchase = {
      id: "p-" + crypto.randomUUID(),
      consumed: 0,
      ...purchase,
    };
    purchases = [newPurchase, ...purchases];
    persist();

    void (async () => {
      let directDone = false;
      try {
        const { error } = await supabase
          .from("supplier_purchases" as any)
          .upsert(mapToDb(newPurchase) as never, { onConflict: "id" });
        if (!error) directDone = true;
      } catch (err) {
        console.warn("Direct purchase upsert failed:", err);
      }
      if (!directDone) {
        void enqueueOp({
          op: "purchase.create",
          table: "supplier_purchases",
          client_id: newPurchase.id,
          payload: mapToDb(newPurchase),
        });
      }
    })();
  }, []);

  const updatePurchase = useCallback((id: string, patch: Partial<SupplierPurchase>) => {
    const idx = purchases.findIndex((p) => p.id === id);
    if (idx >= 0) {
      const original = purchases[idx];
      const updated = { ...original, ...patch };
      const changes = dbChanges(original, updated, Object.prototype.hasOwnProperty.call(patch, "purchaseDate"));
      if (Object.keys(changes).length === 0) return;
      purchases = purchases.map((p, i) => (i === idx ? updated : p));
      persist();

      void (async () => {
        let directDone = false;
        try {
          const { error } = await supabase
            .from("supplier_purchases" as any)
            .update(changes as never)
            .eq("id" as never, id as never);
          if (!error) directDone = true;
        } catch (err) {
          console.warn("Direct purchase update failed:", err);
        }
        if (!directDone) {
          void enqueueOp({
            op: "purchase.update",
            table: "supplier_purchases",
            record_id: id,
            payload: {
              id,
              patch: changes,
            },
          });
        }
      })();
    }
  }, []);

  const deletePurchase = useCallback((id: string) => {
    const idx = purchases.findIndex((p) => p.id === id);
    if (idx >= 0) {
      purchases = purchases.filter((p) => p.id !== id);
      persist();

      void (async () => {
        let directDone = false;
        try {
          const { error } = await supabase
            .from("supplier_purchases" as any)
            .delete()
            .eq("id" as never, id as never);
          if (!error) directDone = true;
        } catch (err) {
          console.warn("Direct purchase delete failed:", err);
        }
        if (!directDone) {
          void enqueueOp({
            op: "purchase.delete",
            table: "supplier_purchases",
            record_id: id,
            payload: { id },
          });
        }
      })();
    }
  }, []);

  const deleteAllPurchases = useCallback(() => {
    purchases = [];
    persist();

    void (async () => {
      try {
        await supabase
          .from("supplier_purchases" as any)
          .delete()
          .neq("id" as never, "00000000-0000-0000-0000-000000000000" as never);
      } catch (err) {
        console.warn("Direct deleteAllPurchases failed:", err);
      }
    })();
  }, []);

  const realignPurchases = useCallback(() => {
    const originals = purchases;
    const { clean, changedItems } = reconcilePurchases(originals);
    if (changedItems.length > 0) {
      purchases = clean;
      persist();
      for (const item of changedItems) {
        void (async () => {
          try {
            const original = originals.find(p => p.id === item.id);
            if (!original) return;
            const changes = dbChanges(original, item);
            if (!Object.keys(changes).length) return;
            await supabase.from("supplier_purchases" as any).update(changes as never).eq("id" as never, item.id as never);
          } catch { }
        })();
      }
    }
  }, []);

  return { addPurchase, updatePurchase, deletePurchase, deleteAllPurchases, realignPurchases };
}

export async function purgeAllAutoGeneratedRecoPurchases() {
  const isAutoReco = (p: SupplierPurchase): boolean => {
    if (p.id.startsWith("agrimax-")) return false;
    if (p.recoId || p.id.startsWith("p-reco-") || p.id.startsWith("p-ba-")) return true;
    const sNorm = (p.supplierName || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return (
      sNorm.includes("achat valide") ||
      sNorm.includes("historique") ||
      sNorm.includes("hors agrimax") ||
      sNorm.includes("achat complementaire") ||
      sNorm.includes("fournisseur a designer")
    );
  };

  const toDelete = purchases.filter(isAutoReco);
  const kept = purchases.filter((p) => !isAutoReco(p)).map((p) => ({ ...p, consumed: 0 }));

  purchases = kept;
  persist();

  // Purge côté Supabase (tous les achats auto-générés par reco, en préservant agrimax-*)
  try {
    for (const p of toDelete) {
      await supabase.from("supplier_purchases" as any).delete().eq("id" as never, p.id as never);
    }
    await (supabase as any).from("supplier_purchases").delete().like("id", "p-reco-%");
    await (supabase as any).from("supplier_purchases").delete().like("id", "p-ba-%");
    await (supabase as any).from("supplier_purchases").delete().ilike("supplier_name", "%Achat Valid%");
    await (supabase as any).from("supplier_purchases").delete().ilike("supplier_name", "%Historique%");
    await (supabase as any).from("supplier_purchases").delete().ilike("supplier_name", "%Hors Agrimax%");
    await (supabase as any).from("supplier_purchases").delete().ilike("supplier_name", "%Fournisseur%");
    // Remettre consumed = 0 dans Supabase pour les achats conservés (Agrimax)
    await (supabase as any)
      .from("supplier_purchases")
      .update({ consumed: 0 })
      .like("id", "agrimax-%");
  } catch (err) {
    console.warn("Erreur lors de la purge cloud des achats auto-générés:", err);
  }
}

export function resetAllConsumedQuantities() {
  const updated: { id: string; consumed: number }[] = [];
  purchases = purchases.map((p) => {
    updated.push({ id: p.id, consumed: 0 });
    return { ...p, consumed: 0 };
  });
  purchases = [...purchases];
  persist();

  for (const item of updated) {
    void enqueueOp({
      op: "purchase.update",
      table: "supplier_purchases",
      record_id: item.id,
      payload: {
        id: item.id,
        patch: { consumed: 0 },
      },
    });
  }
}
