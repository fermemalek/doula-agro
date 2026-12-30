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
      fireEvent.change(screen.getByLabelText("Preuve absence offre phase"),{target:{value:"SYNTH-ZERO-OFFER-"+pZero}});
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
      if(gross==="0") fireEvent.change(screen.getByLabelText("Justification zéro Livre B"), {target:{value:"Absence attestée dans ce cas fictif"}});
      const cb = screen.getByLabelText("Confirmation source Livre B") as HTMLInputElement;
      if (!cb.checked) fireEvent.click(cb);
      fireEvent.click(screen.getByText("Ajouter au registre Livre B"));
    };

    // 3. Phase A (OL1) : [2,4] + [3,6] + [5,10] = [10, 20] -> reste OL1 = [20, 30]
    addContrib("OL1", "eau", "5", "2", "4", "E-OL1", "2027-01-10");
    addContrib("OL1", "sol", "8", "3", "6", "S-OL1", "2027-01-12");
    addContrib("OL1", "fertilisant", "12", "5", "10", "F-OL1", "2027-01-15/LOT1");
    addContrib("OL1", "organique", "0", "0", "0", "O-F-OL1", "2027-01-15/ABS");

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
    addContrib("OL2", "organique", "0", "0", "0", "O-F-OL2", "2027-03-15/ABS");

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
    expect(parsedSaved.contributionsByElement.K.length).toBe(8);

    fireEvent.change(screen.getByLabelText("Secteur homogène"), { target: { value: "S2-Ferkani" } });
    expect(document.body.textContent).not.toContain("[30, 50] kg/ha");
  }, 20000); // Parcours DOM long : le runner CI a mesuré 6,8 s.

  it("parcours UI complet vers BILAN_QUALIFIE (sans JSON), sauvegarde/rechargement, export JSON réel, puis retour SIMULATION_MANUELLE si preuve modifiée ou effacée", async () => {
    const capturedBlobs: Blob[] = [];
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      capturedBlobs.push(blob);
      return "blob:mock-export-url";
    });
    URL.revokeObjectURL = vi.fn();

    try {
      const { unmount } = render(
        React.createElement(BesoinsModule, { parcel: SYNTH_PARCEL, canEdit: true, onNavigate: () => {} })
      );

      fireEvent.change(screen.getByLabelText("Campagne"), {target:{value:"2027"}});
      fireEvent.change(screen.getByLabelText("Cultivar"), {target:{value:"SYNTH-CHEMLEL"}});
      fireEvent.change(screen.getByLabelText("Porte-greffe"), {target:{value:"SYNTH-PG"}});
      for(const label of ["Preuve racines","Preuve acquisition eau","Preuve acquisition sol","Preuve climat","Preuve feuilles"]){
        fireEvent.change(screen.getByLabelText(label),{target:{value:"SYNTH-"+label}});
      }
      fireEvent.change(screen.getByLabelText("Date prochain contrôle"),{target:{value:"2027-04-01"}});
      fireEvent.change(screen.getByLabelText("Interprétation physiologique"),{target:{value:"Cas fictif, observations synthétiques cohérentes."}});
      // 1. Contexte + référence absorption annuelle versionnée + observation phénologique datée/prouvée
      fireEvent.change(screen.getByLabelText("Surface validée"), { target: { value: "3" } });
      fireEvent.change(screen.getByLabelText("Arbres vivants"), { target: { value: "450" } });
      fireEvent.change(screen.getByLabelText("Rendement cible"), { target: { value: "6" } });
      fireEvent.change(screen.getByLabelText("Besoin brut"), { target: { value: "100" } });
      fireEvent.change(screen.getByLabelText("Référence absorption annuelle"), { target: { value: "REF-ABS-OL-2027-v1" } });
      fireEvent.change(screen.getByLabelText("Preuve unité"), { target: { value: "RELEVE-UI-2027" } });
      fireEvent.click(screen.getByText(/Unité et source qualifiées/));

      fireEvent.change(screen.getByLabelText("Phase observée"), { target: { value: "OL1" } });
      fireEvent.change(screen.getByLabelText("Date observation"), { target: { value: "2027-02-15" } });
      fireEvent.change(screen.getByLabelText("Preuve observation"), { target: { value: "PHOTO-OBS-2027-02" } });

      // 2. Fixer OL1=40 et OL2=60 AVEC provenance de ventilation et stade observé validé
      const stageCb = screen.getByLabelText("Stade observé validé phase") as HTMLInputElement;
      if (!stageCb.checked) fireEvent.click(stageCb);

      fireEvent.change(screen.getByLabelText("Phase Livre B"), { target: { value: "OL1" } });
      fireEvent.change(screen.getByLabelText("Source ventilation phase"), { target: { value: "SPLIT-OL1-v1" } });
      fireEvent.change(screen.getByLabelText("Référence absorption phase"), { target: { value: "REF-ABS-OL-2027-v1" } });
      fireEvent.change(screen.getByLabelText("Besoin de la phase"), { target: { value: "40" } });
      fireEvent.click(screen.getByText("Fixer"));

      fireEvent.change(screen.getByLabelText("Phase Livre B"), { target: { value: "OL2" } });
      // Original defect: same OL1 proof must not be used for OL2.
      if (!stageCb.checked) fireEvent.click(stageCb);
      fireEvent.change(screen.getByLabelText("Source ventilation phase"), { target: { value: "SPLIT-OL2-v1" } });
      fireEvent.change(screen.getByLabelText("Référence absorption phase"), { target: { value: "REF-ABS-OL-2027-v1" } });
      fireEvent.change(screen.getByLabelText("Besoin de la phase"), { target: { value: "60" } });
      fireEvent.click(screen.getByText("Fixer"));
      // Test the individual observation with distinct, scoped evidence.
      fireEvent.change(screen.getByLabelText("Phase observée"), { target: { value: "OL2" } });
      fireEvent.change(screen.getByLabelText("Date observation"), { target: { value: "2027-03-10" } });
      fireEvent.change(screen.getByLabelText("Preuve observation"), { target: { value: "PHOTO-OBS-2027-03" } });
      if (!stageCb.checked) fireEvent.click(stageCb);
      fireEvent.change(screen.getByLabelText("Besoin de la phase"), { target: { value: "60" } });
      fireEvent.click(screen.getByText("Fixer"));

      for (const pZero of ["OL3", "OL4", "OL5"]) {
        fireEvent.change(screen.getByLabelText("Phase Livre B"), { target: { value: pZero } });
        fireEvent.change(screen.getByLabelText("Justification zéro Livre B"), { target: { value: "Phase hors campagne de test synthétique" } });
      fireEvent.change(screen.getByLabelText("Preuve absence offre phase"),{target:{value:"SYNTH-ZERO-OFFER-"+pZero}});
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
      if(gross==="0") fireEvent.change(screen.getByLabelText("Justification zéro Livre B"), {target:{value:"Absence attestée dans ce cas fictif"}});
        const cb = screen.getByLabelText("Confirmation source Livre B") as HTMLInputElement;
        if (!cb.checked) fireEvent.click(cb);
        fireEvent.click(screen.getByText("Ajouter au registre Livre B"));
      };

      addContrib("OL1", "eau", "5", "2", "4", "E-Q-OL1", "2027-01-10");
      addContrib("OL1", "sol", "8", "3", "6", "S-Q-OL1", "2027-01-12");
      addContrib("OL1", "fertilisant", "12", "5", "10", "F-Q-OL1", "2027-01-15/LOT1");
    addContrib("OL1", "organique", "0", "0", "0", "O-F-Q-OL1", "2027-01-15/ABS");

      addContrib("OL2", "eau", "15", "10", "12", "E-Q-OL2", "2027-03-10");
      addContrib("OL2", "sol", "18", "10", "13", "S-Q-OL2", "2027-03-12");
      addContrib("OL2", "fertilisant", "30", "20", "25", "F-Q-OL2", "2027-03-15/LOT2");
    addContrib("OL2", "organique", "0", "0", "0", "O-F-Q-OL2", "2027-03-15/ABS");

      // 3. Sauvegarde -> BILAN_QUALIFIE atteint via UI
      fireEvent.click(screen.getByText("Enregistrer le brouillon local"));
      expect(document.body.textContent).toContain("BILAN_QUALIFIE");
      expect(document.body.textContent).toContain("[30, 50] kg/ha");

      // 4. Rechargement (unmount + render) -> BILAN_QUALIFIE + provenance persistés
      unmount();
      render(React.createElement(BesoinsModule, { parcel: SYNTH_PARCEL, canEdit: true, onNavigate: () => {} }));
      fireEvent.change(screen.getByLabelText("Campagne"), {target:{value:"2027"}});
      expect(document.body.textContent).toContain("BILAN_QUALIFIE");
      expect(document.body.textContent).toContain("[30, 50] kg/ha");

      // 5. Export JSON réel et inspection du contenu exporté
      fireEvent.click(screen.getByText("Exporter le bilan (hors ligne JSON)"));
      await vi.waitFor(() => expect(capturedBlobs.length).toBeGreaterThan(0));
      const exportedText = await capturedBlobs[capturedBlobs.length - 1].text();
      const exportedJson = JSON.parse(exportedText);
      expect(exportedJson.viewSummary.annualSummary.status).toBe("BILAN_QUALIFIE");
      expect(exportedJson.viewSummary.annualSummary.remainingInterval).toEqual({ low: 30, high: 50 });
      expect(exportedJson.draft.annualNeedReferenceIdByElement.K).toBe("REF-ABS-OL-2027-v1");
      expect(exportedJson.draft.phaseNeedProvenanceByElement.K.OL1).toMatchObject({
        sourceRef: "SPLIT-OL1-v1",
        referenceId: "REF-ABS-OL-2027-v1",
        observedStageValidated: true,
        phaseCode:"OL1",observationDate:"2027-02-15",observationProofRef:"PHOTO-OBS-2027-02",
      });

      // 6. Retrait de preuve et rechargement, rétablissement texte seul insuffisant.
      fireEvent.change(screen.getByLabelText("Phase observée"), {target:{value:"OL1"}});
      fireEvent.change(screen.getByLabelText("Preuve observation"), {target:{value:""}});
      expect(document.body.textContent).not.toContain("BILAN_QUALIFIE");
      fireEvent.click(screen.getByText("Enregistrer le brouillon local"));
      cleanup();
      render(React.createElement(BesoinsModule,{parcel:SYNTH_PARCEL,canEdit:true,onNavigate:()=>{}}));
      fireEvent.change(screen.getByLabelText("Campagne"), {target:{value:"2027"}});
      expect(document.body.textContent).not.toContain("BILAN_QUALIFIE");
      fireEvent.change(screen.getByLabelText("Preuve observation"), {target:{value:"PHOTO-OBS-2027-02"}});
      expect(document.body.textContent).not.toContain("BILAN_QUALIFIE");

      // 7. Modification / effacement de la référence annuelle -> retour immédiat à SIMULATION_MANUELLE
      fireEvent.change(screen.getByLabelText("Référence absorption annuelle"), { target: { value: "REF-ABS-OL-2027-v2" } });
      expect(document.body.textContent).toContain("SIMULATION_MANUELLE");
      expect(document.body.textContent).not.toContain("BILAN_QUALIFIE");

      fireEvent.change(screen.getByLabelText("Référence absorption annuelle"), { target: { value: "" } });
      expect(document.body.textContent).toContain("SIMULATION_MANUELLE");
      expect(document.body.textContent).not.toContain("BILAN_QUALIFIE");
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  }, 20000); // Conserve les assertions du parcours complet en CI.
});
