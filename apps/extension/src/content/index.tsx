import { normalizeUrl, type SyncState } from "@wn/shared";
import { createRoot } from "react-dom/client";
import { rpc } from "../lib/messages.ts";
import {
  type ExtSettings,
  loadPositions,
  loadSettings,
  mergeSettings,
  PENDING_OPEN_KEY,
  POSITIONS_KEY,
  SETTINGS_KEY,
  SYNC_STATE_KEY,
} from "../lib/settings.ts";
import {
  currentSelectionRange,
  newPageNote,
  newSelectionNote,
  newSiteNote,
  openAllNotes,
  primaryAction,
  trackSelection,
} from "./actions.ts";
import { isInsideHost } from "./anchoring/capture.ts";
import { anchors } from "./anchoring/controller.ts";
import { HOST_TAG } from "./anchoring/text-index.ts";
import { App } from "./components/App.tsx";
import { installKeyGuard } from "./key-guard.ts";
import { contextAlive, listenToBackground } from "./messaging.ts";
import { installStyles } from "./shadow-styles.ts";
import { getState, useStore } from "./store.ts";
import css from "./styles.css?inline";
import { watchUrl } from "./url-watch.ts";

function boot(): void {
  if (window.top !== window) return;
  if (!/^https?:$/.test(location.protocol)) return;
  // A previous (now orphaned) copy of the script may have left its host behind.
  for (const old of document.querySelectorAll(HOST_TAG)) old.remove();

  const host = document.createElement(HOST_TAG);
  host.setAttribute(
    "style",
    "all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;",
  );
  document.documentElement.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });
  installStyles(shadow, css);

  const mount = document.createElement("div");
  mount.id = "wn-app";
  mount.className = "wn-root";
  mount.style.pointerEvents = "none";
  shadow.appendChild(mount);

  // Keep page shortcuts (GitHub "s", YouTube "k", ...) from firing while typing in our UI.
  const removeKeyGuard = installKeyGuard(host);

  // Re-append the host only if the page removes it (re-appending whenever something follows it
  // loops with other scripts that also append last, and blurs the editor).
  const keepLast = new MutationObserver(() => {
    if (!host.isConnected) document.documentElement.appendChild(host);
  });
  keepLast.observe(document.documentElement, { childList: true });

  const applyTheme = (s: ExtSettings) => {
    if (s.theme === "system") host.removeAttribute("data-theme");
    else host.setAttribute("data-theme", s.theme);
  };

  createRoot(mount).render(<App />);

  const cleanups: (() => void)[] = [];
  const dispose = () => {
    for (const c of cleanups) c();
    anchors.destroy();
    keepLast.disconnect();
    removeKeyGuard();
    host.remove();
  };

  // ---- data flow ----
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let refreshing = false;
  let rerun = false;

  const refreshNotes = async (): Promise<void> => {
    if (!contextAlive()) return dispose();
    if (refreshing) {
      rerun = true;
      return;
    }
    refreshing = true;
    rerun = false;
    const href = location.href;
    try {
      const { notes } = await rpc("notes.forUrl", { url: href });
      // The page navigated while the request was in flight: this result belongs to the old URL.
      if (href !== location.href) {
        rerun = true;
        return;
      }
      getState().set({ pageNotes: notes, notesLoaded: true });
      anchors.setNotes(notes);
      void rpc("tab.setBadge", { count: notes.length }).catch(() => {});
      await checkPendingOpen();
    } catch (e) {
      if (!contextAlive() || String(e).includes("context invalidated")) dispose();
    } finally {
      refreshing = false;
      if (rerun) {
        rerun = false;
        void refreshNotes();
      }
    }
  };
  const scheduleRefresh = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => void refreshNotes(), 300);
  };

  const checkPendingOpen = async () => {
    try {
      const v = (await chrome.storage.session.get(PENDING_OPEN_KEY))[PENDING_OPEN_KEY] as
        | { noteId: string; url: string; at: number }
        | undefined;
      if (!v || Date.now() - v.at > 60_000) return;
      const a = normalizeUrl(v.url)?.noQuery;
      const b = normalizeUrl(location.href)?.noQuery;
      if (!a || a !== b) return;
      await chrome.storage.session.remove(PENDING_OPEN_KEY);
      getState().openEditor({ kind: "existing", noteId: v.noteId });
    } catch {
      /* session storage not accessible: ignore */
    }
  };

  const onUrlChange = (url: string) => {
    const n = normalizeUrl(url);
    getState().set({
      url,
      host: n?.host ?? location.host,
      pageNotes: [],
      anchorStatus: {},
      pill: null,
    });
    getState().closeEditor();
    anchors.reset();
    void refreshNotes();
  };
  cleanups.push(watchUrl(onUrlChange));
  cleanups.push(trackSelection());

  // settings / positions / sync state
  const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== "local") return;
    const s = changes[SETTINGS_KEY]?.newValue;
    if (s) {
      const merged = mergeSettings(s, { userId: "", deviceId: "" });
      getState().set({ settings: merged });
      applyTheme(merged);
    }
    if (changes[POSITIONS_KEY])
      void loadPositions().then((positions) => getState().set({ positions }));
    if (changes[SYNC_STATE_KEY])
      getState().set({
        syncState: (changes[SYNC_STATE_KEY]?.newValue as SyncState | undefined) ?? null,
      });
  };
  chrome.storage.onChanged.addListener(onStorage);
  cleanups.push(() => chrome.storage.onChanged.removeListener(onStorage));

  // background -> tab messages
  cleanups.push(
    listenToBackground((m) => {
      const s = getState();
      switch (m.type) {
        case "ui.toggleOverlay":
          if (s.settings.disabledHosts.includes(s.host)) s.openSheet("settings");
          else if (s.editor) s.closeEditor();
          else primaryAction();
          break;
        case "ui.newNote":
          if (m.kind === "page") newPageNote();
          else if (m.kind === "site") newSiteNote();
          else newSelectionNote(currentSelectionRange());
          break;
        case "ui.openNote":
          s.openEditor({ kind: "existing", noteId: m.id });
          break;
        case "ui.openPanel":
          if (m.panel === "allNotes") openAllNotes(s.pageNotes.length ? "page" : "all");
          else s.openSheet("settings");
          break;
        case "notes.changed":
          scheduleRefresh();
          break;
      }
    }),
  );

  // selection pill
  const updatePill = () => {
    const s = getState();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed || s.editor) {
      if (s.pill) s.set({ pill: null });
      return;
    }
    const r = sel.getRangeAt(0);
    if (isInsideHost(r.commonAncestorContainer)) return;
    const rects = [...r.getClientRects()].filter((x) => x.width > 0);
    const last = rects[rects.length - 1];
    if (!last || !r.toString().trim()) return;
    const y = last.top - 8 - 32 < 8 ? last.bottom + 8 : last.top - 8 - 32;
    s.set({ pill: { x: last.right, y, range: r.cloneRange() } });
  };
  const onSelChange = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      if (getState().pill) getState().set({ pill: null });
    }
  };
  document.addEventListener("mouseup", updatePill);
  document.addEventListener("keyup", (e) => e.shiftKey && updatePill());
  document.addEventListener("selectionchange", onSelChange);
  cleanups.push(() => {
    document.removeEventListener("mouseup", updatePill);
    document.removeEventListener("selectionchange", onSelChange);
  });

  const onFullscreen = () => getState().set({ fullscreen: !!document.fullscreenElement });
  document.addEventListener("fullscreenchange", onFullscreen);
  cleanups.push(() => document.removeEventListener("fullscreenchange", onFullscreen));

  // ---- init ----
  (async () => {
    try {
      const [settings, positions, st] = await Promise.all([
        loadSettings(),
        loadPositions(),
        chrome.storage.local.get(SYNC_STATE_KEY),
      ]);
      const n = normalizeUrl(location.href);
      useStore.setState({
        settings,
        positions,
        syncState: (st[SYNC_STATE_KEY] as SyncState | undefined) ?? null,
        host: n?.host ?? location.host,
        url: location.href,
        ready: true,
      });
      applyTheme(settings);
      anchors.reset();
      await refreshNotes();
    } catch {
      dispose();
    }
  })();
}

boot();
