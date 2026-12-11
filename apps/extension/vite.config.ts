import { resolve } from "node:path";
import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import manifest from "./manifest.config.ts";

const firefox = process.env.TARGET === "firefox";

export default defineConfig(({ mode }) => {
  const outDir =
    process.env.OUT_DIR ??
    resolve(import.meta.dirname, "../../dist", firefox ? "extension-firefox" : "extension");
  const poll = process.env.VITE_WATCH_POLL === "1";
  return {
    plugins: [react(), crx({ manifest: manifest as never })],
    optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
    worker: { format: "es" },
    server: { port: 5174, strictPort: true, cors: true, hmr: { port: 5174 } },
    build: {
      outDir,
      emptyOutDir: true,
      sourcemap: mode === "development",
      target: "chrome120",
      rollupOptions: {
        input: {
          offscreen: resolve(import.meta.dirname, "src/offscreen/offscreen.html"),
        },
      },
      ...(poll ? { watch: { watcher: { usePolling: true, pollInterval: 300 } } } : {}),
    },
  };
});
