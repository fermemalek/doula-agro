import { useState } from "react";
import { Info, ShieldAlert, CloudRain, Layers, Sprout, Bug, Clock, X } from "lucide-react";
import { findActiveSubstancePedagogy, type ActiveSubstancePedagogy } from "@/data/active-substances-pedagogy";

interface Props {
  substanceName: string;
  isAr?: boolean;
  darOverrideDays?: number;
  dreOverrideHours?: number;
}

export function ActiveSubstanceInfoButton({
  substanceName,
  isAr = false,
  darOverrideDays,
  dreOverrideHours,
}: Props) {
  const [open, setOpen] = useState(false);
  const [activeBadge, setActiveBadge] = useState<string | null>(null);
  const info: ActiveSubstancePedagogy | null = findActiveSubstancePedagogy(substanceName);

  if (!info) return null;

  const darDays = typeof darOverrideDays === "number" ? darOverrideDays : info.typicalDarDays;
  const dreHours = typeof dreOverrideHours === "number" ? dreOverrideHours : info.typicalDreHours;

  const plantActionLabel =
    info.plantAction === "contact"
      ? isAr ? "ملامسة (سطحي)" : "Contact"
      : info.plantAction === "systemique"
        ? isAr ? "جهازي" : "Systémique"
        : isAr ? "عابر للورقة" : "Translaminaire";

  const targetActionLabel =
    info.targetAction === "multisite"
      ? isAr ? "متعدد المواقع" : "Multisite"
      : info.targetAction === "unisite"
        ? isAr ? "أحادي الموقع" : "Unisite"
        : info.targetAction === "biologique"
          ? isAr ? "بيولوجي" : "Biologique"
          : isAr ? "فيزيائي" : "Physique";

  const riskLabel =
    info.resistanceRisk === "faible"
      ? isAr ? "منخفض" : "Faible"
      : info.resistanceRisk === "modere"
        ? isAr ? "متوسط" : "Modéré"
        : isAr ? "مرتفع" : "Élevé";

  const badges = [
    {
      id: "frac",
      label: info.fracIrac,
      detail: isAr
        ? `مجموعة التصنيف المقاوم (${info.fracIrac}) — استعملها للتناوب بين العائلات.`
        : `Groupe de mode d'action (${info.fracIrac}) — utilisé pour la rotation anti-résistance.`,
    },
    {
      id: "family",
      label: isAr ? info.chemicalFamilyAr : info.chemicalFamilyFr,
      detail: isAr
        ? `العائلة الكيميائية: ${info.chemicalFamilyAr}`
        : `Famille chimique : ${info.chemicalFamilyFr}`,
    },
    {
      id: "plant",
      label: `${isAr ? "على النبات" : "Plante"} : ${plantActionLabel}`,
      detail: isAr ? info.plantActionDetailAr : info.plantActionDetailFr,
    },
    {
      id: "target",
      label: `${isAr ? "على الآفة" : "Cible"} : ${targetActionLabel}`,
      detail: isAr ? info.targetActionDetailAr : info.targetActionDetailFr,
    },
    {
      id: "dar",
      label: `DAR : ${darDays} ${isAr ? "يوم" : "j"}`,
      detail: isAr
        ? `أجل ما قبل الجني: يجب ترك ${darDays} يوماً على الأقل بين الرش والجني.`
        : `Délai Avant Récolte : respecter au moins ${darDays} jours entre l'application et la récolte.`,
    },
    {
      id: "dre",
      label: `DRE : ${dreHours} h`,
      detail: isAr
        ? `أجل إعادة الدخول إلى القطعة بعد الرش: ${dreHours} ساعة.`
        : `Délai de Ré-Entrée dans la parcelle après traitement : ${dreHours} h.`,
    },
    {
      id: "risk",
      label: `${isAr ? "المقاومة" : "Résistance"} : ${riskLabel}`,
      detail: isAr ? info.resistanceDetailAr : info.resistanceDetailFr,
    },
  ];

  const selectedBadgeObj = badges.find((b) => b.id === activeBadge) || null;

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        setOpen(false);
        setActiveBadge(null);
      }}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={isAr ? `معلومات حول ${info.nameAr}` : `Fiche pédagogique : ${info.nameFr}`}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-sky-500/40 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20 dark:text-sky-300 transition cursor-pointer"
        title={isAr ? `معلومات المادة الفعالة : ${info.nameAr}` : `Info matière active : ${info.nameFr}`}
      >
        <Info className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          dir={isAr ? "rtl" : "ltr"}
          onClick={(e) => e.stopPropagation()}
          className="fixed sm:absolute z-50 left-3 right-3 sm:left-0 sm:right-auto top-16 sm:top-6 sm:w-96 max-h-[80vh] overflow-y-auto rounded-2xl border bg-popover p-3.5 text-popover-foreground shadow-xl space-y-2.5 text-xs"
        >
          <div className="flex items-start justify-between gap-2 border-b pb-2">
            <div>
              <p className="font-bold text-sm text-foreground">
                {isAr ? info.nameAr : info.nameFr}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {isAr ? info.positioningAr : info.positioningFr}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1 hover:bg-muted text-muted-foreground"
              aria-label="Fermer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="leading-relaxed text-foreground/90">
            {isAr ? info.howItWorksAr : info.howItWorksFr}
          </p>

          {/* Bulles individuelles cliquables / survolables */}
          <div className="flex flex-wrap gap-1.5">
            {badges.map((b) => (
              <button
                key={b.id}
                type="button"
                onMouseEnter={() => setActiveBadge(b.id)}
                onClick={() => setActiveBadge((cur) => (cur === b.id ? null : b.id))}
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition cursor-pointer ${
                  activeBadge === b.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-muted/60 text-foreground hover:border-primary/50"
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>

          {selectedBadgeObj && (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-2 text-[11px] leading-snug">
              {selectedBadgeObj.detail}
            </div>
          )}

          <div className="grid grid-cols-1 gap-1.5 pt-1 text-[11px] border-t">
            <p className="flex items-start gap-1.5">
              <Sprout className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-600" />
              <span><strong>{isAr ? "المزايا :" : "Avantages :"}</strong> {isAr ? info.prosAr : info.prosFr}</span>
            </p>
            <p className="flex items-start gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
              <span><strong>{isAr ? "الحدود :" : "Limites :"}</strong> {isAr ? info.limitsAr : info.limitsFr}</span>
            </p>
            <p className="flex items-start gap-1.5">
              <CloudRain className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-600" />
              <span>
                <strong>{isAr ? "المطر :" : "Pluie :"}</strong> {isAr ? info.rainBehaviorAr : info.rainBehaviorFr}
                {info.rainfastHours !== null && (
                  <> ({isAr ? `أجل جفاف ${info.rainfastHours} سا` : `délai sans pluie : ${info.rainfastHours} h`})</>
                )}
              </span>
            </p>
          </div>
        </div>
      )}
    </span>
  );
}
