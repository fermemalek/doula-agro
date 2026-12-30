import { useNavigate } from "@/lib/router-compat";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Shield, HardHat, FlaskConical, Settings as SettingsIcon, Image as ImageIcon, RotateCcw, ArrowLeft, Languages, Download } from "lucide-react";
import { useRole } from "@/lib/role";
import { saveConfig, getConfig, type ConfigRole } from "@/lib/config-store";
import { resetFarmData } from "@/lib/cloud/admin-reset";
import { downloadBackupExport } from "@/lib/backup-export";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CriticalNotificationsCard } from "@/components/notifications/CriticalNotificationsCard";

const PRESET_COLORS = [
  { name: "Vert nature", value: "#dcfce7" },
  { name: "Bleu ciel", value: "#dbeafe" },
  { name: "Sable", value: "#fef3c7" },
  { name: "Lavande", value: "#ede9fe" },
  { name: "Rose pâle", value: "#fce7f3" },
  { name: "Aucun", value: "" },
];

function ConfigPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session, loading, isAdmin, switchRole } = useRole();
  const cfg = getConfig();
  const [role, setRole] = useState<ConfigRole>(cfg.role);
  const [lang, setLang] = useState<"fr" | "ar">(cfg.lang || "fr");
  const [bgColor, setBgColor] = useState(cfg.bgColor);
  const [bgImage, setBgImage] = useState(cfg.bgImage);
  const [resetOpen, setResetOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [resetting, setResetting] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [exportWarnings, setExportWarnings] = useState<string[]>([]);

  const onExportBackup = async () => {
    setExportBusy(true);
    setExportNote(null);
    setExportWarnings([]);
    try {
      const res = await downloadBackupExport();
      const partialMsg =
        res.completeness === "partial"
          ? lang === "ar"
            ? `تصدير جزئي (${res.warnings.length} تنبيهات) — SHA-256: ${res.checksumSha256.slice(0, 12)}…`
            : `Export partiel (${res.warnings.length} avertissement(s)) — SHA-256 : ${res.checksumSha256.slice(0, 12)}…`
          : lang === "ar"
            ? `تم التصدير بنجاح — SHA-256: ${res.checksumSha256.slice(0, 12)}…`
            : `Export terminé — SHA-256 : ${res.checksumSha256.slice(0, 12)}…`;
      setExportWarnings(res.warnings);
      setExportNote(`${res.fileName} — ${partialMsg}`);
      if (res.completeness === "partial") {
        toast.warning(lang === "ar" ? "تم تنزيل تصدير جزئي؛ لا تستعد البيانات منه دون تحقق." :
          "Export partiel téléchargé ; ne pas réinitialiser l’application sur cette seule archive.");
      } else {
        toast.success(lang === "ar" ? `تم تنزيل الملف (${res.fileName})` : `Export téléchargé (${res.fileName})`);
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : lang === "ar"
            ? "فشل تصدير النسخة الاحتياطية"
            : "Échec de l'export de sauvegarde"
      );
    } finally {
      setExportBusy(false);
    }
  };

  const doReset = async () => {
    setResetting(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess?.session?.access_token;
      if (!token) {
        toast.error("Session expirée. Reconnectez-vous.");
        setResetting(false);
        return;
      }
      const res = await resetFarmData();
      if (!res?.ok) {
        toast.error(res?.error || "Échec de la réinitialisation");
        setResetting(false);
        return;
      }
      try {
        localStorage.removeItem("doula-modules");
        localStorage.removeItem("doula-anomalies");
        localStorage.removeItem("doula-alerts");
        localStorage.removeItem("doula-ops");
        localStorage.removeItem("doula-reminders");
        
        const { resetAllConsumedQuantities } = await import("@/lib/suppliers-store");
        resetAllConsumedQuantities();
        await queryClient.invalidateQueries();
      } catch {}
      toast.success("Application réinitialisée");
      setTimeout(() => window.location.reload(), 700);
    } catch (e: any) {
      const msg = e instanceof Response ? `Erreur serveur (${e.status})` : e?.message;
      toast.error(msg || "Échec de la réinitialisation");
      setResetting(false);
    }
  };

  useEffect(() => {
    if (!loading && !session) navigate({ to: "/login" });
  }, [loading, session, navigate]);

  function onPickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) {
      toast.error("Image trop volumineuse (max 2 Mo)");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setBgImage(reader.result as string);
      setBgColor("");
    };
    reader.readAsDataURL(f);
  }

  function onValidate() {
    saveConfig({ role, lang, bgColor, bgImage, configured: true });
    switchRole(role);
    toast.success("Configuration enregistrée");
    navigate({ to: "/" });
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-background to-muted px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate({ to: "/" })}
            className="inline-flex items-center gap-1.5 rounded-xl border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted transition cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Retour</span>
          </button>
          <div className="flex rounded-lg border bg-muted p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setLang("fr");
                saveConfig({ lang: "fr" });
              }}
              className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${lang === "fr" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"}`}
            >
              FR
            </button>
            <button
              type="button"
              onClick={() => {
                setLang("ar");
                saveConfig({ lang: "ar" });
              }}
              className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${lang === "ar" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"}`}
            >
              AR
            </button>
          </div>
        </div>

        <header className="text-center space-y-1">
          <div className="mx-auto h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
            <SettingsIcon className="h-6 w-6 text-primary" />
          </div>
          <h1 className="text-xl font-bold">Configuration</h1>
          <p className="text-sm text-muted-foreground">Choisissez votre profil, la langue et l&apos;arrière-plan de l&apos;application.</p>
        </header>

        <Card className="p-5 space-y-3">
          <h2 className="font-semibold flex items-center gap-2">
            <Languages className="h-4 w-4 text-primary" />
            <span>Langue de l&apos;interface</span>
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {([
              { v: "fr" as const, label: "Français (FR)" },
              { v: "ar" as const, label: "العربية (AR)" },
            ]).map((item) => (
              <button
                key={item.v}
                type="button"
                onClick={() => {
                  setLang(item.v);
                  saveConfig({ lang: item.v });
                }}
                className={`rounded-xl border-2 px-4 py-2.5 text-xs font-bold transition cursor-pointer ${
                  lang === item.v
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border hover:border-primary/40 text-muted-foreground"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="font-semibold">Type d'utilisateur</h2>
          <div className="grid grid-cols-3 gap-3">
            {(
              [
                { v: "admin" as const, label: "Administrateur", icon: Shield },
                { v: "executant" as const, label: "Exécutant", icon: HardHat },
                { v: "ingenieur" as const, label: "Ingénieur", icon: FlaskConical },
              ]
            ).map(({ v, label, icon: Icon }) => (
              <button
                key={v}
                type="button"
                onClick={() => setRole(v)}
                className={`flex flex-col items-center gap-2 rounded-lg border-2 p-4 transition-colors ${
                  role === v
                    ? "border-primary bg-primary/5"
                    : "border-border hover:border-primary/50"
                }`}
              >
                <Icon className={`h-7 w-7 ${role === v ? "text-primary" : "text-muted-foreground"}`} />
                <span className="text-xs font-medium">{label}</span>
              </button>
            ))}
          </div>
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="font-semibold">Arrière-plan</h2>
          <div>
            <Label className="text-sm">Couleur</Label>
            <div className="mt-2 flex flex-wrap gap-2">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c.value || "none"}
                  type="button"
                  onClick={() => {
                    setBgColor(c.value);
                    setBgImage("");
                  }}
                  className={`h-9 min-w-9 rounded-full border-2 px-3 text-xs font-medium ${
                    bgColor === c.value && !bgImage ? "border-primary" : "border-border"
                  }`}
                  style={{ background: c.value || "transparent" }}
                  title={c.name}
                >
                  {!c.value && "Aucun"}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bgImage" className="text-sm flex items-center gap-1.5">
              <ImageIcon className="h-4 w-4" /> Photo (optionnel)
            </Label>
            <Input id="bgImage" type="file" accept="image/*" onChange={onPickImage} />
            {bgImage && (
              <div className="mt-2 h-24 w-full rounded-md border bg-cover bg-center" style={{ backgroundImage: `url(${bgImage})` }} />
            )}
          </div>
        </Card>

        <CriticalNotificationsCard />

        <Button className="w-full" size="lg" onClick={onValidate}>
          Valider et continuer
        </Button>

        <Card className="p-5 space-y-3">
          <h2 className="font-semibold">
            {lang === "ar" ? "حفظ / تصدير البيانات" : "Sauvegarder / Exporter"}
          </h2>
          <p className="text-xs text-muted-foreground">
            {lang === "ar"
              ? "تنزيل ملف JSON خاص بـ Doula Agro فقط مع بصمة SHA-256. لا يتضمن الرموز السرية أو التطبيقات الأخرى. البيانات المرئية للحساب فقط؛ لا يشمل الصور ولم يتم التحقق من الاستعادة. لا تحذف أو تعيد ضبط التطبيق بناءً على هذا الملف وحده."
              : "Archive JSON privée et horodatée, limitée à Doula Agro (SHA-256, lecture seule). Les autres applications et secrets sont exclus. Seules les lignes visibles par votre session sont vérifiées ; les photos et la restauration complète ne le sont pas. Ne réinitialisez pas sur la seule foi de ce fichier."}
          </p>
          <Button
            type="button"
            variant="outline"
            className="w-full gap-2"
            disabled={exportBusy}
            onClick={onExportBackup}
          >
            <Download className="h-4 w-4" />
            {exportBusy
              ? lang === "ar"
                ? "جاري تحضير التصدير…"
                : "Préparation de l'export…"
              : lang === "ar"
                ? "حفظ / تصدير (JSON)"
                : "Sauvegarder / Exporter (JSON)"}
          </Button>
          {exportNote && (
            <div aria-live="polite">
              <p className="text-xs text-muted-foreground break-all">{exportNote}</p>
              {exportWarnings.length > 0 && (
                <details className="text-xs text-amber-800 mt-2">
                  <summary className="cursor-pointer font-semibold">
                    {lang === "ar" ? "تفاصيل التصدير الجزئي" : "Détails de cet export partiel"}
                  </summary>
                  <ul className="list-disc pl-4 mt-1 space-y-1">
                    {exportWarnings.map((message, i) => <li key={i}>{message}</li>)}
                  </ul>
                </details>
              )}
            </div>
          )}
        </Card>

        {isAdmin && (
          <Card className="p-5 space-y-3 border-destructive/40">
            <h2 className="font-semibold text-destructive">Zone admin</h2>
            <p className="text-xs text-muted-foreground">
              Réinitialise toute l'application : programmes (plan, pulvérisation, phytosanitaire, irrigation), anomalies et recommandations envoyées par l'ingénieur et les exécutants.
            </p>
            <button
              type="button"
              onClick={() => {
                setConfirmText("");
                setResetOpen(true);
              }}
              className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-destructive/60 bg-destructive/15 p-4 text-destructive active:scale-95"
            >
              <RotateCcw className="h-5 w-5" />
              <span className="font-semibold text-left">
                Réinitialiser l'application
                <span className="block text-xs font-normal opacity-80">
                  Supprime programmes, anomalies et recommandations
                </span>
              </span>
            </button>
          </Card>
        )}
      </div>

      <Dialog open={resetOpen} onOpenChange={(o) => !resetting && setResetOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Réinitialiser l'application</DialogTitle>
            <DialogDescription>
              Cette action supprime définitivement tous les programmes, anomalies et recommandations. Tapez <strong>OK</strong> pour confirmer.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="OK"
            disabled={resetting}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetOpen(false)} disabled={resetting}>
              Annuler
            </Button>
            <Button
              variant="destructive"
              disabled={confirmText.trim().toUpperCase() !== "OK" || resetting}
              onClick={doReset}
            >
              {resetting ? "Réinitialisation…" : "Réinitialiser"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}

export default ConfigPage;
