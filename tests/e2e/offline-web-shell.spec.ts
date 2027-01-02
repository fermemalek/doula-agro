import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { AddressInfo } from "node:net";

test.use({ serviceWorkers: "allow" });

// Explicitly run only with a fictitious backend build. The local server exposes
// the same subpath as GitHub Pages, but has no connection to the farm.
test("PWA static shell reopens a previously cached GitHub Pages subpath after network cut", async ({ browser }) => {
  const root = resolve("dist");
  const worker = await readFile(resolve(root, "sw.js"), "utf8");
  const manifest = JSON.parse(worker.split("\n")[0].replace(/^self\.__DOULA_SHELL__ = /, "").replace(/;$/, ""));
  const js = manifest.paths.find((p: string) => /^assets\/index-.*\.js$/.test(p));
  expect(await readFile(resolve(root, js), "utf8")).toContain("https://ag-webfix.invalid");
  const received: string[] = [];
  let deploymentSkew = false;
  const prefix = "/doula-agro/";
  const server = createServer(async (req, res) => {
    const path = new URL(req.url || "/", "http://localhost").pathname;
    received.push(path);
    if (!path.startsWith(prefix)) { res.writeHead(404).end(); return; }
    const rel = path.slice(prefix.length) || "index.html";
    if (!manifest.paths.includes(rel) && rel !== "sw.js") { res.writeHead(404).end(); return; }
    const ext = rel.split(".").pop()!;
    const types: Record<string,string> = { js:"text/javascript", css:"text/css", html:"text/html", png:"image/png", ico:"image/x-icon", webmanifest:"application/manifest+json" };
    try {
      const bytes = deploymentSkew && rel === "sw.js"
        ? worker.replace(manifest.version, "fixture-skewed-deployment")
        : deploymentSkew && rel === "index.html" ? "<!doctype html><html>different build</html>"
        : await readFile(resolve(root, rel));
      res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream", "Cache-Control":"no-store" }).end(bytes);
    }
    catch { res.writeHead(404).end(); }
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const appUrl = origin + prefix;
  const context = await browser.newContext({ serviceWorkers: "allow" });
  try {
    await context.route("**/*", route => route.request().url().startsWith(appUrl) ? route.continue() : route.abort());
    const page = await context.newPage();
    await page.goto(appUrl + "?v=fixture#/login");
    await expect(page.getByRole("heading", { name: "Doula Agro" })).toBeVisible();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(appUrl);
    const cache = await page.evaluate(async () => {
      const keys = await caches.keys();
      const installed = keys.find(key => key.startsWith("doula-shell:"))!;
      return { keys, entries: (await (await caches.open(installed)).keys()).map(req => req.url).sort() };
    });
    expect(cache.entries).toEqual(manifest.paths.map((p: string) => appUrl + p).sort());
    expect(received).toContain(prefix + "sw.js");
    expect(received).not.toContain("/sw.js");
    // Simulate CDN deployment skew: new worker but a different index than its
    // integrity manifest. Native browser Fetch must reject installation and
    // leave our original active shell intact.
    deploymentSkew = true;
    const updateResult = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const active = registration.active;
      const updated = new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("No update state")), 10000);
        function observe() {
          const next = registration.installing;
          if (!next) return;
          function checked() {
            if (["redundant", "installed", "activated"].includes(next!.state)) {
              clearTimeout(timer); resolve(next!.state);
            }
          }
          next.addEventListener("statechange", checked); checked();
        }
        registration.addEventListener("updatefound", observe);
      });
      await registration.update();
      return {state: await updated, oldStillActive: registration.active === active};
    });
    expect(updateResult).toEqual({ state: "redundant", oldStillActive: true });
    await page.close();
    server.closeAllConnections();
    await new Promise<void>(r => server.close(() => r()));
    await context.setOffline(true);
    const reopen = await context.newPage();
    await reopen.goto(appUrl + "?v=fixture#/login");
    await expect(reopen.getByRole("heading", { name: "Doula Agro" })).toBeVisible();
    // A cached app shell gives no new access to authenticated business data.
    expect(await reopen.evaluate(() => navigator.onLine)).toBe(false);
    const firstVisit = await browser.newContext({ offline: true, serviceWorkers:"allow" });
    try {
      const fresh = await firstVisit.newPage();
      await expect(fresh.goto(appUrl)).rejects.toThrow();
    } finally { await firstVisit.close(); }
  } finally {
    await context.close();
    if (server.listening) { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
  }
});
