import { defineConfig, type Plugin } from "vite";
import { createHash } from "node:crypto";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { componentTagger } from "lovable-tagger";
import fs from "fs";
import path from "path";
import { execSync } from "child_process";

const googleServicesPath = path.resolve(__dirname, "android/app/google-services.json");
const hasFirebaseAndroid =
  fs.existsSync(googleServicesPath) && fs.statSync(googleServicesPath).size > 0;

const pkgJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, "package.json"), "utf-8"));
const appVersion: string = pkgJson.version || "1.0.0";

function resolveGitHash(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "local";
  }
}

const appGitHash = resolveGitHash();
const appBuildDate = new Date().toISOString();

/**
 * Build-time static shell list: only emitted assets and explicit public UI
 * files. Do not discover/copy runtime responses or farm record endpoints.
 */
function offlineShellPlugin(): Plugin {
  return {
    name: "doula-offline-shell",
    apply: "build",
    writeBundle(options, bundle) {
      const dir = path.resolve(__dirname, options.dir ?? "dist");
      const workerPath = path.join(dir, "sw.js");
      // Android uses embedded dist. An earlier APK may still have registered
      // /sw.js; replace that legacy worker with an inert pass-through worker.
      if (process.env.npm_lifecycle_event === "build:mobile") {
        fs.writeFileSync(workerPath, `self.addEventListener("install", e => e.waitUntil(self.skipWaiting()));\nself.addEventListener("activate", e => e.waitUntil(self.clients.claim()));\n`);
        return;
      }
      const worker = fs.readFileSync(workerPath, "utf8");
      const paths = [...new Set([
        "index.html",
        "manifest.webmanifest",
        "favicon.ico",
        "apple-touch-icon.png",
        "pwa-192x192.png",
        "pwa-512x512.png",
        "logo.png",
        ...Object.keys(bundle).filter(name => name.startsWith("assets/") && !name.endsWith(".map")),
      ])].sort();
      const hash = createHash("sha256").update(worker);
      const integrity: Record<string, string> = {};
      for (const file of paths) {
        const bytes = fs.readFileSync(path.join(dir, file));
        integrity[file] = "sha256-" + createHash("sha256").update(bytes).digest("base64");
        hash.update(file).update("\0").update(bytes).update("\0");
      }
      fs.writeFileSync(workerPath,
        `self.__DOULA_SHELL__ = ${JSON.stringify({ version: hash.digest("hex"), paths, integrity })};\n${worker}`);
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: "./",
  define: {
    __HAS_FIREBASE_ANDROID__: JSON.stringify(hasFirebaseAndroid),
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_GIT_HASH__: JSON.stringify(appGitHash),
    __APP_BUILD_DATE__: JSON.stringify(appBuildDate),
  },
  server: {
    host: "::",
    port: 8080,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  plugins: [
    react(),
    tailwindcss(),
    tsconfigPaths(),
    offlineShellPlugin(),
    mode === "development" && componentTagger(),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
