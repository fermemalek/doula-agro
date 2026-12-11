import { useEffect, useMemo, useState } from "react";
import { Plus, Droplet, FlaskConical, Sprout, CloudSun, ArrowRight, SprayCan, Copy, RotateCcw } from "lucide-react";
import { useParcels } from "@/lib/parcel-store";
import { getTargetParcelsForReco } from "@/lib/stock-alerts";
import { useNavigate } from "@/lib/router-compat";
import { RoleSwitcher } from "@/components/RoleSwitcher";
import { useRecommendations, useRecommendationActions, type Recommendation } from "@/lib/cloud/recommendations";
import { useRole } from "@/lib/role";
import { getUserAvatar, getUserInitials } from "@/lib/avatars";
import { RecommendationForm } from "@/components/ingenieur/RecommendationForm";
import { RecommendationDetailDialog } from "@/components/RecommendationDetailDialog";
import { useAllModuleRecords } from "@/lib/modules-store";
import { useConfig, saveConfig } from "@/lib/config-store";
import { useTranslation } from "@/lib/i18n";
import { toast } from "sonner";

export function IngenieurHome() {
  const navigate = useNavigate();
  const { userId, session, isAdmin } = useRole();
  const accountName =
    (session?.user?.user_metadata?.full_name as string)?.trim() ||
    (session?.user?.email ? session.user.email.split("@")[0] : "");
  const { data: recos = [] } = useRecommendations();
  const parcels = useParcels();
  const [formOpen, setFormOpen] = useState(false);
  const [editingReco, setEditingReco] = useState<Recommendation | null>(null);
  const [isDuplicate, setIsDuplicate] = useState(false);
  const [resetting, setResetting] = useState(false);
  const { resetAllToPending } = useRecommendationActions();

  // Persistance de la langue choisie (ne plus écraser en arabe à chaque visite)
  useEffect(() => {
    if (!cfg.lang) {
      saveConfig({ lang: "ar" });
    }
  }, []);

  const localIrr = useAllModuleRecords("irrigation");
  const localFert = useAllModuleRecords("fertilisation");
  const localPulv = useAllModuleRecords("pulverisation");
  const localPhy = useAllModuleRecords("phytosanitaire");

  const allPrograms = useMemo(() => {
    return [...localIrr, ...localFert, ...localPulv, ...localPhy];
  }, [localIrr, localFert, localPulv, localPhy]);

  const mine = useMemo(() => {
    const base = recos.some((r) => r.created_by === userId)
      ? recos.filter((r) => r.created_by === userId)
      : recos;
    return [...base].sort((a, b) => {
      const ca = String(a.created_at || "");
      const cb = String(b.created_at || "");
      const da = String((a.payload as any)?.date || (a.payload as any)?.program?.date || ca.slice(0, 10));
      const db = String((b.payload as any)?.date || (b.payload as any)?.program?.date || cb.slice(0, 10));
      return db.localeCompare(da) || cb.localeCompare(ca);
    });
  }, [recos, userId]);

  // Regrouper les recommandations en "Ordonnances" (même date + même groupe de parcelles/titre de base)
  // afin d'afficher les 3 dernières ordonnances distinctes sur l'accueil Ingénieur.
  const latestOrdonnances = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        baseTitle: string;
        date: string;
        latestCreatedAt: string;
        items: Recommendation[];
      }
    >();

    for (const r of mine) {
      const dateMatch = r.title.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
      const dateStr =
        String((r.payload as any)?.date || (r.payload as any)?.program?.date || dateMatch?.[1] || r.created_at || "").slice(
          0,
          10,
        );
      // Retirer le suffixe entre parenthèses final ex: "(Programme A1)", "(Pulvérisation 1)"
      const baseTitle = r.title.replace(/\s*\([^)]+\)\s*$/, "").trim() || r.title;
      const parcelKey = [...(r.parcel_ids || [])].sort().join(",");
      const key = `${dateStr}|${baseTitle.toLowerCase()}|${parcelKey}`;

      const existing = groups.get(key);
      if (existing) {
        existing.items.push(r);
        if ((r.created_at || "") > existing.latestCreatedAt) {
          existing.latestCreatedAt = r.created_at || "";
        }
      } else {
        groups.set(key, {
          key,
          baseTitle,
          date: dateStr,
          latestCreatedAt: r.created_at || "",
          items: [r],
        });
      }
    }

    return Array.from(groups.values())
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.latestCreatedAt.localeCompare(a.latestCreatedAt),
      )
      .slice(0, 3);
  }, [mine]);

  // Classification rigoureuse en 6 statuts distincts (une recommandation acceptée n'est jamais comptée exécutée)
  const getRecoLifecycle = (
    r: Recommendation
  ): "pending" | "accepted" | "scheduled" | "partial" | "executed" | "rejected" => {
    if (r.status === "rejetee") return "rejected";
    if (r.status === "acceptee" || r.status === "transferee") {
      const matchingProgs = allPrograms.filter(
        (p) => p.reco_id === r.id || p.payload?.reco_id === r.id
      );
      if (matchingProgs.length === 0) return "accepted";
      const executedProgs = matchingProgs.filter(
        (p) => p.status === "execute" || Boolean(p.executedAt) || Boolean(p.executed_at)
      );
      if (executedProgs.length === matchingProgs.length) return "executed";
      if (executedProgs.length > 0) return "partial";
      return "scheduled";
    }
    return "pending";
  };

  const statusCounts = useMemo(() => {
    const counts = { pending: 0, accepted: 0, scheduled: 0, partial: 0, executed: 0, rejected: 0 };
    for (const r of mine) {
      counts[getRecoLifecycle(r)]++;
    }
    return counts;
  }, [mine, allPrograms]);

  const pendingCount = statusCounts.pending;
  const acceptedTotalCount = statusCounts.accepted + statusCounts.scheduled + statusCounts.partial + statusCounts.executed;

  const cfg = useConfig();
  const currentLang = cfg.lang || "ar";
  const { t } = useTranslation();

  const toggleLanguage = (lang: "fr" | "ar") => {
    saveConfig({ lang });
  };

  const handleResetAllToPending = async () => {
    if (!window.confirm(
      currentLang === "ar"
        ? "هل أنت متأكد من إعادة تعيين جميع التوصيات إلى «قيد الانتظار» للبدء من جديد والتأكيد واحدة تلو الأخرى؟"
        : "Voulez-vous vraiment remettre TOUTES les recommandations en attente pour recommencer la validation pas à pas ?"
    )) return;
    setResetting(true);
    try {
      await resetAllToPending.mutateAsync();
      toast.success(
        currentLang === "ar"
          ? "تمت إعادة تعيين جميع التوصيات إلى «قيد الانتظار» بنجاح!"
          : "Toutes les recommandations sont désormais en attente !"
      );
    } catch (e: any) {
      toast.error(e?.message || "Erreur lors de la réinitialisation");
    } finally {
      setResetting(false);
    }
  };

  const getRecoStatusInfo = (r: Recommendation) => {
    const lc = getRecoLifecycle(r);
    if (lc === "executed") {
      return { label: currentLang === "ar" ? "منفّذة" : "Exécutée", tone: "border-emerald-600/40 bg-emerald-500/15 text-emerald-700 font-bold" };
    }
    if (lc === "partial") {
      return { label: currentLang === "ar" ? "منفّذة جزئياً" : "Partiellement exécutée", tone: "border-teal-500/40 bg-teal-500/10 text-teal-700 font-bold" };
    }
    if (lc === "scheduled") {
      return { label: currentLang === "ar" ? "مبرمجة" : "Programmée", tone: "border-violet-500/40 bg-violet-500/10 text-violet-700 font-bold" };
    }
    if (lc === "accepted") {
      return { label: currentLang === "ar" ? "مقبولة" : "Acceptée", tone: "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 font-bold" };
    }
    if (lc === "rejected") {
      return { label: currentLang === "ar" ? "مرفوضة" : "Rejetée", tone: "border-destructive/30 bg-destructive/5 text-destructive font-bold" };
    }
    return { label: currentLang === "ar" ? "قيد الانتظار" : "En attente", tone: "border-blue-500/30 bg-blue-500/5 text-blue-700 font-bold" };
  };

  return (
    <main className="mx-auto max-w-3xl px-4 pb-24 pt-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-bold">{t("eng.title", "Espace ingénieur")}</h1>
          {accountName && (() => {
            const avatarUrl = getUserAvatar({
              name: accountName,
              email: session?.user?.email,
              role: "ingenieur",
            });
            return (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 py-0.5 ps-1 pe-2.5 text-xs font-bold text-primary">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={accountName}
                    className="h-6 w-6 rounded-full object-cover ring-1 ring-primary/30 shrink-0"
                  />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/20 text-[10px] font-black text-primary shrink-0">
                    {getUserInitials(accountName)}
                  </span>
                )}
                <span>{accountName}</span>
              </span>
            );
          })()}
        </div>
        <div className="flex items-center gap-3">
          <div className="flex rounded-lg border bg-muted p-0.5 text-xs">
            <button
              onClick={() => toggleLanguage("fr")}
              className={`px-2 py-1 rounded-md font-semibold ${currentLang === "fr" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"}`}
            >
              FR
            </button>
            <button
              onClick={() => toggleLanguage("ar")}
              className={`px-2 py-1 rounded-md font-semibold ${currentLang === "ar" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"}`}
            >
              AR
            </button>
          </div>
          <RoleSwitcher />
        </div>
      </div>

      {/* 6 compteurs de cycle de vie distincts (FR / AR) */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        <button
          type="button"
          onClick={() => navigate({ to: "/recommandations?status=pending" })}
          className="rounded-2xl border border-blue-500/30 bg-blue-500/5 hover:bg-blue-500/10 p-2.5 text-center shadow-xs transition cursor-pointer"
        >
          <p className="text-xl font-black text-blue-700">{statusCounts.pending}</p>
          <p className="text-[10px] font-bold text-muted-foreground mt-0.5">
            {currentLang === "ar" ? "قيد الانتظار" : "En attente"}
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate({ to: "/recommandations?status=accepted" })}
          className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 hover:bg-emerald-500/10 p-2.5 text-center shadow-xs transition cursor-pointer"
        >
          <p className="text-xl font-black text-emerald-700">{statusCounts.accepted}</p>
          <p className="text-[10px] font-bold text-muted-foreground mt-0.5">
            {currentLang === "ar" ? "مقبولة" : "Acceptées"}
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate({ to: "/recommandations?status=accepted" })}
          className="rounded-2xl border border-violet-500/30 bg-violet-500/5 hover:bg-violet-500/10 p-2.5 text-center shadow-xs transition cursor-pointer"
        >
          <p className="text-xl font-black text-violet-700">{statusCounts.scheduled}</p>
          <p className="text-[10px] font-bold text-muted-foreground mt-0.5">
            {currentLang === "ar" ? "مبرمجة" : "Programmées"}
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate({ to: "/recommandations?status=accepted" })}
          className="rounded-2xl border border-teal-500/30 bg-teal-500/5 hover:bg-teal-500/10 p-2.5 text-center shadow-xs transition cursor-pointer"
        >
          <p className="text-xl font-black text-teal-700">{statusCounts.partial}</p>
          <p className="text-[10px] font-bold text-muted-foreground mt-0.5">
            {currentLang === "ar" ? "منفّذة جزئياً" : "Partielles"}
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate({ to: "/recommandations?status=accepted" })}
          className="rounded-2xl border border-emerald-600/40 bg-emerald-600/10 hover:bg-emerald-600/15 p-2.5 text-center shadow-xs transition cursor-pointer"
        >
          <p className="text-xl font-black text-emerald-800 dark:text-emerald-400">{statusCounts.executed}</p>
          <p className="text-[10px] font-bold text-muted-foreground mt-0.5">
            {currentLang === "ar" ? "منفّذة" : "Exécutées"}
          </p>
        </button>
        <button
          type="button"
          onClick={() => navigate({ to: "/recommandations" })}
          className="rounded-2xl border border-destructive/30 bg-destructive/5 hover:bg-destructive/10 p-2.5 text-center shadow-xs transition cursor-pointer"
        >
          <p className="text-xl font-black text-destructive">{statusCounts.rejected}</p>
          <p className="text-[10px] font-bold text-muted-foreground mt-0.5">
            {currentLang === "ar" ? "مرفوضة" : "Rejetées"}
          </p>
        </button>
      </div>

      {isAdmin && (
        <button
          type="button"
          onClick={handleResetAllToPending}
          disabled={resetting}
          className="mt-2.5 w-full py-2.5 px-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-900 dark:text-amber-200 text-xs font-bold transition flex items-center justify-center gap-2 shadow-xs"
        >
          <RotateCcw className={`h-4 w-4 text-amber-700 ${resetting ? "animate-spin" : ""}`} />
          <span>
            {currentLang === "ar"
              ? `🔄 إعادة تعيين جميع التوصيات إلى «قيد الانتظار» (${pendingCount} قيد الانتظار · ${acceptedTotalCount} مقبولة)`
              : `🔄 Remettre toutes les recommandations en attente (${pendingCount} en attente · ${acceptedTotalCount} acceptée(s))`}
          </span>
        </button>
      )}

      {/* Raccourci Météo & Climat */}
      <button
        type="button"
        onClick={() => navigate({ to: "/meteo" })}
        className="mt-3 w-full flex items-center justify-between p-3 rounded-2xl bg-gradient-to-r from-sky-500/10 via-amber-500/10 to-emerald-500/10 border border-sky-500/30 hover:border-sky-500/60 transition shadow-xs group text-left"
      >
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-sky-500/15 text-sky-600 flex items-center justify-center shrink-0">
            <CloudSun className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <p className="text-xs font-bold text-foreground">
                {currentLang === "ar" ? "أحوال الطقس والمناخ الفلاحي" : "Météo agricole & Climat"}
              </p>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-sky-500/20 text-sky-700">
                {currentLang === "ar" ? "بن نهار — الجلفة" : "Benhar — Djelfa"}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {currentLang === "ar"
                ? "توقعات حية، الدليل الشهري، وتنبيه درجات الحرارة القصوى"
                : "Prévisions directes, guide 12 mois & alerte température max"}
            </p>
          </div>
        </div>
        <div className="text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-transform rtl:rotate-180">
          <ArrowRight className="h-4 w-4" />
        </div>
      </button>

      <button
        onClick={() => {
          setEditingReco(null);
          setIsDuplicate(false);
          setFormOpen(true);
        }}
        className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-sm font-bold uppercase text-primary-foreground active:scale-95 shadow-sm hover:opacity-95 transition-all"
      >
        <Plus className="h-5 w-5" /> {t("eng.newReco", "Nouvelle recommandation")}
      </button>

      <section className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base font-semibold">
            {currentLang === "ar" ? "آخر 3 وصفات (توصياتي)" : "3 dernières ordonnances"}
          </h2>
          <button
            onClick={() => navigate({ to: "/recommandations" })}
            className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
          >
            {t("eng.seeAll", "Tout voir →")}
          </button>
        </div>
        {latestOrdonnances.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t("eng.noReco", "Aucune recommandation envoyée pour l'instant.")}
          </p>
        ) : (
          <ul className="space-y-2.5">
            {latestOrdonnances.map((ord) => {
              const primary = ord.items[0];
              const targetParcels = getTargetParcelsForReco(primary, parcels);
              const parcelCount = targetParcels.length;
              const allAccepted = ord.items.every(
                (it) => it.status === "acceptee" || it.status === "transferee",
              );
              const someAccepted = ord.items.some(
                (it) => it.status === "acceptee" || it.status === "transferee",
              );
              const overallTone = allAccepted
                ? "border-emerald-500/35 bg-emerald-500/5"
                : someAccepted
                  ? "border-amber-500/35 bg-amber-500/5"
                  : "border-blue-500/30 bg-blue-500/5";
              const overallBadge = allAccepted
                ? {
                    label: currentLang === "ar" ? "مقبولة" : "Acceptée",
                    cls: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30",
                  }
                : someAccepted
                  ? {
                      label: currentLang === "ar" ? "مقبولة جزئياً" : "Partielle",
                      cls: "bg-amber-500/15 text-amber-800 border-amber-500/30",
                    }
                  : {
                      label: currentLang === "ar" ? "قيد الانتظار" : "En attente",
                      cls: "bg-blue-500/15 text-blue-700 border-blue-500/30",
                    };

              const parcelLabel =
                currentLang === "ar"
                  ? `${parcelCount} ${parcelCount > 10 ? "قطعة" : parcelCount >= 3 ? "قطع" : parcelCount === 2 ? "قطعتان" : parcelCount === 1 ? "قطعة واحدة" : "0 قطعة"}`
                  : `${parcelCount} parcelle${parcelCount > 1 ? "s" : ""}`;

              return (
                <li
                  key={ord.key}
                  onClick={() => {
                    setEditingReco(primary);
                    setIsDuplicate(false);
                    setFormOpen(true);
                  }}
                  className={`rounded-2xl border p-3 transition hover:opacity-95 cursor-pointer space-y-2 ${overallTone}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-sm leading-tight text-foreground">{ord.baseTitle}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {parcelLabel} ·{" "}
                        {currentLang === "ar"
                          ? `${ord.items.length} ${ord.items.length > 1 ? "برامج" : "برنامج"}`
                          : `${ord.items.length} programme${ord.items.length > 1 ? "s" : ""}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        title={currentLang === "ar" ? "نسخ هذه الوصفة" : "Dupliquer cette ordonnance"}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingReco(primary);
                          setIsDuplicate(true);
                          setFormOpen(true);
                        }}
                        className="inline-flex h-7 px-2 items-center gap-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold active:scale-90 transition cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{currentLang === "ar" ? "نسخ" : "Dupliquer"}</span>
                      </button>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${overallBadge.cls}`}>
                        {overallBadge.label}
                      </span>
                    </div>
                  </div>

                  {/* Sous-programmes inclus dans cette ordonnance */}
                  <div className="flex flex-wrap gap-1.5">
                    {ord.items.map((r) => {
                      const isPulv =
                        r.payload?.method === "pulverisation" ||
                        (r.payload?.program as any)?.kind === "pulverisation";
                      const isPhyto = r.kind === "phytosanitaire";
                      const Icon = isPhyto ? FlaskConical : isPulv ? SprayCan : Droplet;
                      const tagMatch = r.title.match(/\(([^)]+)\)\s*$/);
                      const subLabel =
                        tagMatch?.[1] ||
                        (isPhyto
                          ? currentLang === "ar" ? "معالجة" : "Phyto"
                          : isPulv
                            ? currentLang === "ar" ? "رش ورقي" : "Pulvérisation"
                            : currentLang === "ar" ? "تسميد" : "Fertilisation");
                      const statusInfo = getRecoStatusInfo(r);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingReco(r);
                            setIsDuplicate(false);
                            setFormOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border bg-background/80 hover:bg-background px-2 py-1 text-[11px] font-semibold text-foreground transition cursor-pointer"
                        >
                          <Icon className="h-3.5 w-3.5 text-primary shrink-0" />
                          <span>{subLabel}</span>
                          <span className="text-[9px] opacity-70">· {statusInfo.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <RecommendationForm
        open={formOpen}
        onOpenChange={setFormOpen}
        recoToEdit={editingReco}
        isDuplicate={isDuplicate}
      />
    </main>
  );
}