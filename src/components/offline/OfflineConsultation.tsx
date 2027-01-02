import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useNetworkStatus } from "@/lib/offline/network";
import { isVaultTestEnabled, isVaultRealTestEnabled } from "@/lib/offline/vault-mode";
import { readRealTestVaultSnapshot } from "@/lib/offline/vault-real-test-provider";
import { useRole } from "@/lib/role";
import { createOfflineCopyReader, createTemporaryAuthClient, IS_ISOLATED_TEST_MODE, offlineAuthStorageKey } from "@/integrations/supabase/client";
import { captureConsultationCopy, readConsultationCopy, clearConsultationCopy, lockConsultationCopy, unlockConsultationCopy, hasEnrolledCopy, OFFLINE_COPY_EVENT, OFFLINE_FARM_ID, invalidateForCurrentAccount } from "@/lib/offline/consultation-copy";

export function OfflineEnrollment(){
 const {session,role}=useRole();const online=useNetworkStatus()==='online';
 const [open,setOpen]=useState(false),[pass,setPass]=useState(''),[repeat,setRepeat]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 useEffect(()=>{setPass('');setRepeat('');setOpen(false);lockConsultationCopy();return()=>{lockConsultationCopy();};},[session?.user.id,role,online]);
 if(!isVaultTestEnabled()||IS_ISOLATED_TEST_MODE||!online||!session||!role)return null;
 async function activate(){
  if(!session?.expires_at||!role||pass!==repeat||pass.length<14||busy||!navigator.onLine){setStatus('Les deux phrases doivent correspondre (14 caractères minimum).');return;}
  const secret=pass;setPass('');setRepeat('');setBusy(true);setStatus('Vérification en ligne…');
  const identity={uid:session.user.id,token:session.access_token,expiresAt:session.expires_at*1000,role};
  const ok=await captureConsultationCopy(offlineAuthStorageKey(),identity,secret,async id=>{
   const verifier=createTemporaryAuthClient();if(!verifier)return null;
   const user=await verifier.auth.getUser(id.token);if(user.error||user.data.user?.id!==id.uid)return null;
   if(isVaultRealTestEnabled())return navigator.onLine?await readRealTestVaultSnapshot(id):null;
   const client=createOfflineCopyReader(id.token);if(!client)return null;
   const roles=await client.from('user_roles').select('role').eq('user_id',id.uid);if(roles.error)return null;
   const parcels=await client.from('parcels').select('id,farm_id,name,type,status,rows_count,trees_per_row').eq('farm_id',OFFLINE_FARM_ID).order('position');if(parcels.error||!navigator.onLine)return null;
   return {uid:id.uid,roles:roles.data.map(r=>r.role),parcels:parcels.data};
  });
  setBusy(false);setStatus(ok?'Copie chiffrée préparée pour 24 heures maximum.':'Impossible de vérifier ou préparer la copie.');if(ok)setOpen(false);
 }
 return <div className="px-3 text-xs"><button type="button" className="underline" onClick={()=>setOpen(!open)}>Préparer une copie chiffrée hors connexion</button>
 {open&&<section className="border rounded p-3 space-y-2"><p>Expérimentation TEST, valable 24 h maximum. Parcelles en lecture seule. Choisissez une phrase secrète distincte du mot de passe du compte (six mots aléatoires recommandés).</p>
 <label className="block">Phrase secrète locale<input type="password" autoComplete="new-password" value={pass} onChange={e=>setPass(e.target.value)} className="block border" /></label>
 <label className="block">Confirmer la phrase secrète locale<input type="password" autoComplete="new-password" value={repeat} onChange={e=>setRepeat(e.target.value)} className="block border" /></label>
 <button type="button" disabled={busy} onClick={()=>void activate()}>Activer la copie locale chiffrée</button></section>}
 {status&&<p role="status">{status}</p>}</div>;
}

export default function OfflineConsultation({onReturn}:{onReturn:()=>void}){
 const online=useNetworkStatus()==='online';
 const [copy,setCopy]=useState<ReturnType<typeof readConsultationCopy>>(null),[has,setHas]=useState(false),[pass,setPass]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{
  const read=()=>{setHas(isVaultTestEnabled()&&!IS_ISOLATED_TEST_MODE&&hasEnrolledCopy());setCopy(!isVaultTestEnabled()||IS_ISOLATED_TEST_MODE?null:readConsultationCopy(offlineAuthStorageKey(),!navigator.onLine));};
  const lock=()=>{lockConsultationCopy();setPass('');setCopy(null);};
  const handleStorage=()=>{lock();void invalidateForCurrentAccount(offlineAuthStorageKey()).then(read);};
  const focus=()=>{lock();read();};
  const visibility=()=>{if(document.visibilityState!=='visible')lock();};
  if(online)lock();read();const timer=window.setInterval(read,1000);
  window.addEventListener('storage',handleStorage);window.addEventListener(OFFLINE_COPY_EVENT,read);window.addEventListener('online',lock);window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visibility);
  return()=>{clearInterval(timer);window.removeEventListener('storage',handleStorage);window.removeEventListener(OFFLINE_COPY_EVENT,read);window.removeEventListener('online',lock);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visibility);lockConsultationCopy();};
 },[online]);
 async function unlock(){const secret=pass;setPass('');setBusy(true);const ok=await unlockConsultationCopy(offlineAuthStorageKey(),!navigator.onLine,secret);setBusy(false);setMessage(ok?'': 'Phrase secrète incorrecte ou copie inaccessible, expirée ou non autorisée.');setCopy(readConsultationCopy(offlineAuthStorageKey(),!navigator.onLine));setHas(hasEnrolledCopy());}
 return <main lang="fr" dir="ltr" className="mx-auto max-w-2xl p-5 space-y-4">
 {online&&<Link to="/login" onClick={()=>{lockConsultationCopy();onReturn();}} className="underline">Retour à la connexion</Link>}
 <h1 className="text-2xl font-bold">Doula Agro — hors connexion</h1><p role="status">Consultation locale en lecture seule. Aucune opération, modification ou validation disponible.</p>{isVaultTestEnabled()&&<p>Mode TEST : les opérations en attente ne sont pas synchronisées ni supprimées.</p>}
 {!has?<p>Aucune copie locale autorisée. Connectez-vous à Internet pour préparer une copie chiffrée.</p>:<button type="button" onClick={()=>{const ok=clearConsultationCopy();setCopy(null);setPass('');setHas(hasEnrolledCopy());setMessage(ok?'Copie effacée.':'Effacement local non confirmé.');}}>Effacer seulement la copie locale de consultation</button>}
 {has&&!copy&&!online&&<div><label>Phrase secrète locale<input type="password" autoComplete="off" value={pass} onChange={e=>setPass(e.target.value)} /></label><button disabled={busy} type="button" onClick={()=>void unlock()}>Déverrouiller la copie locale</button></div>}
 {online&&<p>Copie verrouillée dès le retour du réseau. Elle est invalidée lorsque le serveur répond. Revenez à la connexion pour vérifier le compte.</p>}
 {message&&<p role="status">{message}</p>}
 {copy&&!online&&<section><button type="button" onClick={()=>{lockConsultationCopy();setCopy(null);}}>Verrouiller la copie locale</button><p>Copie enregistrée le {new Date(copy.savedAt).toLocaleString('fr-FR')}.</p><p>Valable selon l’horloge de cet appareil au plus tard jusqu'au {new Date(copy.validUntil).toLocaleString('fr-FR')} ; données non actualisées.</p><h2>Parcelles enregistrées</h2>{copy.rows.length===0?<p>Aucune parcelle enregistrée.</p>:<ul>{copy.rows.map(p=><li key={p.id}><strong>{p.name}</strong><p>{p.type} — {p.status}</p><p>Lignes enregistrées : {p.rows_count} ; arbres par ligne enregistrés : {p.trees_per_row}</p></li>)}</ul>}</section>}
 </main>;
}
