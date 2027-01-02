/** Presentation only. No network call, retry, credential or session mutation. */
export const LOGIN_NETWORK_FR =
  "Serveur de connexion inaccessible. Réessayez avec le Wi-Fi ou les données mobiles (4G). Ne supprimez pas les données de l'application et ne réinitialisez pas votre mot de passe pour cette erreur.";
export const LOGIN_NETWORK_AR =
  "تعذّر الوصول إلى خادم تسجيل الدخول. أعد المحاولة عبر الواي فاي أو بيانات الهاتف (4G). لا تمسح بيانات التطبيق ولا تعِد تعيين كلمة المرور بسبب هذا الخطأ.";

type ErrorLike = { name?: unknown; message?: unknown; code?: unknown; status?: unknown };

export function isLoginTransportFailure(error: unknown): boolean {
  const value: ErrorLike = typeof error === "string"
    ? { message: error }
    : error && typeof error === "object" ? error as ErrorLike : {};
  const message = typeof value.message === "string" ? value.message.toLowerCase() : "";
  const code = typeof value.code === "string" ? value.code.toLowerCase() : "";
  const name = typeof value.name === "string" ? value.name.toLowerCase() : "";
  // A confirmed credential refusal is not in itself a transport error.
  if (code === "invalid_credentials" || /invalid login credentials|invalid password/.test(message)) return false;
  return name === "authretryablefetcherror" ||
    value.status === 0 || value.status === 502 || value.status === 503 || value.status === 504 ||
    /^(network_error|network_timeout|request_timeout|fetch_error)$/.test(code) ||
    /failed to fetch|fetch failed|network request failed|networkerror|network error|load failed|net::err_|internet connection appears to be offline|connection timed out|request timed out/.test(message);
}

/** Avatar → bundled logo → text. A source which failed is never retried automatically. */
export function loginLogoSource(avatar: string | null, logo: string, failed: readonly string[]): string | null {
  if (avatar && !failed.includes(avatar)) return avatar;
  return failed.includes(logo) ? null : logo;
}
