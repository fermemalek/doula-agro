/* Static application shell and existing background-sync wake-ups.
 * The build injects an exact, content-addressed allowlist; no API/data
 * response is added to Cache Storage. The worker is not used by the APK.
 */
const manifest = self.__DOULA_SHELL__;
const scope = new URL(self.registration.scope);
const cachePrefix = "doula-shell:" + scope.href + ":";
const cacheName = manifest ? cachePrefix + manifest.version : "";
const indexUrl = new URL("index.html", scope).href;
const staticUrls = new Set((manifest?.paths ?? []).map(path => new URL(path, scope).href));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    if (!manifest?.version || !staticUrls.has(indexUrl)) throw new Error("Offline shell manifest missing");
    const cache = await caches.open(cacheName);
    // addAll writes atomically. Failure leaves the preceding active worker intact.
    // Fetch verifies each response against the build's SHA-256 before adding
    // any of them, so a CDN/deployment skew cannot poison this build's cache.
    await cache.addAll(manifest.paths.map(path => {
      const integrity = manifest.integrity?.[path];
      if (!integrity?.startsWith("sha256-")) throw new Error("Offline shell integrity missing");
      return new Request(new URL(path, scope), {
        method: "GET", cache: "reload", credentials: "omit", redirect: "error", integrity,
      });
    }));
    // Do not skipWaiting: live tabs may still use an older hashed bundle.
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function navigation(request) {
  // This is a public static shell, not an auth response. Keep each active
  // worker on its own build until its successor has atomically installed.
  const saved = await (await caches.open(cacheName)).match(indexUrl);
  if (saved) return saved;
  // If browser storage was evicted, a fresh online visit can recover normally.
  return fetch(request);
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  if (request.mode === "navigate" &&
      (url.pathname === scope.pathname || url.pathname === new URL(indexUrl).pathname)) {
    event.respondWith(navigation(request));
    return;
  }
  // Exact immutable build allowlist; unknown URLs, query params, APIs, uploads,
  // signed URLs and external resources remain on their usual network path.
  if (staticUrls.has(url.href) && url.href !== indexUrl) {
    event.respondWith((async () =>
      (await (await caches.open(cacheName)).match(url.href)) ?? fetch(request))());
  }
});

async function notifyClients() {
  const clientsList = (await self.clients.matchAll({ type: "window", includeUncontrolled: false }))
    .filter(client => {
      const url = new URL(client.url);
      return url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
    });
  for (const client of clientsList) client.postMessage({ type: "ff-offline-sync" });
  // No automatic opening of another window: the existing journal remains
  // pending until a user opens an appropriate app session.
}
self.addEventListener("sync", event => {
  if (event.tag === "ff-offline-sync") event.waitUntil(notifyClients());
});
self.addEventListener("periodicsync", event => {
  if (event.tag === "ff-offline-sync") event.waitUntil(notifyClients());
});
