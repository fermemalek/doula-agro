import { useEffect, useState } from "react";
import { useRole } from "@/lib/role";
import { useNetworkStatus } from "@/lib/offline/network";
import OfflineConsultation, { useWarmConsultationCopy } from "@/components/offline/OfflineConsultation";
import { Routes, Route, Navigate, Link, useLocation } from "react-router-dom";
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

export default function App() {
  const online = useNetworkStatus() === "online";
  const { session } = useRole();
  const { pathname } = useLocation();
  // Do not resume operational routes solely because the network indicator flips.
  const [offlineView, setOfflineView] = useState(!online);
  useEffect(() => { if (!online) setOfflineView(true); }, [online]);
  const consultation = !online || offlineView || pathname === "/hors-connexion";
  useWarmConsultationCopy(session, online && !consultation);
  if (consultation) return <OfflineConsultation onReturn={() => setOfflineView(false)} />;
  return (
    <>
      <ScrollToTop />
      <NativeNotificationsBridge />
      <div className="px-2 py-1 text-right text-xs"><Link className="underline" to="/hors-connexion">Consultation hors connexion</Link></div>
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
