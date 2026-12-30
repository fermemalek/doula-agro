import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_E2E_PORT || "4173");

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  globalTimeout: 240_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } } : {}),
    locale: "fr-FR",
    timezoneId: "Africa/Algiers",
    serviceWorkers: "block",
    trace: "off",
    viewport: { width: 360, height: 800 },
  },
  projects: [
    {
      name: "chromium-mobile",
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 360, height: 800 },
      },
    },
  ],
  webServer: {
    command: `npx vite preview --port ${port} --host 127.0.0.1 --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
