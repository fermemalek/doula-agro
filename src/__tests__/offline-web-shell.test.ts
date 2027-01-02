import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const scope = "https://fermemalek.invalid/doula-agro/";
const paths = ["index.html", "assets/index-A.js", "assets/index-A.css", "logo.png"];
const integrity = Object.fromEntries(paths.map(p => [p, "sha256-YWJj"]));
const prefix = "doula-shell:" + scope + ":";
function setup({ failedInstall = false, networkStatus = 200, noAppClient = false } = {}) {
  const listeners = new Map<string, (e: any) => void>();
  const storage = new Map<string, Map<string, Response>>([
    [prefix + "old-version", new Map()],
    ["other-application", new Map()],
    ["doula-shell:https://fermemalek.invalid/different/:old", new Map()]
  ]);
  const cacheOpen = vi.fn(async (name: string) => {
    if (!storage.has(name)) storage.set(name, new Map());
    const values = storage.get(name)!;
    return {
      addAll: async (requests: Request[]) => {
        if (failedInstall) throw new Error("missing artifact");
        for (const r of requests) {
          expect(r.credentials).toBe("omit");
          expect(r.cache).toBe("reload");
          expect(r.redirect).toBe("error");
          expect(r.integrity).toBe(integrity[r.url.slice(scope.length)]);
          values.set(r.url, new Response("cached:" + r.url));
        }
      },
      match: async (url: string) => values.get(url)?.clone(),
    };
  });
  const deleted: string[] = [];
  const claim = vi.fn(async () => {});
  const network = vi.fn(async () => {
    if (!networkStatus) throw new TypeError("offline");
    return new Response("network", { status: networkStatus });
  });
  const appClient = { url: scope + "#/", postMessage: vi.fn() };
  const otherClient = { url: "https://fermemalek.invalid/elsewhere/", postMessage: vi.fn() };
  const openWindow = vi.fn();
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self: {
      __DOULA_SHELL__: { version: "new-version", paths, integrity },
      registration: { scope },
      clients: { claim, matchAll: async () => noAppClient ? [otherClient] : [appClient, otherClient], openWindow },
      addEventListener: (name: string, cb: (event: any) => void) => listeners.set(name, cb),
    },
    caches: {
      open: cacheOpen,
      keys: async () => [...storage.keys()],
      delete: async (key: string) => { deleted.push(key); return storage.delete(key); },
    },
    fetch: network,
    Request, URL, AbortController, setTimeout, clearTimeout,
  });
  const run = async (name: string, e: Record<string, unknown> = {}) => {
    let p: Promise<unknown> | undefined;
    listeners.get(name)!({ ...e, waitUntil: (promise: Promise<unknown>) => { p = promise; } });
    await p;
  };
  const get = (url: string, method = "GET", mode = "cors") => {
    let p: Promise<Response> | undefined;
    listeners.get("fetch")!({ request: { url, method, mode }, respondWith: (promise: Promise<Response>) => { p = promise; } });
    return p;
  };
  return { storage, deleted, network, cacheOpen, claim, run, get, appClient, otherClient, openWindow };
}

describe("offline web shell static scope", () => {
  it("installs every allowed static file and only deletes the scope-specific old version", async () => {
    const w = setup();
    await w.run("install");
    expect([...w.storage.get(prefix + "new-version")!.keys()]).toEqual(paths.map(p => scope + p));
    await w.run("activate");
    expect(w.deleted).toEqual([prefix + "old-version"]);
    expect(w.storage.has("other-application")).toBe(true);
    expect(w.storage.has("doula-shell:https://fermemalek.invalid/different/:old")).toBe(true);
    expect(w.claim).toHaveBeenCalledOnce();
  });
  it("an incomplete install rejects without claiming clients or discarding the previous cache", async () => {
    const w = setup({ failedInstall: true });
    await expect(w.run("install")).rejects.toThrow("missing artifact");
    expect(w.claim).not.toHaveBeenCalled();
    expect(w.storage.has(prefix + "old-version")).toBe(true);
  });
  it("reopens the root/index with a version query offline and serves hashed assets", async () => {
    const w = setup({ networkStatus: 0 });
    await w.run("install");
    const response = await w.get(scope + "?v=new#/login", "GET", "navigate");
    expect(await response!.text()).toBe("cached:" + scope + "index.html");
    expect(await (await w.get(scope + "index.html?x=1", "GET", "navigate"))!.text()).toBe("cached:" + scope + "index.html");
    expect(await (await w.get(scope + "assets/index-A.js"))!.text()).toBe("cached:" + scope + "assets/index-A.js");
    expect(await (await w.get(scope + "assets/index-A.css"))!.text()).toBe("cached:" + scope + "assets/index-A.css");
  });
  it("passes API, auth, upload, unknown and other-origin/scope requests through untouched", async () => {
    const w = setup();
    await w.run("install");
    for (const [url, method, mode] of [
      [scope + "rest/v1/private", "GET", "cors"],
      [scope + "auth/v1/token", "POST", "cors"],
      [scope + "assets/index-A.js?private=1", "GET", "cors"],
      [scope + "logo.png", "DELETE", "cors"],
      [scope + "unknown", "GET", "navigate"],
      ["https://prod.invalid/rest/v1/anything", "GET", "cors"],
      ["https://fermemalek.invalid/other/", "GET", "navigate"],
    ]) expect(w.get(url, method, mode)).toBeUndefined();
    expect(w.network).not.toHaveBeenCalled();
  });
  it("keeps the installed index and hashed assets of one version, even online", async () => {
    const w = setup();
    await w.run("install");
    expect(await (await w.get(scope, "GET", "navigate"))!.text()).toBe("cached:" + scope + "index.html");
    expect(w.network).not.toHaveBeenCalled();
    expect(await (await w.get(scope + "assets/index-A.js"))!.text()).toBe("cached:" + scope + "assets/index-A.js");
    expect(w.get(scope + "assets/index-B.js")).toBeUndefined();
  });
  it("when its cache is evicted, recovers online without storing the response", async () => {
    const w = setup();
    await w.run("install");
    w.storage.delete(prefix + "new-version");
    expect(await (await w.get(scope, "GET", "navigate"))!.text()).toBe("network");
    expect(w.storage.get(prefix + "new-version")!.size).toBe(0);
  });
  it("does not open a window or wake another app if no appropriate client exists", async () => {
    const w = setup({ noAppClient: true });
    await w.run("sync", { tag: "ff-offline-sync" });
    expect(w.appClient.postMessage).not.toHaveBeenCalled();
    expect(w.otherClient.postMessage).not.toHaveBeenCalled();
    expect(w.openWindow).not.toHaveBeenCalled();
  });
  it("notifies only this app's controlled clients on sync", async () => {
    const w = setup();
    await w.run("sync", { tag: "ff-offline-sync" });
    expect(w.appClient.postMessage).toHaveBeenCalledWith({ type: "ff-offline-sync" });
    expect(w.otherClient.postMessage).not.toHaveBeenCalled();
    expect(w.openWindow).not.toHaveBeenCalled();
  });
});
