import { useEffect, useState } from "react";
import { isVaultTestEnabled, probeVaultFixtureReachability } from "@/lib/offline/vault-mode";
import { currentEnrollmentMarker, clearSameEnrollment, lockConsultationCopy } from "@/lib/offline/consultation-copy";
import { createVaultReconnectGuard } from "@/lib/offline/vault-reconnect";
import OfflineConsultation, { OfflineEnrollment } from "@/components/offline/OfflineConsultation";
import { useNetworkStatus } from "@/lib/offline/network";
import { Routes, Route, Navigate, useLocation, Link } from "react-router-dom";
import TabsLayout from "@/pages/TabsLayout";
import Home from "@/pages/Home";
import Parcelles from "@/pages/Parcelles";
import Irrigation from "@/pages/Irrigation";
import Fertilisation from "@/pages/Fertilisation";
import Programmes from "@/pages/Programmes";
import Recommandations from "@/pages/Recommandations";
import Tache from "@/pages/Tache";
import Profil from "@/pages/Profil";
import Anomalie from "@/pages/Anomalie";
import Anomalies from "@/pages/Anomalies";
import Historique from "@/pages/Historique";
import Maintenance from "@/pages/Maintenance";
import Rappels from "@/pages/Rappels";
import Parcelle from "@/pages/Parcelle";
import Login from "@/pages/Login";
import Configuration from "@/pages/Configuration";
import NotFound from "@/pages/NotFound";
import DonneesEnAttente from "@/pages/DonneesEnAttente";
import ManageUsers from "@/pages/ManageUsers";
import Meteo from "@/pages/Meteo";
import Rendement from "@/pages/Rendement";
import { NativeNotificationsBridge } from "@/components/notifications/NativeNotificationsBridge";

function ScrollToTop() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname, search]);
  return null;
}

function OrdinaryApp() {
  return (
    <>
      <ScrollToTop />
      <NativeNotificationsBridge />
      <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/configuration" element={<Configuration />} />
      <Route path="/parcelle/:id" element={<Parcelle />} />
      <Route element={<TabsLayout />}>
        <Route index element={<Home />} />
        <Route path="parcelles" element={<Parcelles />} />
        <Route path="irrigation" element={<Irrigation />} />
        <Route path="fertilisation" element={<Fertilisation />} />
        <Route path="programmes" element={<Programmes />} />
        <Route path="recommandations" element={<Recommandations />} />
        <Route path="tache" element={<Tache />} />
        <Route path="profil" element={<Profil />} />
        <Route path="anomalie" element={<Anomalie />} />
        <Route path="anomalies" element={<Anomalies />} />
        <Route path="historique" element={<Historique />} />
        <Route path="maintenance" element={<Maintenance />} />
        <Route path="rappels" element={<Rappels />} />
        <Route path="donnees-en-attente" element={<DonneesEnAttente />} />
        <Route path="utilisateurs" element={<ManageUsers />} />
        <Route path="meteo" element={<Meteo />} />
        <Route path="rendement" element={<Rendement />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
    </>
  );
}

/** Explicit synthetic fixture mode never mounts real business routes. */
function VaultTestApp(){
 const online=useNetworkStatus()==='online';const [offlineView,setOfflineView]=useState(!online);
 useEffect(()=>{
  const guard=createVaultReconnectGuard({lock:lockConsultationCopy,marker:currentEnrollmentMarker,purge:clearSameEnrollment,probe:probeVaultFixtureReachability});
  const onlineSignal=()=>{void guard.possibleOnline();};const offlineSignal=()=>guard.offline();
  window.addEventListener('online',onlineSignal);window.addEventListener('offline',offlineSignal);window.addEventListener('pagehide',offlineSignal);
  if(navigator.onLine)onlineSignal();else offlineSignal();
  return()=>{window.removeEventListener('online',onlineSignal);window.removeEventListener('offline',offlineSignal);window.removeEventListener('pagehide',offlineSignal);guard.dispose();};
 },[]);
 useEffect(()=>{if(!online)setOfflineView(true);},[online]);
 if(!online||offlineView)return <OfflineConsultation onReturn={()=>setOfflineView(false)} />;
 return <main lang="fr" dir="ltr" className="p-5"><h1>Doula Agro</h1><p>Mode TEST coffre, données fictives uniquement. Aucun écran métier ni opération en attente envoyée.</p><button type="button" onClick={()=>setOfflineView(true)}>Consultation hors connexion</button><OfflineEnrollment /></main>;
}
export default function App(){return isVaultTestEnabled()?<VaultTestApp/>:<OrdinaryApp/>;}
