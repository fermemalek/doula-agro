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

describe("Interaction réelle BesoinsModule — Recette par phase A40/B60 et agrégation annuelle (sans JSON)", () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
  });

  it("besoin annuel 100, phases OL1=40 / OL2=60 : OL1 [10,20]=>[20,30], annuel bloqué si OL2 incomplète, OL2 [40,50]=>[10,20], annuel [30,50], doublon rejeté, persistance & secteur", () => {
    const { unmount } = render(
      React.createElement(BesoinsModule, { parcel: SYNTH_PARCEL, canEdit: true, onNavigate: () => {} })
    );

    // 1. Saisie profil & besoin annuel 100
    fireEvent.change(screen.getByLabelText("Surface validée"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Arbres vivants"), { target: { value: "450" } });
    fireEvent.change(screen.getByLabelText("Rendement cible"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("Besoin brut"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Preuve unité"), { target: { value: "RELEVE-UI-2027" } });
    fireEvent.click(screen.getByText(/Unité et source qualifiées/));

    // 2. Fixer les besoins par phase : OL1 = 40, OL2 = 60
    fireEvent.change(screen.getByLabelText("Phase Livre B"), { target: { value: "OL1" } });
    fireEvent.change(screen.getByLabelText("Besoin de la phase"), { target: { value: "40" } });
    fireEvent.click(screen.getByText("Fixer"));

    fireEvent.change(screen.getByLabelText("Phase Livre B"), { target: { value: "OL2" } });
    fireEvent.change(screen.getByLabelText("Besoin de la phase"), { target: { value: "60" } });
    fireEvent.click(screen.getByText("Fixer"));

    for (const pZero of ["OL3", "OL4", "OL5"]) {
      fireEvent.change(screen.getByLabelText("Phase Livre B"), { target: { value: pZero } });
      fireEvent.change(screen.getByLabelText("Justification zéro Livre B"), { target: { value: "Phase hors campagne de test synthétique" } });
      fireEvent.change(screen.getByLabelText("Besoin de la phase"), { target: { value: "0" } });
      fireEvent.click(screen.getByText("Fixer"));
    }
    fireEvent.change(screen.getByLabelText("Justification zéro Livre B"), { target: { value: "" } });

    const addContrib = (phase: string, source: string, gross: string, low: string, high: string, proof: string, dateLot: string) => {
      fireEvent.change(screen.getByLabelText("Phase Livre B"), { target: { value: phase } });
      fireEvent.change(screen.getByLabelText("Source Livre B"), { target: { value: source } });
      fireEvent.change(screen.getByLabelText("Valeur brute Livre B"), { target: { value: gross } });
      fireEvent.change(screen.getByLabelText("Assimilable min"), { target: { value: low } });
      fireEvent.change(screen.getByLabelText("Assimilable max"), { target: { value: high } });
      fireEvent.change(screen.getByLabelText("Preuve Livre B"), { target: { value: proof } });
      fireEvent.change(screen.getByLabelText("Date ou lot Livre B"), { target: { value: dateLot } });
      const cb = screen.getByLabelText("Confirmation source Livre B") as HTMLInputElement;
      if (!cb.checked) fireEvent.click(cb);
      fireEvent.click(screen.getByText("Ajouter au registre Livre B"));
    };

    // 3. Phase A (OL1) : [2,4] + [3,6] + [5,10] = [10, 20] -> reste OL1 = [20, 30]
    addContrib("OL1", "eau", "5", "2", "4", "E-OL1", "2027-01-10");
    addContrib("OL1", "sol", "8", "3", "6", "S-OL1", "2027-01-12");
    addContrib("OL1", "fertilisant", "12", "5", "10", "F-OL1", "2027-01-15/LOT1");

    // Enregistrer -> vérifier OL1 = [20, 30] dans Livre D ET dans la ligne du tableau, mais ANNUEL BLOQUÉ car OL2 incomplète
    fireEvent.click(screen.getByText("Enregistrer le brouillon local"));
    expect(document.body.textContent).toContain("PHASE_INCOMPLETE_ANNUEL_BLOQUE");
    const rowOl1 = document.querySelector('tr[data-phase-row="OL1"]');
    expect(rowOl1?.textContent).toContain("40");
    expect(rowOl1?.textContent).toContain("20 – 30");

    fireEvent.change(screen.getByLabelText("Filtrer par phase"), { target: { value: "OL1" } });
    expect(document.body.textContent).toContain("[20, 30] kg/ha");

    // 4. Doublon d'une même preuve + date/lot rejeté
    addContrib("OL2", "fertilisant", "12", "5", "10", "F-OL1", "2027-01-15/LOT1");
    expect(document.body.textContent).toContain("DOUBLON_PREUVE_LOT");

    // 5. Phase B (OL2) : [10,12] + [10,13] + [20,25] = [40, 50] -> reste OL2 = [10, 20], annuel = [30, 50]
    addContrib("OL2", "eau", "15", "10", "12", "E-OL2", "2027-03-10");
    addContrib("OL2", "sol", "18", "10", "13", "S-OL2", "2027-03-12");
    addContrib("OL2", "fertilisant", "30", "20", "25", "F-OL2", "2027-03-15/LOT2");

    fireEvent.click(screen.getByText("Enregistrer le brouillon local"));

    const rowOl2 = document.querySelector('tr[data-phase-row="OL2"]');
    expect(rowOl2?.textContent).toContain("60");
    expect(rowOl2?.textContent).toContain("10 – 20");

    fireEvent.change(screen.getByLabelText("Filtrer par phase"), { target: { value: "OL2" } });
    expect(document.body.textContent).toContain("[10, 20] kg/ha");

    fireEvent.change(screen.getByLabelText("Filtrer par phase"), { target: { value: "ALL" } });
    expect(document.body.textContent).toContain("[30, 50] kg/ha");

    // 6. Persistance après rechargement (unmount + remount) & isolation secteur S2-Ferkani
    unmount();
    render(React.createElement(BesoinsModule, { parcel: SYNTH_PARCEL, canEdit: true, onNavigate: () => {} }));
    expect(document.body.textContent).toContain("[30, 50] kg/ha");

    // Vérification du JSON persisté en localStorage (phaseNeedsByElement + contributionsByElement)
    const rawSaved = localStorage.getItem(`doula-needs-draft-v1:p3:${new Date().getFullYear()}`);
    expect(rawSaved).toBeTruthy();
    const parsedSaved = JSON.parse(rawSaved!);
    expect(parsedSaved.phaseNeedsByElement.K).toEqual({ OL1: 40, OL2: 60, OL3: 0, OL4: 0, OL5: 0 });
    expect(parsedSaved.contributionsByElement.K.length).toBe(6);

    fireEvent.change(screen.getByLabelText("Secteur homogène"), { target: { value: "S2-Ferkani" } });
    expect(document.body.textContent).not.toContain("[30, 50] kg/ha");
  });
});
