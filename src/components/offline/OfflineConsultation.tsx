import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useNetworkStatus } from "@/lib/offline/network";
import { isAuthSessionMissingError, type Session } from "@supabase/supabase-js";
import { createOfflineCopyReader, createTemporaryAuthClient, IS_ISOLATED_TEST_MODE, offlineAuthStorageKey } from "@/integrations/supabase/client";
import { captureConsultationCopy, readConsultationCopy, clearConsultationCopy, OFFLINE_COPY_EVENT, OFFLINE_FARM_ID } from "@/lib/offline/consultation-copy";

export function useWarmConsultationCopy(session: Session | null, online: boolean) {
  const uid = session?.user.id;
  const token = session?.access_token;
  const expires = session?.expires_at;
  useEffect(() => {
    if (IS_ISOLATED_TEST_MODE || !online || !uid || !token || !expires) return;
    void captureConsultationCopy(offlineAuthStorageKey(), { uid, token, expiresAt: expires * 1000 }, async identity => {
      const client = createOfflineCopyReader(identity.token);
      const verifier = createTemporaryAuthClient();
      if (!client || !verifier) return null;
      // A rejected old token must never remove the newer primary SDK session.
      const {data, error} = await verifier.auth.getUser(identity.token);
      if (error) {
        // Only a confirmed rejection invalidates the copy; transport failures do not.
        if (isAuthSessionMissingError(error) || error.status === 401 || error.status === 403) return null;
        throw error;
      }
      if (!data.user || data.user.id !== identity.uid) return null;
      const roles = await client.from("user_roles").select("role").eq("user_id", identity.uid);
      if (roles.error) {
        if (roles.status === 401 || roles.status === 403) return null;
        throw roles.error;
      }
      const parcels = await client.from("parcels").select("id,farm_id,name,type,status,rows_count,trees_per_row")
        .eq("farm_id", OFFLINE_FARM_ID).order("position");
      if (parcels.error) {
        if (parcels.status === 401 || parcels.status === 403) return null;
        throw parcels.error;
      }
      return { uid: identity.uid, roles: roles.data.map(r => r.role), parcels: parcels.data };
    });
  }, [uid, token, expires, online]);
}

export default function OfflineConsultation({ onReturn }: { onReturn: () => void }) {
  const online = useNetworkStatus() === "online";
  const [copy, setCopy] = useState<Awaited<ReturnType<typeof readConsultationCopy>>>(null);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    let disposed = false;
    let seq = 0;
    const update = async () => {
      const current = ++seq;
      const loaded = IS_ISOLATED_TEST_MODE ? null : await readConsultationCopy(offlineAuthStorageKey());
      if (!disposed && current === seq) { setCopy(loaded); setChecking(false); }
    };
    void update();
    const invalidate = () => { setCopy(null); void update(); };
    const timer = window.setInterval(update, 1000);
    window.addEventListener("storage", invalidate);
    window.addEventListener(OFFLINE_COPY_EVENT, invalidate);
    window.addEventListener("focus", invalidate);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("storage", invalidate);
      window.removeEventListener(OFFLINE_COPY_EVENT, invalidate);
      window.removeEventListener("focus", invalidate);
    };
  }, []);
  return <main lang="fr" dir="ltr" className="mx-auto max-w-2xl p-5 space-y-4">
    {online && <Link to="/login" onClick={onReturn} className="underline">Retour à la connexion</Link>}
    <h1 className="text-2xl font-bold">Doula Agro — hors connexion</h1>
    <p role="status">Consultation locale en lecture seule. Aucune opération, modification ou validation disponible.</p>
    {checking ? <p>Vérification de la copie locale…</p>
      : !copy ? <p>Aucune copie locale autorisée et encore valide pour ce compte. Connectez-vous à Internet pour vérifier votre compte et préparer la consultation.</p>
      : <section>
          <p>Copie enregistrée le {new Date(copy.savedAt).toLocaleString("fr-FR")}.</p>
          <p>Valable au plus tard jusqu'au {new Date(copy.validUntil).toLocaleString("fr-FR")} ; données non actualisées.</p>
          <button type="button" className="underline" onClick={() => clearConsultationCopy()}>Effacer seulement la copie locale de consultation</button>
          <h2 className="text-xl font-semibold my-3">Parcelles enregistrées</h2>
          {copy.parcels.length === 0 ? <p>Aucune parcelle enregistrée.</p> :
          <ul className="space-y-2">{copy.parcels.map(p =>
            <li key={p.id} className="rounded border p-3">
              <strong>{p.name}</strong><p>{p.type} — {p.status}</p>
              <p>Lignes enregistrées : {p.rows_count} ; arbres par ligne enregistrés : {p.trees_per_row}</p>
            </li>
          )}</ul>}
        </section>}
  </main>;
}
