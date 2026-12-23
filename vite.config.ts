import { defineConfig } from "vite";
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
    mode === "development" && componentTagger(),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
