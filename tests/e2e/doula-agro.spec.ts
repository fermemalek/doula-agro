import { test, expect, type Page } from "@playwright/test";

const MOCK_USER_ID = "00000000-0000-0000-0000-000000000099";
// The E2E build explicitly points to this fictitious URL, never the farm.
const MOCK_SUPABASE_ORIGIN = "https://ag-webfix.invalid";
const SUPABASE_AUTH_KEY = "sb-ag-webfix-auth-token";
const FIXED_NOW = new Date("2026-04-19T10:00:00+01:00");
const MOCK_ROLE_EMAIL = { ingenieur: "qa-ingenieur@example.invalid", admin: "qa-admin-fermemalek@example.invalid", executant: "qa-executant@example.invalid" };

async function isolateNetwork(page: Page) {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  await page.context().route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === origin ? route.continue() : route.abort();
  });
  await page.context().routeWebSocket("**/*", (socket) => socket.close());
}


interface MockBackendState {
  recos: any[];
  moduleRecords: any[];
}

async function setupMockSessionAndBackend(
  page: Page,
  opts: { lang: "fr" | "ar"; role?: "ingenieur" | "admin" | "executant" },
): Promise<{ state: MockBackendState; pageErrors: string[] }> {
  const role = opts.role ?? "ingenieur";
  await isolateNetwork(page);
  await page.clock.setFixedTime(FIXED_NOW);
  const state: MockBackendState = {
    recos: [],
    moduleRecords: [],
  };
  const pageErrors: string[] = [];

  page.on("pageerror", (err) => {
    pageErrors.push(err.message || String(err));
  });

  // Auto-accept confirm() dialogs when deleting a recommendation
  page.on("dialog", async (dialog) => {
    await dialog.accept();
  });

  // Inject authenticated Supabase session + language + role before app boots
  await page.addInitScript(
    ({ authKey, userId, activeRole, lang, mockEmail }) => {
      const expiresAt = Math.floor(Date.now() / 1000) + 3600 * 24;
      const fakeSession = {
        access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwOTkiLCJleHAiOjQxMDI0NDQ4MDB9.mock",
        token_type: "bearer",
        expires_in: 86400,
        expires_at: expiresAt,
        refresh_token: "mock-refresh-token",
        user: {
          id: userId,
          aud: "authenticated",
          role: "authenticated",
          email: mockEmail,
          user_metadata: {},
          app_metadata: { provider: "email" },
          created_at: "2026-01-01T00:00:00.000Z",
        },
      };
      // Only seed a fresh profile; real reloads must preserve the user setting.
      if (localStorage.getItem(authKey)) return;
      localStorage.setItem(authKey, JSON.stringify(fakeSession));
      localStorage.setItem("doula-last-uid", userId);
      localStorage.setItem("doula-active-role", activeRole);
      localStorage.setItem(`doula-role:${userId}`, activeRole);
      localStorage.setItem(
        "doula-config",
        JSON.stringify({ role: activeRole, bgColor: "", bgImage: "", configured: true, lang }),
      );
      sessionStorage.setItem("doula-session-active", "1");
    },
    { authKey: SUPABASE_AUTH_KEY, userId: MOCK_USER_ID, activeRole: role, lang: opts.lang, mockEmail: MOCK_ROLE_EMAIL[role] },
  );

  // Intercept Supabase REST & Auth calls hermetically in memory
  await page.route(MOCK_SUPABASE_ORIGIN + "/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const pathname = url.pathname;

    if (pathname.includes("/auth/v1/user")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: MOCK_USER_ID,
          aud: "authenticated",
          role: "authenticated",
          email: MOCK_ROLE_EMAIL[role],
          user_metadata: {},
        }),
      });
    }

    if (pathname.includes("/auth/v1/token")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          access_token: "mock-token",
          token_type: "bearer",
          expires_in: 86400,
          refresh_token: "mock-refresh",
          user: { id: MOCK_USER_ID, email: MOCK_ROLE_EMAIL[role] },
        }),
      });
    }

    if (pathname.includes("/rest/v1/user_roles")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          { user_id: MOCK_USER_ID, role },
          { user_id: "00000000-0000-0000-0000-000000000101", role: "ingenieur" },
          { user_id: "00000000-0000-0000-0000-000000000102", role: "admin" },
        ].filter(row => !url.searchParams.has("user_id") || url.searchParams.get("user_id") === "eq." + row.user_id)) ,
      });
    }

    if (pathname.includes("/rest/v1/profiles")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          { id: MOCK_USER_ID, full_name: "QA Session", phone: MOCK_ROLE_EMAIL[role], created_at: "2026-01-01T00:00:00.000Z" },
          {
            id: "00000000-0000-0000-0000-000000000101",
            full_name: "QA Ingénieur",
            phone: "qa_ingenieur_9f83c7a21b4e5d60a1b2c3d4@example.invalid",
            created_at: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "00000000-0000-0000-0000-000000000102",
            full_name: "QA Administrateur",
            phone: "qa_admin@example.invalid",
            created_at: "2026-01-01T00:00:00.000Z",
          },
        ]),
      });
    }

    if (pathname.includes("/rest/v1/recommendations")) {
      if (method === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(state.recos),
        });
      }
      if (method === "POST") {
        const body = req.postDataJSON();
        const rows = Array.isArray(body) ? body : [body];
        for (const r of rows) {
          const existing = state.recos.findIndex(old => old.id === r.id);
          if (existing >= 0 && url.searchParams.has("on_conflict")) state.recos[existing] = { ...state.recos[existing], ...r };
          else if (existing >= 0) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ code: "23505", message: "duplicate id in mock" }) });
          else state.recos.unshift(r);
        }
        return route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify(Array.isArray(body) ? rows : rows[0]),
        });
      }
      if (method === "PATCH") {
        const idEq = url.searchParams.get("id")?.replace(/^eq\./, "");
        const patch = req.postDataJSON() || {};
        state.recos = state.recos.map((r) => (r.id === idEq ? { ...r, ...patch } : r));
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
      }
      if (method === "DELETE") {
        const idEq = url.searchParams.get("id")?.replace(/^eq\./, "");
        if (idEq) {
          state.recos = state.recos.filter((r) => r.id !== idEq);
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
      }
    }

    if (pathname.includes("/rest/v1/module_records")) {
      if (method === "GET") {
        if (state.moduleRecords.length === 0) {
          return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "offline-mock" }) });
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(state.moduleRecords),
        });
      }
      if (method === "POST") {
        const body = req.postDataJSON();
        const rows = Array.isArray(body) ? body : [body];
        state.moduleRecords.unshift(...rows);
        return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(rows) });
      }
      if (method === "DELETE") {
        const idEq = url.searchParams.get("id")?.replace(/^eq\./, "");
        if (idEq) {
          state.moduleRecords = state.moduleRecords.filter((m) => m.id !== idEq);
        }
        const inExpr = url.searchParams.get("id")?.match(/^in\.\((.*)\)$/);
        if (inExpr) {
          const ids = inExpr[1].split(",").map(x => x.replace(/^"|"$/g, ""));
          state.moduleRecords = state.moduleRecords.filter(m => !ids.includes(m.id));
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
      }
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([]),
    });
  });

  // Mock weather API so /meteo and PhytoAdvisorModal never hang offline
  await page.route("**/*open-meteo.com/**", async (route) => {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        current: { temperature_2m: 18, wind_speed_10m: 8, relative_humidity_2m: 55, precipitation: 0, weather_code: 1 },
        hourly: {
          time: ["2026-04-20T08:00", "2026-04-20T12:00"],
          temperature_2m: [14, 20],
          precipitation: [0, 0],
          wind_speed_10m: [7, 10],
          relative_humidity_2m: [60, 50],
        },
        daily: {
          time: ["2026-04-20", "2026-04-21"],
          temperature_2m_max: [22, 23],
          temperature_2m_min: [9, 10],
          precipitation_sum: [0, 0],
          wind_speed_10m_max: [12, 14],
          weather_code: [1, 2],
        },
      }),
    });
  });

  return { state, pageErrors };
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  await page.waitForTimeout(350);
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    dir: document.documentElement.dir,
  }));
  expect(
    metrics.scrollWidth,
    `Débordement horizontal détecté sur [${contextLabel}] (dir=${metrics.dir}): scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

async function assertDialogCenteredInViewport(page: Page, contextLabel: string) {
  const dialog = page.locator('[role="dialog"]').last();
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box, `Dialog boundingBox introuvable sur [${contextLabel}]`).not.toBeNull();
  if (box) {
    expect(box.x, `Dialog rogné à gauche sur [${contextLabel}]: x=${box.x}`).toBeGreaterThanOrEqual(-1);
    expect(
      box.x + box.width,
      `Dialog dépasse à droite sur [${contextLabel}]: right=${box.x + box.width} > 360`,
    ).toBeLessThanOrEqual(361);
  }
}

// This smoke also runs on the default (no VITE credentials) production build in CI.
test("Démarrage hors réseau (aucun crash de configuration)", async ({ page }) => {
  await isolateNetwork(page);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/#/login");
  await expect(page.locator('input[type="password"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

async function gotoMain(page: Page, path: string) {
  await page.goto("/#/" + path);
  await expect(page.locator("main")).toBeVisible();
  await expect(page).toHaveURL(new RegExp("#/" + path.replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&") + "$"));
}

test.describe("1. Audit Mobile (360×800) & FR LTR / AR RTL — Zéro débordement & Zéro erreur JS", () => {
  for (const lang of ["fr", "ar"] as const) {
    const expectedDir = lang === "ar" ? "rtl" : "ltr";

    test(`Audit Ingénieur en ${lang.toUpperCase()} (${expectedDir})`, async ({ page }) => {
      const { pageErrors } = await setupMockSessionAndBackend(page, { lang, role: "ingenieur" });
      await gotoMain(page, "");
      // Exercise both toggles and verify persistence; return to the audited language.
      const other = lang === "fr" ? "AR" : "FR";
      await page.getByRole("button", { name: other, exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("dir", lang === "fr" ? "rtl" : "ltr");
      await page.getByRole("button", { name: lang.toUpperCase(), exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("dir", expectedDir);
      await page.reload();
      await expect(page.locator("main")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("dir", expectedDir);
      await assertNoHorizontalOverflow(page, `${lang}:Accueil Ingénieur`);

      await gotoMain(page, "recommandations");
      await assertNoHorizontalOverflow(page, `${lang}:Recommandations`);
      await page.getByRole("button", { name: lang === "ar" ? "جديدة" : "Nouvelle", exact: true }).click();
      const form = page.getByRole("dialog").first();
      await expect(form).toBeVisible();
      await assertDialogCenteredInViewport(page, `${lang}:RecommendationForm`);
      await assertNoHorizontalOverflow(page, `${lang}:RecommendationForm`);
      await form.getByRole("button", { name: lang === "ar" ? /التفاح/i : /POMMIERS/i }).click();
      await form.getByRole("button", { name: lang === "ar" ? /صحة نباتية|وقائي/i : /Phyto/i }).first().click();
      await form.getByRole("button", { name: lang === "ar" ? /دليل المقاومة/i : /Guide Anti-Résistance/i }).click();
      const advisor = page.locator('[role="dialog"]').last();
      await expect(advisor.getByText(lang === "ar" ? /دليل الحماية النباتية وإدارة المقاومة/ : /Moteur Phytosanitaire & Gestion de la Résistance/)).toBeVisible();
      await assertNoHorizontalOverflow(page, `${lang}:PhytoAdvisorModal ouvert`);
      await advisor.getByRole("button", { name: lang === "ar" ? "إغلاق" : "Fermer", exact: true }).click();
      await form.getByRole("button", { name: lang === "ar" ? /إلغاء وإغلاق/i : /Annuler et fermer/i }).click();
      await expect(form).toBeHidden();

      await gotoMain(page, "meteo");
      await assertNoHorizontalOverflow(page, `${lang}:Meteo`);
      await gotoMain(page, "parcelle/pommier1");
      await expect(page.getByRole("heading", { name: /Parcelle :/ })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${lang}:Parcelle:Infos`);
      for (const name of ["Pulvérisation", "Phytosanitaire", "Récolte"]) {
        await page.getByRole("button", { name, exact: true }).first().click();
        await assertNoHorizontalOverflow(page, `${lang}:Parcelle:${name}`);
      }
      // Administrative routes must reject the engineer instead of silently auditing home.
      for (const path of ["utilisateurs", "rendement"]) {
        await page.goto("/#/" + path);
        await expect(page).toHaveURL(/#\/$/);
      }
      expect(pageErrors, `Erreurs JS Ingénieur ${lang}`).toEqual([]);
    });

    test(`Audit Administrateur en ${lang.toUpperCase()} (${expectedDir})`, async ({ page }) => {
      const { pageErrors } = await setupMockSessionAndBackend(page, { lang, role: "admin" });
      await gotoMain(page, "");
      await expect(page.locator("html")).toHaveAttribute("dir", expectedDir);
      await assertNoHorizontalOverflow(page, `${lang}:Accueil Admin`);
      await gotoMain(page, "rendement");
      await expect(page.getByRole("heading", { name: lang === "ar" ? /مردودية وربحية/ : /Rendement Ferme/ })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${lang}:Rendement`);
      await page.getByRole("button", { name: lang === "ar" ? /غرف التبريد/i : /Chambre Froide/i }).click();
      await assertNoHorizontalOverflow(page, `${lang}:Rendement:ChambreFroide`);
      await gotoMain(page, "utilisateurs");
      await expect(page.getByText("QA Ingénieur", { exact: true })).toBeVisible();
      await expect(page.getByText("qa_ingenieur_9f83c7a21b4e5d60a1b2c3d4@example.invalid", { exact: true })).toBeVisible();
      if (lang === "ar") await expect(page.getByRole("link", { name: /المردودية/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${lang}:ManageUsers`);
      expect(pageErrors, `Erreurs JS Admin ${lang}`).toEqual([]);
    });

    test(`Audit Exécutant en ${lang.toUpperCase()} (${expectedDir})`, async ({ page }) => {
      const { pageErrors } = await setupMockSessionAndBackend(page, { lang, role: "executant" });
      await gotoMain(page, "");
      await expect(page.locator("html")).toHaveAttribute("dir", expectedDir);
      await assertNoHorizontalOverflow(page, `${lang}:Accueil Exécutant`);
      await gotoMain(page, "parcelle/pommier1");
      await assertNoHorizontalOverflow(page, `${lang}:Parcelle Exécutant`);
      await page.goto("/#/utilisateurs");
      await expect(page).toHaveURL(/#\/$/);
      await gotoMain(page, "recommandations");
      await expect(page.getByRole("button", {name: lang === "ar" ? "جديدة" : "Nouvelle", exact: true})).toHaveCount(0);
      await assertNoHorizontalOverflow(page, `${lang}:Recommandations Exécutant`);
      expect(pageErrors, `Erreurs JS Exécutant ${lang}`).toEqual([]);
    });
  }
});

test.describe("2. Parcours E2E complets (vrais clics utilisateur dans Chromium)", () => {
  test("Parcours A — Blocages Phyto réels (Luna + Bellis FRAC 7, puis Sivento + Sivento Double Emploi)", async ({ page }) => {
    const { state, pageErrors } = await setupMockSessionAndBackend(page, { lang: "fr", role: "ingenieur" });

    await page.goto("/#/recommandations");
    await page.getByRole("button", { name: /Nouvelle/i }).first().click();
    await expect(page.locator('[role="dialog"]')).toBeVisible();

    // Sélectionner POMMIERS + Phytosanitaire (désélectionner Irrigation)
    await page.getByRole("dialog").first().getByRole("button", { name: /POMMIERS/i }).click();
    await page.getByRole("dialog").first().getByRole("button", { name: "Fert. Irrigation", exact: true }).click();
    await page.getByRole("dialog").first().getByRole("button", { name: "Phytosanitaire", exact: true }).click();

    // Remplir date
    const dateInputs = page.locator('input[type="date"]');
    const count = await dateInputs.count();
    for (let i = 0; i < count; i++) {
      await dateInputs.nth(i).fill("2026-04-20");
    }

    // Ajouter 2ème produit
    await page.getByRole("button", { name: /\+ 2ème Produit/i }).click();

    const phytoSelects = page.locator("select").filter({ has: page.locator('option[value="Sivento"]') });
    await expect(phytoSelects).toHaveCount(2);

    // Cas 1 : Luna + Bellis → FRAC 7 commun bloquant
    await phytoSelects.nth(0).selectOption("Luna");
    await phytoSelects.nth(1).selectOption("Bellis");

    await expect(page.getByText(/FRAC 7 commun/i)).toBeVisible();
    const blockedTankBtn = page.getByRole("button", { name: /Bloqué : Incompatibilité Tank-Mix/i }).first();
    await expect(blockedTankBtn).toBeDisabled();

    // Cas 2 : Sivento + Sivento → Double Emploi bloquant
    await phytoSelects.nth(0).selectOption("Sivento");
    await phytoSelects.nth(1).selectOption("Sivento");

    await expect(page.getByText(/Double emploi de la même matière active/i)).toBeVisible();
    const blockedDupBtn = page.getByRole("button", { name: /Bloqué : Double emploi de matière active/i }).first();
    await expect(blockedDupBtn).toBeDisabled();
    expect(state.recos.filter(r => r.kind === "phytosanitaire")).toHaveLength(0);

    expect(pageErrors).toEqual([]);
  });

  test("Parcours B — Création valide (SCORE + Calypso), affichage dans Recommandations, puis Suppression en cascade", async ({ page }) => {
    const { state, pageErrors } = await setupMockSessionAndBackend(page, { lang: "fr", role: "ingenieur" });

    await page.goto("/#/recommandations");
    await page.getByRole("button", { name: /Nouvelle/i }).first().click();
    await expect(page.locator('[role="dialog"]')).toBeVisible();

    await page.getByRole("dialog").first().getByRole("button", { name: /POMMIERS/i }).click();
    await page.getByRole("dialog").first().getByRole("button", { name: "Fert. Irrigation", exact: true }).click();
    await page.getByRole("dialog").first().getByRole("button", { name: "Phytosanitaire", exact: true }).click();

    const dateInputs = page.locator('input[type="date"]');
    const count = await dateInputs.count();
    for (let i = 0; i < count; i++) {
      await dateInputs.nth(i).fill("2026-04-20");
    }

    await page.getByRole("button", { name: /\+ 2ème Produit/i }).click();
    const phytoSelects = page.locator("select").filter({ has: page.locator('option[value="Sivento"]') });
    await phytoSelects.nth(0).selectOption("SCORE");
    await phytoSelects.nth(1).selectOption("Calypso");

    await expect(page.getByText(/Mélange parfaitement compatible/i)).toBeVisible();

    const submitBtn = page.getByRole("button", { name: /En attente/i }).first();
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    // Vérifier l'apparition dans Recommandations (mise à jour optimiste + synchro mock)
    await expect(page.getByText(/SCORE \+ Calypso/i).first()).toBeVisible();
    await expect.poll(() => state.recos.filter(r => r.title?.includes("SCORE + Calypso")).length, { timeout: 5000 }).toBe(1);
    const created = state.recos.find(r => r.title?.includes("SCORE + Calypso"))!;
    expect(created.status).toBe("envoyee");
    expect(created.payload.program.products.map((p: { product: string }) => p.product)).toEqual(["SCORE", "Calypso"]);
    // Fictitious backend rows linked/unlinked to verify the cascade, not only optimistic UI.
    state.moduleRecords.push(
      { id: "qa-linked-module", kind: "phytosanitaire", payload: { reco_id: created.id } },
      { id: "qa-unrelated-module", kind: "phytosanitaire", payload: { reco_id: "qa-unrelated-reco" } },
    );
    const unrelatedRecoIds = state.recos.filter(r => r.id !== created.id).map(r => r.id);

    // Supprimer via la poubelle sur la carte
    const deleteBtn = page.locator('button[title*="Supprimer"], button[title*="حذف"]').first();
    await deleteBtn.click();

    // Vérifier disparition dans la liste
    await expect(page.getByText(/SCORE \+ Calypso/i)).toHaveCount(0);

    // Vérifier aussi que PhytoHistoryModal est en lecture seule (aucune poubelle) et ne contient pas la reco supprimée
    await page.getByRole("button", { name: /Nouvelle/i }).first().click();
    await page.getByRole("dialog").first().getByRole("button", { name: /POMMIERS/i }).click();
    await page.getByRole("dialog").first().getByRole("button", { name: "Phytosanitaire", exact: true }).click();
    const histBtn = page.getByRole("dialog").first().getByRole("button", { name: /Historique des traitements/i });
    await histBtn.click();
    const history = page.getByRole("dialog").last();
    await expect(history.getByText(/Historique en lecture seule/i)).toBeVisible();
    await expect(history.getByText(/SCORE \+ Calypso/i)).toHaveCount(0);
    await expect(history.getByRole("button", { name: /Supprimer/i })).toHaveCount(0);

    await expect.poll(() => state.recos.some(r => r.id === created.id)).toBe(false);
    await expect.poll(() => state.moduleRecords.some(r => r.id === "qa-linked-module")).toBe(false);
    expect(state.moduleRecords.some(r => r.id === "qa-unrelated-module")).toBe(true);
    expect(unrelatedRecoIds.every(id => state.recos.some(r => r.id === id))).toBe(true);

    expect(pageErrors).toEqual([]);
  });

  test("Parcours C — Récolte fictive mesurée dédupliquée, historique ambigu et chambre froide documentée", async ({ page }) => {
    const { state, pageErrors } = await setupMockSessionAndBackend(page, { lang: "fr", role: "admin" });

    // Fixtures explicitement fictives : pas de dependance aux bordereaux historiques
    // que l'ancien code injecte au montage. Les deux récoltes ont une mesure nette
    // propre, chaque identifiant représente le même lot sur deux parcelles.
    const measuredRow = (id: string, parcel_id: string, kg: number, colis: number) => ({
      id, parcel_id, kind: "recolte", created_at: "2026-06-01T08:00:00.000Z", total_cost: 0,
      payload: {
        schemaVersion: 2, recordMode: "fruits_frais", date: "2026-06-01",
        selectedParcelIds: ["pommier1", "pommier2"], unit: "Kg",
        qty: String(kg), totalKg: kg, totalColis: colis,
        harvestLots: [{ id: id + "-lot", nature: "QA FICTIVE", colis: String(colis), poidsNetKg: String(kg) }],
        frigoBlocks: [], frigoExits: [], frigoQty: "", destination: "direct",
        directBlocks: [{ id: id + "-sale", clientName: "QA FICTIVE", paymentStatus: "paye",
          lines: [{ id: id + "-line", nature: "QA FICTIVE", colis: String(colis), poidsNetKg: String(kg), prixUnitaire: "10" }] }],
        bordereaux: [], price: "", mainOeuvre: "", transport: "", autres: "", notes: "QA only",
      },
    });
    state.moduleRecords.push(
      measuredRow("qa-measured-a", "pommier1", 6000, 300),
      measuredRow("qa-measured-b", "pommier1", 4253.6, 200),
      measuredRow("qa-measured-a", "pommier2", 6000, 300),
      measuredRow("qa-measured-b", "pommier2", 4253.6, 200),
    );
    const fixtureFrigo = {
      entries: [
        { id: "qa-frigo-a", campaign: "2026", date: "2026-04-01", fermierFournisseur: "QA-A", chambre: "grande",
          roomCode: "G1", nbCajous: 80, poidsNetKg: 1000, poidsNetArrondiKg: 1000, prixAchatKg: 60, totalPayementDA: 60000 },
        { id: "qa-frigo-b", campaign: "2026", date: "2026-04-02", fermierFournisseur: "QA-B", chambre: "petite",
          roomCode: "CH-01", nbCajous: 40, poidsNetKg: 500, poidsNetArrondiKg: 500, prixAchatKg: 80, totalPayementDA: 40000 },
      ],
      chargesByCampaign: { "2026": { cajousDA: 20000, mainOeuvreTracteurEmballageDA: 10000, transportFermeDA: 10000,
        autresDA: 5000, fraisFrigoElectriciteGardiennageDA: 5000 } },
      exits: [], roomMeta: {}, roomGrids: {},
    };
    await page.addInitScript(({fixtureFrigo}) => {
      // Simulate an already initialised QA profile. These flags affect only this
      // browser context, not the farm; explicit fixture rows provide the actual data.
      for(const key of ["doula_seed_bordereau_36387","doula_seed_bordereau_001_2026",
        "doula_seed_bordereau_002_2026","doula_seed_bordereau_2026_03","doula_seed_frigo_achats_2026"]){
        if(localStorage.getItem(key)===null)localStorage.setItem(key,"1");
      }
      if(localStorage.getItem("doula_frigo_negoce_state_v1")===null)
        localStorage.setItem("doula_frigo_negoce_state_v1",JSON.stringify(fixtureFrigo));
    }, {fixtureFrigo});
    const knownSnapshot = JSON.stringify(state.moduleRecords);
    await page.goto("/#/rendement");

    // 6000 + 4253.6 = 10 253.6 kg and 500 colis, never doubled (20 507.2).
    await expect(page.getByText(/10[\s\u00a0\u202f]253,6\s*kg/i).first()).toBeVisible();
    await expect(page.getByText(/20[\s\u00a0\u202f]507/i)).toHaveCount(0);
    await expect(page.getByText(/10[\s\u00a0\u202f]253,6\s*kg\s*\(500 colis\)/i)).toBeVisible();
    expect(JSON.stringify(state.moduleRecords)).toBe(knownSnapshot);

    // Independent fictitious cold-room entries: 120 cajous, 1 500 kg,
    // purchase 100 000 DA + installation charges 50 000 DA = 100.00 DA/kg.
    await page.getByRole("button", { name: /Chambre Froide & Négoce/i }).click();
    await expect(page.getByText(/\b120\b/i).first()).toBeVisible();
    await expect(page.getByText(/1[\s\u00a0\u202f]500/i).first()).toBeVisible();
    await expect(page.getByText(/Seuil min\s*:\s*100,00/i)).toBeVisible();
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("doula_frigo_negoce_state_v1")||"null"))).toEqual(fixtureFrigo);

    // Independent scenario after positive checks: unresolved crate-only history
    // must make the apple campaign and aggregate incomplete, not add 15 kg/crate.
    state.moduleRecords.push({
      id:"qa-ambiguous-legacy", parcel_id:"pommier1",kind:"recolte",created_at:"2026-06-02T08:00:00.000Z",total_cost:0,
      payload:{date:"2026-06-02",unit:"Caisses",qty:"10",avgCrateWeightKg:"15",totalKg:150,
        frigoQty:"10",destination:"frigo",price:"",mainOeuvre:"",transport:"",autres:"",notes:"QA ambiguous only"},
    });
    const ambiguousSnapshot=JSON.stringify(state.moduleRecords);
    await page.reload();
    await expect(page.getByText(/Poids incomplet/i).first()).toBeVisible();
    await expect(page.getByText(/10[\s\u00a0\u202f]403,6\s*kg/i)).toHaveCount(0);
    await expect(page.getByText(/Frigo:\s*Poids incomplet/i)).toBeVisible();
    expect(JSON.stringify(state.moduleRecords)).toBe(ambiguousSnapshot);
    expect(pageErrors).toEqual([]);
  });
});

// Regression from the legacy engineer dashboard: same personal scope as the list.
function scopeFixture(i: number, author: string, status = "envoyee") {
  return {
    id: `00000000-0000-0000-0001-${String(i).padStart(12, "0")}`,
    farm_id: "FICTIVE-FARM", created_by: author, kind: "fertilisation", status,
    title: `FICTIVE-SCOPE-${i}`, comment: null, parcel_ids: [],
    payload: { method: "irrigation", date: "2026-04-19" }, photo_urls: [],
    reviewed_by: null, reviewed_at: null, transferred_record_id: null,
    created_at: "2026-04-19T08:00:00.000Z", updated_at: "2026-04-19T08:00:00.000Z",
  };
}

test.describe("Périmètre personnel des recommandations (lecture seule)", () => {
  test("67 fiches étrangères : administrateur, aperçu ingénieur vide, retour administrateur", async ({ page }) => {
    const { state, pageErrors } = await setupMockSessionAndBackend(page, { lang: "fr", role: "admin" });
    state.recos = Array.from({ length: 67 }, (_, i) => scopeFixture(i, "00000000-0000-0000-0000-000000000101", i === 66 ? "acceptee" : "envoyee"));
    const before = JSON.stringify(state.recos);
    const mutations: string[] = [];
    page.on("request", (r) => { if (r.url().startsWith(MOCK_SUPABASE_ORIGIN + "/rest/v1/recommendations") && r.method() !== "GET") mutations.push(r.method()); });
    await gotoMain(page, "recommandations");
    await expect(page.getByText("66 en attente · 67 au total", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Retour", exact: true }).click();
    await page.getByRole("button", { name: "Admin", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Ingénieur Agronome/ }).click();
    await expect(page.getByRole("heading", { name: "Espace ingénieur" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^0\s*En attente$/ })).toBeVisible();
    for (const label of ["Acceptées", "Programmées", "Partielles", "Exécutées", "Rejetées"]) {
      await expect(page.getByRole("button", { name: new RegExp(`^0\\s*${label}$`) })).toBeVisible();
    }
    await expect(page.getByText(/FICTIVE-SCOPE-/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Dupliquer cette ordonnance/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Remettre toutes les recommandations/ })).toHaveCount(0);
    await page.getByRole("button", { name: /^0\s*En attente$/ }).click();
    await expect(page.getByText("0 en attente · 0 au total", { exact: true })).toBeVisible();
    await expect(page.getByText(/FICTIVE-SCOPE-/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Importer Excel|استيراد Excel/ })).toHaveCount(0);
    await expect(page.getByText(/L’ancien import automatique des archives est suspendu/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Nouvelle", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Réinitialiser applications|Supprimer tout/i })).toHaveCount(0);
    await page.getByRole("button", { name: "Retour", exact: true }).click();
    await page.getByRole("button", { name: "Ingénieur", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Administrateur/ }).click();
    await gotoMain(page, "recommandations");
    await expect(page.getByText("66 en attente · 67 au total", { exact: true })).toBeVisible();
    expect(JSON.stringify(state.recos)).toBe(before);
    expect(mutations).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("ingénieur : une fiche personnelle et une autre exclue en arabe", async ({ page }) => {
    const { state, pageErrors } = await setupMockSessionAndBackend(page, { lang: "ar", role: "ingenieur" });
    state.recos = [scopeFixture(71, MOCK_USER_ID), scopeFixture(72, "00000000-0000-0000-0000-000000000101")];
    const before = JSON.stringify(state.recos);
    const mutations: string[] = [];
    page.on("request", (r) => { if (r.url().startsWith(MOCK_SUPABASE_ORIGIN + "/rest/v1/recommendations") && r.method() !== "GET") mutations.push(r.method()); });
    await gotoMain(page, "");
    await expect(page.getByText("FICTIVE-SCOPE-71", { exact: true })).toBeVisible();
    await expect(page.getByText("FICTIVE-SCOPE-72", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^1\s*قيد الانتظار$/ })).toBeVisible();
    await page.getByRole("button", { name: /^1\s*قيد الانتظار$/ }).click();
    await expect(page.getByText("1 قيد الانتظار · 1 إجمالاً", { exact: true })).toBeVisible();
    await expect(page.getByText("FICTIVE-SCOPE-71", { exact: true })).toBeVisible();
    await expect(page.getByText("FICTIVE-SCOPE-72", { exact: true })).toHaveCount(0);
    expect(JSON.stringify(state.recos)).toBe(before);
    expect(mutations).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});


test.describe("Ancien lot historique : absence de réimportation automatique", () => {
  for (const [role, lang] of [["admin", "fr"], ["ingenieur", "ar"], ["executant", "fr"]] as const) {
    test(`Liste fictive vide — ${role} ${lang}`, async ({ page }) => {
      const { state, pageErrors } = await setupMockSessionAndBackend(page, { role, lang });
      const mutations: string[] = [];
      page.on("request", (r) => { if (r.url().startsWith(MOCK_SUPABASE_ORIGIN + "/rest/v1/recommendations") && r.method() !== "GET") mutations.push(r.method()); });
      await gotoMain(page, "recommandations");
      await expect(page.getByText(lang === "ar" ? "0 قيد الانتظار · 0 إجمالاً" : "0 en attente · 0 au total", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /Importer Excel|استيراد Excel/ })).toHaveCount(0);
      if (role !== "executant") {
        await expect(page.getByText(lang === "ar" ? /تم إيقاف الاستيراد التلقائي للأرشيف/ : /L’ancien import automatique des archives est suspendu/)).toBeVisible();
      }
      if (role === "ingenieur") {
        await page.getByRole("button", { name: "جديدة", exact: true }).click();
        const form = page.getByRole("dialog").first();
        await expect(form).toBeVisible();
        await form.getByRole("button", { name: /إلغاء وإغلاق/i }).click();
        await expect(form).toBeHidden();
      } else {
        await expect(page.getByRole("button", { name: "Nouvelle", exact: true })).toHaveCount(0);
      }
      expect(state.recos).toEqual([]);
      expect(mutations).toEqual([]);
      expect(pageErrors).toEqual([]);
    });
  }
});

// Regression: complete reference stages are visible in the actual parcel Infos route.
// Fictitious backend only; neither the metadata nor any REST record is edited.
test.describe("Phases phénologiques de la fiche parcelle", () => {
  test("Admin FR : cycles olive, nectarine, pomme et réserve, sans écriture", async ({ page }) => {
    const { state, pageErrors } = await setupMockSessionAndBackend(page, { lang: "fr", role: "admin" });
    const mutations: string[] = [];
    page.on("request", r => {
      if (r.url().startsWith(MOCK_SUPABASE_ORIGIN + "/rest/v1/") && ["POST", "PATCH", "PUT", "DELETE"].includes(r.method())) mutations.push(r.method() + " " + new URL(r.url()).pathname);
    });
    // Fresh autonomous route: do not rely on TabsLayout having mounted before.
    await gotoMain(page, "parcelle/p1");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await page.getByRole("link", {name:"Retour",exact:true}).click();
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await gotoMain(page, "parcelles");
    await page.getByRole("link", {name: /^OLIVIER P2/}).click();
    await expect(page.getByRole("heading", {name: "Parcelle : OLIVIER P2"})).toBeVisible();
    const region = page.getByRole("region", {name: "Phases phénologiques"});
    await expect(region.locator("[data-phase-code]")).toHaveCount(14);
    await expect(region.locator('[data-phase-code="chute_feuilles"]')).toHaveCount(0);
    await expect(region.getByRole("heading", {name: /Ferkani/})).toBeVisible();
    await expect(page.getByRole("button", {name: "Modifier", exact: true})).toBeVisible();
    await expect(region.getByText(/Aucun calendrier réel n'est déduit/)).toBeVisible();
    for(const [id, count, drop] of [["p1",7,0],["p3",7,0],["p4",14,0],["nablara",8,1],["redix25",8,1],["pommier1",24,3],["pommier2",24,3],["p9",0,0],["brisevent",0,0]] as const){
      await gotoMain(page, "parcelle/" + id);
      await expect(region).toBeVisible();
      await expect(region.locator("[data-phase-code]")).toHaveCount(count);
      await expect(region.locator('[data-phase-code="chute_feuilles"]')).toHaveCount(drop);
    }
    expect(state.recos).toEqual([]);
    expect(state.moduleRecords).toEqual([]);
    expect(mutations).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
  test("Ingénieur AR : cycles en arabe et pas de modification parcelle", async ({ page }) => {
    const { state, pageErrors } = await setupMockSessionAndBackend(page, {lang:"ar",role:"ingenieur"});
    const mutations: string[] = [];
    page.on("request", r => {
      if (r.url().startsWith(MOCK_SUPABASE_ORIGIN + "/rest/v1/") && ["POST","PATCH","PUT","DELETE"].includes(r.method())) mutations.push(r.method()+" "+new URL(r.url()).pathname);
    });
    await gotoMain(page,"parcelle/pommier2");
    const region=page.getByRole("region",{name:"المراحل الفينولوجية"});
    await expect(region).toBeVisible();
    await expect(region.locator("[data-phase-code]")).toHaveCount(24);
    await expect(region.getByText("تساقط الأوراق",{exact:true})).toHaveCount(3);
    await expect(page.getByRole("button",{name:"Modifier",exact:true})).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("dir","rtl");
    await expect(page.locator("html")).toHaveAttribute("lang","ar");
    await page.getByRole("link",{name:"Retour",exact:true}).click();
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.locator("html")).toHaveAttribute("dir","rtl");
    await expect(page.locator("html")).toHaveAttribute("lang","ar");
    expect(state.recos).toEqual([]);
    expect(state.moduleRecords).toEqual([]);
    expect(mutations).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
  test("Exécutant : fiche terrain existante, sans élargissement de droits", async ({ page }) => {
    const {state,pageErrors}=await setupMockSessionAndBackend(page,{lang:"fr",role:"executant"});
    const mutations: string[] = [];
    page.on("request", r => {
      if(r.url().startsWith(MOCK_SUPABASE_ORIGIN + "/rest/v1/") && ["POST","PATCH","PUT","DELETE"].includes(r.method())) mutations.push(r.method()+" "+new URL(r.url()).pathname);
    });
    await gotoMain(page,"parcelle/p2");
    await expect(page.getByRole("heading",{name:"OLIVIER P2",exact:true})).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("dir","ltr");
    await expect(page.locator("html")).toHaveAttribute("lang","fr");
    await expect(page.getByRole("region",{name:"Phases phénologiques"})).toHaveCount(0);
    await expect(page.getByRole("button",{name:"Modifier",exact:true})).toHaveCount(0);
    expect(state.recos).toEqual([]);
    expect(state.moduleRecords).toEqual([]);
    expect(mutations).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
