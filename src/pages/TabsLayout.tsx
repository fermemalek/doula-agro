import { Outlet } from "@/lib/router-compat";
import { Navigate } from "react-router-dom";
import { useEffect } from "react";
import { BottomTabs } from "@/components/home/BottomTabs";
import { useRole } from "@/lib/role";
import { useConfig } from "@/lib/config-store";
import { OfflineBadge } from "@/components/offline/OfflineBadge";
import { PendingBanner } from "@/components/offline/PendingBanner";

declare const __APP_VERSION__: string;
declare const __APP_GIT_HASH__: string;
declare const __APP_BUILD_DATE__: string;

const APP_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "1.0.0";
const APP_GIT_HASH = typeof __APP_GIT_HASH__ !== "undefined" ? __APP_GIT_HASH__ : "dev";
const APP_BUILD_DATE = typeof __APP_BUILD_DATE__ !== "undefined" ? __APP_BUILD_DATE__ : "";

function formatBuildDate(iso: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function TabsLayout() {
  const { session, loading } = useRole();
  const cfg = useConfig();
  const isAr = cfg.lang === "ar";

  useEffect(() => {
    document.documentElement.dir = isAr ? "rtl" : "ltr";
    document.documentElement.lang = isAr ? "ar" : "fr";
  }, [isAr]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <p className="text-sm text-muted-foreground">Chargement…</p>
      </div>
    );
  }
  if (!session) {
    return <Navigate to="/login" replace />;
  }

  const bgStyle: React.CSSProperties = cfg.bgImage
    ? { backgroundImage: `url(${cfg.bgImage})`, backgroundSize: "cover", backgroundPosition: "center", backgroundAttachment: "fixed" }
    : cfg.bgColor
      ? { background: cfg.bgColor }
      : {};

  return (
    <div className="min-h-screen pb-[calc(5rem+env(safe-area-inset-bottom))]" dir={isAr ? "rtl" : "ltr"} style={Object.keys(bgStyle).length ? bgStyle : undefined}>
      <div className={cfg.bgImage ? "min-h-screen bg-background/70 backdrop-blur-[2px]" : "min-h-screen"}>
        <div className="sticky top-0 z-40 flex items-center justify-end gap-2 px-3 py-1 pt-[max(0.25rem,env(safe-area-inset-top))] bg-background/80 backdrop-blur-sm">
          <span
            className="inline-flex items-center rounded-full border border-border/60 bg-muted/60 px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground select-all"
            title={`Doula Agro v${APP_VERSION} · Commit ${APP_GIT_HASH}${APP_BUILD_DATE ? ` · Build ${formatBuildDate(APP_BUILD_DATE)}` : ""}`}
          >
            v{APP_VERSION} · {APP_GIT_HASH}
          </span>
          <OfflineBadge />
        </div>
        <div className="px-3 pt-2">
          <PendingBanner />
        </div>
        <Outlet />
        <BottomTabs />
      </div>
    </div>
  );
}

export default TabsLayout;
