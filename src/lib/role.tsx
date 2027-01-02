import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, IS_ISOLATED_TEST_MODE } from "@/integrations/supabase/client";
import { saveConfig } from "@/lib/config-store";
import { isVaultTestEnabled } from "@/lib/offline/vault-mode";
import { clearConsultationCopy, clearCopyForDifferentUser, lockConsultationCopy } from "@/lib/offline/consultation-copy";

const ISOLATED_SESSION_KEY = "doula_isolated_test_session_v1";

export type IsolatedTestAccountKey = "ingenieur_test" | "admin_test" | "executant_test";

export const ISOLATED_TEST_ACCOUNTS: Record<
  IsolatedTestAccountKey,
  { id: string; email: string; fullName: string; role: Role; labelFr: string; labelAr: string }
> = {
  ingenieur_test: {
    id: "00000000-0000-4000-8000-000000000002",
    email: "zeinab.test@isolated.invalid",
    fullName: "Zeinab Test (Ingénieur Fictif)",
    role: "ingenieur",
    labelFr: "Ingénieur Test (Zeinab fictive — AR)",
    labelAr: "مهندسة اختبارية (زينب افتراضية — AR)",
  },
  admin_test: {
    id: "00000000-0000-4000-8000-000000000001",
    email: "admin.test@isolated.invalid",
    fullName: "Admin Test (Fictif)",
    role: "admin",
    labelFr: "Administrateur Test (Fictif — FR)",
    labelAr: "مدير اختباري (افتراضي — FR)",
  },
  executant_test: {
    id: "00000000-0000-4000-8000-000000000003",
    email: "executant.test@isolated.invalid",
    fullName: "Exécutant Test (Fictif)",
    role: "executant",
    labelFr: "Exécutant Test (Fictif — FR)",
    labelAr: "منفذ اختباري (افتراضي — FR)",
  },
};

function buildSyntheticSession(accountKey: IsolatedTestAccountKey): Session {
  const acc = ISOLATED_TEST_ACCOUNTS[accountKey];
  return {
    access_token: `isolated-test-token-${accountKey}`,
    refresh_token: `isolated-test-refresh-${accountKey}`,
    expires_in: 86400,
    token_type: "bearer",
    user: {
      id: acc.id,
      email: acc.email,
      aud: "authenticated",
      role: "authenticated",
      app_metadata: { provider: "isolated_test" },
      user_metadata: { full_name: acc.fullName, isolated_test: true },
      created_at: "2026-12-09T00:00:00Z",
    },
  } as unknown as Session;
}

export function signInIsolatedTestAccount(accountKey: IsolatedTestAccountKey): boolean {
  if (!IS_ISOLATED_TEST_MODE || typeof window === "undefined") return false;
  const acc = ISOLATED_TEST_ACCOUNTS[accountKey];
  if (!acc) return false;
  clearCachedRoles();
  sessionStorage.setItem(ISOLATED_SESSION_KEY, accountKey);
  sessionStorage.setItem("doula-session-active", "1");
  writeCachedRole(acc.id, acc.role);
  applyDefaultLangForRole(acc.role);
  window.dispatchEvent(new CustomEvent("doula:isolated-auth-change", { detail: accountKey }));
  return true;
}

export type Role = "admin" | "executant" | "ingenieur";

interface AuthCtx {
  session: Session | null;
  userId: string | null;
  role: Role | null;
  realRole: Role | null;
  canSwitchRole: boolean;
  loading: boolean;
  isAdmin: boolean;
  isIngenieur: boolean;
  switchRole: (newRole: Role) => void;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

const ROLE_CACHE_PREFIX = "doula-role:";
const ACTIVE_ROLE_KEY = "doula-active-role";
const LAST_USER_KEY = "doula-last-uid";

export function getDefaultLangForRole(r: Role): "ar" | "fr" {
  return r === "ingenieur" ? "ar" : "fr";
}

export function applyDefaultLangForRole(r: Role) {
  const targetLang = getDefaultLangForRole(r);
  saveConfig({ lang: targetLang, role: r, configured: true });
  if (typeof document !== "undefined") {
    document.documentElement.dir = targetLang === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = targetLang;
  }
}

export function isZeinabAccount(user?: { email?: string | null; user_metadata?: Record<string, any> } | null): boolean {
  const email = (user?.email || "").trim().toLowerCase();
  const fullName = String(user?.user_metadata?.full_name || "").trim().toLowerCase();
  const combined = `${email} ${fullName}`;
  return combined.includes("zeinab");
}

export function resolveAccountRealRole(
  user?: { email?: string | null; user_metadata?: Record<string, any> } | null,
  dbRoles?: Role[],
): Role {
  // Le compte Zeinab est toujours Ingénieur par défaut à la connexion (langue AR),
  // même si un test RoleSwitcher précédent a écrit une ligne "admin" dans user_roles.
  if (isZeinabAccount(user)) {
    return "ingenieur";
  }
  const roles = dbRoles ?? [];
  if (roles.includes("admin")) return "admin";
  if (roles.includes("ingenieur")) return "ingenieur";
  if (roles.includes("executant")) return "executant";
  return inferFallbackRoleFromUser(user);
}

export function inferFallbackRoleFromUser(user?: { email?: string | null; user_metadata?: Record<string, any> } | null): Role {
  const email = (user?.email || "").trim().toLowerCase();
  const fullName = String(user?.user_metadata?.full_name || "").trim().toLowerCase();
  const combined = `${email} ${fullName}`;
  if (
    combined.includes("fermemalek") ||
    combined.includes("abderrahmane") ||
    combined.includes("abdelmalek") ||
    combined.includes("malekfilois")
  ) {
    return "admin";
  }
  if (
    combined.includes("zeinab") ||
    combined.includes("khadij") ||
    combined.includes("doujadz") ||
    combined.includes("ingenieur")
  ) {
    return "ingenieur";
  }
  return "executant";
}

function readCachedRole(uid?: string | null): Role | null {
  if (typeof window === "undefined") return null;
  try {
    const active = localStorage.getItem(ACTIVE_ROLE_KEY);
    if (active === "admin" || active === "executant" || active === "ingenieur") {
      return active;
    }
    if (uid) {
      const v = localStorage.getItem(ROLE_CACHE_PREFIX + uid);
      if (v === "admin" || v === "executant" || v === "ingenieur") return v;
    }
    const rawCfg = localStorage.getItem("doula-config");
    if (rawCfg) {
      const parsed = JSON.parse(rawCfg);
      if (parsed?.configured && (parsed.role === "admin" || parsed.role === "ingenieur" || parsed.role === "executant")) {
        return parsed.role;
      }
    }
  } catch { }
  return null;
}

function writeCachedRole(uid: string | null | undefined, role: Role) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(ACTIVE_ROLE_KEY, role);
    if (uid) {
      localStorage.setItem(ROLE_CACHE_PREFIX + uid, role);
      localStorage.setItem(LAST_USER_KEY, uid);
    }
    saveConfig({ role, configured: true });
  } catch { }
}

export function clearCachedRoles() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(ACTIVE_ROLE_KEY);
    localStorage.removeItem(LAST_USER_KEY);
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(ROLE_CACHE_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
    // Réinitialiser le flag configured afin que l'ancien rôle de doula-config ne persiste pas
    saveConfig({ configured: false });
  } catch { }
}

export function RoleProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<Role | null>(() => readCachedRole(null) ?? "executant");
  const [realRole, setRealRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (IS_ISOLATED_TEST_MODE) {
      const hydrateIsolated = () => {
        if (typeof window === "undefined") {
          setLoading(false);
          return;
        }
        const key = sessionStorage.getItem(ISOLATED_SESSION_KEY) as IsolatedTestAccountKey | null;
        if (key && ISOLATED_TEST_ACCOUNTS[key]) {
          const acc = ISOLATED_TEST_ACCOUNTS[key];
          setSession(buildSyntheticSession(key));
          setRealRole(acc.role);
          setRole(acc.role);
          writeCachedRole(acc.id, acc.role);
        } else {
          setSession(null);
          setRealRole(null);
          setRole(null);
        }
        setLoading(false);
      };
      hydrateIsolated();
      window.addEventListener("doula:isolated-auth-change", hydrateIsolated);
      return () => {
        window.removeEventListener("doula:isolated-auth-change", hydrateIsolated);
      };
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (isVaultTestEnabled()) {
        if (event === "SIGNED_OUT") { if (navigator.onLine) clearConsultationCopy(); else lockConsultationCopy(); }
        else if (s) void clearCopyForDifferentUser(s.user.id);
      }
      if ((event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") && s && typeof window !== "undefined") {
        sessionStorage.setItem("doula-session-active", "1");
      }

      if (!s) {
        setSession(null);
        setRole(null);
        setLoading(false);
      } else {
        const lastUid = typeof window !== "undefined" ? localStorage.getItem(LAST_USER_KEY) : null;
        const isFreshSignIn = event === "SIGNED_IN" && lastUid !== s.user.id;
        setSession(s);
        if (isFreshSignIn) {
          clearCachedRoles();
          const immediateRole = inferFallbackRoleFromUser(s.user);
          setRole(immediateRole);
          applyDefaultLangForRole(immediateRole);
          setLoading(false);
          setTimeout(() => fetchRole(s.user.id, { forceRefresh: true, applyDefaultLang: true, user: s.user }), 0);
        } else {
          const cached = readCachedRole(s.user.id);
          setRole(cached ?? inferFallbackRoleFromUser(s.user));
          setLoading(false);
          setTimeout(() => fetchRole(s.user.id, { forceRefresh: false, applyDefaultLang: false, user: s.user }), 0);
        }
      }
    });

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (data.session) {
          if (isVaultTestEnabled()) void clearCopyForDifferentUser(data.session.user.id);
          if (typeof window !== "undefined") {
            sessionStorage.setItem("doula-session-active", "1");
          }
          setSession(data.session);
          const cached = readCachedRole(data.session.user.id);
          setRole(cached ?? inferFallbackRoleFromUser(data.session.user));
          setLoading(false);
          fetchRole(data.session.user.id, { forceRefresh: false, applyDefaultLang: false, user: data.session.user });
        } else {
          setSession(null);
          setRole(null);
          setLoading(false);
        }
      })
      .catch(() => {
        setLoading(false);
      });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  async function fetchRole(
    uid: string,
    opts?: { forceRefresh?: boolean; applyDefaultLang?: boolean; user?: Session["user"] },
  ) {
    try {
      // 1. Si même session déjà active (pas un nouveau login), respecter le rôle choisi via RoleSwitcher
      if (!opts?.forceRefresh) {
        const cached = readCachedRole(uid);
        if (cached) {
          setRole(cached);
          return;
        }
      }

      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", uid);
      if (error) throw error;

      const roles = (data ?? []).map((d) => d.role as Role);
      const r = resolveAccountRealRole(opts?.user, roles);
      setRealRole(r);

      setRole(r);
      writeCachedRole(uid, r);
      if (opts?.applyDefaultLang) {
        applyDefaultLangForRole(r);
      }
    } catch (err: any) {
      console.error("[RoleProvider] fetchRole failed:", err);
      const inferred = inferFallbackRoleFromUser(opts?.user);
      setRealRole(inferred);
      const fallback = opts?.forceRefresh
        ? inferred
        : readCachedRole(uid) ?? inferred;
      setRole(fallback);
      if (opts?.applyDefaultLang) {
        applyDefaultLangForRole(fallback);
      }
    } finally {
      setLoading(false);
    }
  }

  const effectiveRealRole = realRole ?? (session?.user ? inferFallbackRoleFromUser(session.user) : null);
  const canSwitchRole = effectiveRealRole === "admin";

  const switchRole = (newRole: Role) => {
    // Sécurité : seul un vrai compte Administrateur peut prévisualiser un autre rôle
    if (!canSwitchRole) return;
    if (isVaultTestEnabled() && newRole !== role) clearConsultationCopy();
    setRole(newRole);
    writeCachedRole(session?.user?.id, newRole);
    // RoleSwitcher est un basculement temporaire de session : ne jamais écraser user_roles dans Supabase
  };

  const signOut = async () => {
    if (isVaultTestEnabled()) clearConsultationCopy();
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("doula-session-active");
      sessionStorage.removeItem(ISOLATED_SESSION_KEY);
    }
    if (!IS_ISOLATED_TEST_MODE) {
      try {
        await supabase.auth.signOut();
      } catch { }
    }
    clearCachedRoles();
    setSession(null);
    setRole(null);
    setRealRole(null);
  };

  const isAdmin = canSwitchRole && role === "admin";
  const isIngenieur = role === "ingenieur";

  return (
    <Ctx.Provider
      value={{
        session,
        userId: session?.user.id ?? null,
        role,
        realRole: effectiveRealRole,
        canSwitchRole,
        loading,
        isAdmin,
        isIngenieur,
        switchRole,
        signOut,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useRole() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useRole must be used within RoleProvider");
  return c;
}