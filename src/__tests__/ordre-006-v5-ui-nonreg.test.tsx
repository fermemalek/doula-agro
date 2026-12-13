// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

let mockSuppliers: any[] = [];

vi.mock("@/lib/cloud/recommendations", () => ({
  useRecommendations: () => ({ data: [], isLoading: false }),
  useRecommendationActions: () => ({
    create: { mutateAsync: vi.fn().mockResolvedValue({ id: "r1" }) },
    update: { mutateAsync: vi.fn().mockResolvedValue({ id: "r1" }) },
    remove: { mutateAsync: vi.fn() },
    accept: { mutateAsync: vi.fn() },
  }),
  uploadRecommendationPhotos: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/products-store", () => ({
  useProducts: () => [],
  useProductActions: () => ({ add: vi.fn() }),
}));

vi.mock("@/lib/suppliers-store", () => ({
  useSuppliers: () => mockSuppliers,
  useSupplierActions: () => ({ addPurchase: vi.fn() }),
}));

vi.mock("@/lib/modules-store", () => ({
  useAllModuleRecords: () => [],
  useModuleActions: () => ({ add: vi.fn(), remove: vi.fn(), update: vi.fn() }),
}));

vi.mock("@/lib/parcel-store", () => ({
  useParcels: () => [
    { id: "P5", name: "Nablara", type: "nectarine", info: { surface: "1.5", nbArbres: "900" } },
    { id: "P6", name: "Redix 25", type: "nectarine", info: { surface: "1.5", nbArbres: "900" } },
  ],
}));

vi.mock("@/lib/i18n", () => ({
  useTranslation: () => ({
    lang: "fr",
    t: (key: string, fallback?: string) => {
      if (key === "crop.nablara") return "NABLARA (P5)";
      if (key === "crop.redix25") return "REDIX 25 (P6)";
      return fallback || key;
    },
  }),
}));

vi.mock("@/lib/role", () => ({
  useRole: () => ({
    role: "ingenieur",
    realRole: "ingenieur",
    canSwitchRole: false,
    isAdmin: false,
    session: { user: { id: "u-zeinab-test", email: "zeinab.test@isolated.invalid" } },
    switchRole: vi.fn(),
  }),
}));

vi.mock("@/lib/weather-forecast", () => ({
  getRainForecast48h: vi.fn().mockResolvedValue({
    totalMm: 0,
    unavailable: false,
    isContaminatingRain: false,
    hasRain: false,
    maxProbability: 0,
    summary: "Temps sec (< 1 mm sous 48h, J0+J1)",
    source: "open-meteo",
  }),
}));

vi.mock("@/components/ingenieur/PhytoHistoryModal", () => ({
  PhytoHistoryModal: () => null,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

import { RecommendationForm } from "@/components/ingenieur/RecommendationForm";

function openPhytoFormForNablara(dateIso = "2027-06-18") {
  render(<RecommendationForm open={true} onOpenChange={vi.fn()} />);

  // 1. Sélectionner NABLARA (P5)
  fireEvent.click(screen.getByRole("button", { name: /NABLARA \(P5\)/i }));

  // 2. Passer sur Phytosanitaire
  fireEvent.click(screen.getByRole("button", { name: /reco\.form\.shortFertIrrigation/i }));
  fireEvent.click(screen.getByRole("button", { name: /reco\.form\.shortPhyto|Phytosanitaire/i }));

  // 3. Définir la date du passage (18/06/2027 -> 7 j avant récolte 25/06/2027)
  const dateInputs = document.querySelectorAll<HTMLInputElement>('input[type="date"]');
  dateInputs.forEach((inp) => {
    fireEvent.change(inp, { target: { value: dateIso } });
  });
}

describe("ORDRE MAESTRO 006-D V5 — Non-régression UI réelle (RecommendationForm + PhytoAdvisorModal réels)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockSuppliers = [];
  });

  afterEach(() => {
    cleanup();
  });

  it("Régression 1 (DAR Guide = 7 j et non 198 j) : le vrai PhytoAdvisorModal reçoit plannedDate=2027-06-18, garde le contrôle DAR actif au repos et affiche 7 j en Maturation", async () => {
    openPhytoFormForNablara("2027-06-18");

    // Ouvrir le vrai Guide Phytosanitaire
    const guideBtn = screen.getByRole("button", { name: /Guide|Assistant|Conseiller/i });
    fireEvent.click(guideBtn);

    // Même hors grossissement/maturation, le contrôle DAR interne reste actif (jamais 198 j)
    await waitFor(() => {
      expect(screen.getAllByText(/Première récolte possible après ce passage/i).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/198 j/i)).not.toBeInTheDocument();

    // En sélectionnant le stade Maturation, le compteur exact "7 j" avant récolte doit s'afficher
    const maturationBtn = screen.getByRole("button", { name: /Maturation|النضج/i });
    fireEvent.click(maturationBtn);

    await waitFor(() => {
      expect(screen.getByText(/^7 j$/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/198 j/i)).not.toBeInTheDocument();
  });

  it("Régression 2 (Import Guide préserve 750 L) : un produit commercial à conditionnement '1 Kg' n'écrase PAS le volume 750 L saisi", async () => {
    openPhytoFormForNablara("2027-03-10");

    // Saisir 750 L dans le champ volume de bouillie
    const volumeInput = screen.getByPlaceholderText(/Ex: 1000/i) as HTMLInputElement;
    fireEvent.change(volumeInput, { target: { value: "750" } });
    expect(volumeInput.value).toBe("750");

    // Ouvrir le vrai Guide Phytosanitaire
    const guideBtn = screen.getByRole("button", { name: /Guide|Assistant|Conseiller/i });
    fireEvent.click(guideBtn);

    // Sélectionner la 1ère matière active autorisée (bouton "Choisir" / déplier spécialités puis "Utiliser le nom générique uniquement" ou spécialité)
    await waitFor(() => {
      const expandBtns = screen.queryAllByRole("button", { name: /Choisir|Sélectionner|Spécialités/i });
      expect(expandBtns.length).toBeGreaterThan(0);
      fireEvent.click(expandBtns[0]);
    });

    const genericOrProductBtn =
      screen.queryByRole("button", { name: /Utiliser le nom générique uniquement/i }) ||
      screen.getAllByRole("button").find((b) => /INPV|En stock/i.test(b.textContent || ""));
    expect(genericOrProductBtn).toBeDefined();
    fireEvent.click(genericOrProductBtn!);

    // De retour dans le formulaire, le volume de bouillie DOIT rester exactement "750" (jamais "1 Kg" ni "100 L")
    await waitFor(() => {
      const updatedVolumeInput = screen.getByPlaceholderText(/Ex: 1000/i) as HTMLInputElement;
      expect(updatedVolumeInput.value).toBe("750");
    });
  });

  it("Régression 3 (Stock fictif 4 kg -> '4.0 kg', jamais '4.0 L', et distinction stock nul vs stock inconnu)", () => {
    mockSuppliers = [
      {
        id: "sup-1",
        productName: "BELLIS® WG",
        quantity: 4,
        consumed: 0,
        unit: "kg",
      },
      {
        id: "sup-2",
        productName: "Sivento",
        quantity: 2,
        consumed: 2,
        unit: "L",
      },
    ];

    openPhytoFormForNablara("2027-03-10");

    const phytoSelect = Array.from(document.querySelectorAll<HTMLSelectElement>("select")).find((sel) =>
      Array.from(sel.options).some((opt) => opt.value === "BELLIS® WG"),
    )!;
    expect(phytoSelect).toBeDefined();

    // 1. Stock fictif 4 kg -> doit afficher "4.0 kg" et JAMAIS "4.0 L"
    fireEvent.change(phytoSelect, { target: { value: "BELLIS® WG" } });
    expect(screen.getByText(/Stock dispo : 4\.0 kg/i)).toBeInTheDocument();
    expect(screen.queryByText(/4\.0 L/i)).not.toBeInTheDocument();

    // 2. Stock épuisé (2 acheté - 2 consommé = 0 L) -> "Stock nul (0 L)"
    fireEvent.change(phytoSelect, { target: { value: "Sivento" } });
    expect(screen.getByText(/Stock nul \(0 L\)/i)).toBeInTheDocument();

    // 3. Produit absent du registre fournisseurs -> "Stock inconnu"
    fireEvent.change(phytoSelect, { target: { value: "SCORE" } });
    expect(screen.getByText(/Stock inconnu/i)).toBeInTheDocument();
  });

  it("Ordre 006-E (Horloge fixe + 2 passages de dates différentes) : compteur, fiche produit ('Première récolte possible après ce passage') et blocage utilisent la même referenceDate", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
    try {
      // Passage 1 : 2027-06-18 (7 j avant récolte 2027-06-25)
      openPhytoFormForNablara("2027-06-18");

      fireEvent.click(screen.getByRole("button", { name: /Guide|Assistant|Conseiller/i }));
      fireEvent.click(screen.getByRole("button", { name: /Maturation|النضج/i }));

      await waitFor(() => {
        expect(screen.getByText(/^7 j$/i)).toBeInTheDocument();
      });

      // Vérifier le libellé explicite et qu'aucune date calculée sur l'horloge système (2026-12-xx) n'apparaît
      const harvestLabels = screen.getAllByText(/Première récolte possible après ce passage/i);
      expect(harvestLabels.length).toBeGreaterThan(0);
      const modalTextP1 = document.body.textContent || "";
      expect(modalTextP1).toMatch(/2027-06-|2027-07-/);
      expect(modalTextP1).not.toMatch(/Première récolte possible après ce passage\s*:\s*2026-12-/);

      // Fermer le premier rendu et purger le brouillon localStorage avant d'ouvrir Passage 2 (2027-06-05 -> 20 j avant 2027-06-25)
      cleanup();
      localStorage.clear();
      openPhytoFormForNablara("2027-06-05");
      fireEvent.click(screen.getByRole("button", { name: /Guide|Assistant|Conseiller/i }));
      fireEvent.click(screen.getByRole("button", { name: /Grossissement|تضخم/i }));

      await waitFor(() => {
        expect(screen.getByText(/^20 j$/i)).toBeInTheDocument();
      });
      const modalTextP2 = document.body.textContent || "";
      expect(modalTextP2).toMatch(/Première récolte possible après ce passage\s*:\s*2027-06-/);
      expect(modalTextP2).not.toMatch(/Première récolte possible après ce passage\s*:\s*2026-12-/);
    } finally {
      vi.useRealTimers();
    }
  });
});
