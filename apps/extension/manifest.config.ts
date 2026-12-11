import { defineManifest } from "@crxjs/vite-plugin";
import pkg from "./package.json" with { type: "json" };

const firefox = process.env.TARGET === "firefox";

export default defineManifest(() => {
  const permissions = [
    "storage",
    "unlimitedStorage",
    "alarms",
    "notifications",
    "contextMenus",
    "scripting",
    ...(firefox ? [] : ["offscreen"]),
  ];
  return {
    manifest_version: 3,
    name: "Website Notes",
    version: pkg.version,
    description: "Sticky markdown notes on any web page, synced to your own server.",
    minimum_chrome_version: "120",
    icons: {
      16: "icons/icon-16.png",
      32: "icons/icon-32.png",
      48: "icons/icon-48.png",
      128: "icons/icon-128.png",
    },
    action: {
      default_title: "Website Notes",
      default_icon: { 16: "icons/icon-16.png", 32: "icons/icon-32.png" },
    },
    background: firefox
      ? { scripts: ["src/background/index.ts"], type: "module" }
      : { service_worker: "src/background/index.ts", type: "module" },
    content_scripts: [
      {
        matches: ["http://*/*", "https://*/*"],
        js: ["src/content/index.tsx"],
        run_at: "document_idle",
        all_frames: false,
      },
    ],
    options_ui: { page: "src/options/index.html", open_in_tab: true },
    permissions,
    host_permissions: ["<all_urls>"],
    // sqlite-wasm runs in the offscreen document / worker; MV3's default CSP forbids compiling wasm.
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
    },
    commands: {
      "new-note": {
        suggested_key: { default: "Alt+Shift+M" },
        description: "New note on this page (uses selection if any)",
      },
      "open-panel": {
        suggested_key: { default: "Alt+Shift+N" },
        description: "Show all notes",
      },
    },
    ...(firefox
      ? {
          browser_specific_settings: {
            gecko: { id: "website-notes@local", strict_min_version: "140.0" },
          },
        }
      : {}),
  } as never;
});
