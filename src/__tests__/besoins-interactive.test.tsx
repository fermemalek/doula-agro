// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { BesoinsModule } from "../components/modules/BesoinsModule";
import type { Parcel } from "../data/parcels";

vi.mock("@/lib/modules-store", () => ({
  useModuleRecords: () => [],
}));

vi.mock("@/lib/i18n", () => ({
  useTranslation: () => ({ lang: "fr", t: (k: string) => k }),
}));

vi.mock("@/lib/router-compat", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) =>
    React.createElement("a", { href: to }, children),
}));

const SYNTH_PARCEL: Parcel = {
  id: "p3",
  name: "Parcelle Interactive Synthétique P3",
  type: "olivier",
  color: "#16a34a",
  icon: "olive",
  info: { surface: "3.0 ha", arbres: "450" },
} as unknown as Parcel;

describe("Interaction réelle BesoinsModule (sans injection JSON préalable)", () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
  });

  it("saisit A=100, ajoute eau/sol/fertilisant [50,70] via les contrôles UI -> affiche [30, 50] kg/ha, persiste après rechargement, isole les secteurs", () => {
    const { unmount } = render(
      React.createElement(BesoinsModule, { parcel: SYNTH_PARCEL, canEdit: true, onNavigate: () => {} })
    );

    // 1. Saisie du profil et besoin A=100 via les contrôles UI
    fireEvent.change(screen.getByLabelText("Surface validée"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Arbres vivants"), { target: { value: "450" } });
    fireEvent.change(screen.getByLabelText("Rendement cible"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("Besoin brut"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Preuve unité"), { target: { value: "RELEVE-UI-2027" } });
    fireEvent.click(screen.getByText(/Unité et source qualifiées/));

    // 2. Contrôles explicites mode d'irrigation, méthode pH et dates labo
    fireEvent.change(screen.getByLabelText("Mode d'irrigation"), { target: { value: "goutte_a_goutte" } });
    fireEvent.change(screen.getByLabelText("Méthode pH sol"), { target: { value: "1:1_eau" } });
    fireEvent.change(screen.getByLabelText("Date réception labo sol"), { target: { value: "2026-02-10" } });
    fireEvent.change(screen.getByLabelText("Date libération labo sol"), { target: { value: "2026-02-14" } });

    // 3. Ajout des 3 contributions Livre B via le formulaire interactif (10-15 + 15-20 + 25-35 = [50, 70])
    const addContrib = (source: string, low: string, high: string, proof: string) => {
      fireEvent.change(screen.getByLabelText("Source Livre B"), { target: { value: source } });
      fireEvent.change(screen.getByLabelText("Assimilable min"), { target: { value: low } });
      fireEvent.change(screen.getByLabelText("Assimilable max"), { target: { value: high } });
      fireEvent.change(screen.getByLabelText("Preuve Livre B"), { target: { value: proof } });
      fireEvent.click(screen.getByText("Ajouter au registre Livre B"));
    };
    addContrib("eau", "10", "15", "LAB-E1");
    addContrib("sol", "15", "20", "LAB-S1");
    addContrib("fertilisant", "25", "35", "EXEC-F1");

    // 4. Enregistrement du brouillon local
    fireEvent.click(screen.getByText("Enregistrer le brouillon local"));
    expect(document.body.textContent).toContain("[30, 50] kg/ha");

    // 5. Rechargement complet du composant (unmount + remount) -> persistance vérifiée
    unmount();
    render(React.createElement(BesoinsModule, { parcel: SYNTH_PARCEL, canEdit: true, onNavigate: () => {} }));
    expect(document.body.textContent).toContain("[30, 50] kg/ha");

    // 6. Changement de secteur vers S2-Ferkani -> secteur vierge indépendant (pas d'écrasement de S1)
    fireEvent.change(screen.getByLabelText("Secteur homogène"), { target: { value: "S2-Ferkani" } });
    expect(document.body.textContent).not.toContain("[30, 50] kg/ha");
  });
});
