import { type Note, normalizeProfile } from "@wn/shared";
import type { Requests, RequestType, Response } from "../lib/messages.ts";
import { loadSettings, normalizeServerUrl, parseGuid, saveSettings } from "../lib/settings.ts";
import { isHttpUrl } from "../lib/url-safe.ts";
import { type ApiConfig, createProfile, listProfiles, testConnection } from "./api-client.ts";
import { notifyChanged } from "./broadcast.ts";
import { db } from "./db-client.ts";
import {
  deleteAll,
  deleteNote,
  forUrl,
  importNotes,
  saveDraft,
  undeleteNote,
} from "./notes-service.ts";
import { getSyncState, runSync, withSyncPaused } from "./sync.ts";

type Handler<T extends RequestType> = (
  req: Requests[T]["req"],
  sender: chrome.runtime.MessageSender,
) => Promise<Requests[T]["res"]>;

/** Messages only extension pages (options/popup) may send; content scripts run in web pages. */
export const PRIVILEGED: ReadonlySet<string> = new Set([
  "notes.export",
  "notes.import",
  "notes.deleteAll",
  "account.switch",
  "profiles.list",
  "profiles.create",
]);

export function isExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  const base = chrome.runtime.getURL("");
  return typeof sender.url === "string" && sender.url.startsWith(base);
}

async function apiConfig(serverUrl?: string): Promise<ApiConfig> {
  const s = await loadSettings();
  const url = normalizeServerUrl(serverUrl ?? s.serverUrl);
  if (!url) throw new Error("Enter a server URL first.");
  return { serverUrl: url, userId: s.userId, deviceId: s.deviceId };
}

const activeProfile = async (): Promise<string> => (await loadSettings()).profile;

const handlers: { [T in RequestType]: Handler<T> } = {
  "notes.forUrl": async ({ url }) => ({ notes: await forUrl(url) }),
  "notes.get": async ({ id }) => ({ note: await db("notes.get", { id }) }),
  "notes.save": async ({ draft }) => ({ note: await saveDraft(draft) }),
  "notes.delete": async ({ id }) => {
    await deleteNote(id);
    return { ok: true };
  },
  "notes.undelete": async ({ id }) => ({ note: await undeleteNote(id) }),
  // lists only ever show the active profile
  "notes.search": async ({ filter }) =>
    db("notes.search", { filter: { ...filter, profile: await activeProfile() }, now: Date.now() }),
  "notes.domains": async () => ({
    items: await db("notes.domains", { profile: await activeProfile() }),
  }),
  "notes.tags": async () => ({ items: await db("notes.tags", { profile: await activeProfile() }) }),
  "notes.import": ({ notes }) => importNotes(notes),
  "notes.export": async () => ({ notes: await db("notes.exportAll", {}) }),
  "notes.deleteAll": async () => ({ count: await deleteAll() }),
  "sync.now": () => runSync(true),
  "sync.state": () => getSyncState(),
  "server.test": async ({ serverUrl }) => {
    const s = await loadSettings();
    return testConnection({
      serverUrl: normalizeServerUrl(serverUrl),
      userId: s.userId,
      deviceId: s.deviceId,
    });
  },
  "account.switch": async ({ userId, mode }) => {
    const id = parseGuid(userId);
    if (!id) throw new Error("That is not a valid ID.");
    const s = await loadSettings();
    if (id === s.userId) throw new Error("This is already your ID.");
    await withSyncPaused(async () => {
      if (mode === "discard") {
        await db("notes.resetForIdentity", { mode: "discard" });
        await db("meta.set", { key: "syncIdentity", value: `${id}|${s.serverUrl}` });
      }
      await db("meta.resetSyncCursors", {});
      await saveSettings({ userId: id });
    });
    notifyChanged([], "sync");
    return { ok: true };
  },
  "profiles.list": async ({ serverUrl }) => {
    const r = await listProfiles(await apiConfig(serverUrl));
    return { items: Array.isArray(r?.items) ? r.items : [] };
  },
  "profiles.create": async ({ name, serverUrl }) => {
    const n = normalizeProfile(name);
    if (!n) throw new Error("Use 1 to 50 lowercase letters, digits, - or _.");
    return createProfile(await apiConfig(serverUrl), n);
  },
  "tab.setBadge": async ({ count }, sender) => {
    const tabId = sender.tab?.id;
    if (tabId !== undefined) {
      await chrome.action.setBadgeText({
        tabId,
        text: count > 0 ? (count > 99 ? "99+" : String(count)) : "",
      });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#0f1115" });
      await chrome.action.setBadgeTextColor?.({ tabId, color: "#ffffff" });
    }
    return { ok: true };
  },
  "ui.openOptions": async ({ hash }) => {
    if (hash) {
      await chrome.tabs.create({
        url: `${chrome.runtime.getURL("src/options/index.html")}${hash}`,
      });
    } else {
      await chrome.runtime.openOptionsPage();
    }
    return { ok: true };
  },
  "ui.openUrl": async ({ url, noteId, newTab }, sender) => {
    if (!isHttpUrl(url)) throw new Error("Only http(s) pages can be opened.");
    if (noteId) {
      await chrome.storage.session.set({ "wn.pendingOpen": { noteId, url, at: Date.now() } });
    }
    if (!newTab && sender.tab?.id !== undefined) await chrome.tabs.update(sender.tab.id, { url });
    else await chrome.tabs.create({ url });
    return { ok: true };
  },
  "debug.dbRoundTrip": async () => {
    const s = await loadSettings();
    const now = new Date().toISOString();
    const note: Note = {
      id: crypto.randomUUID(),
      domain: "debug.local",
      matchMode: "domain",
      matchKey: "debug.local",
      url: "https://debug.local/",
      pageTitle: "debug",
      body: "debug round trip",
      tags: [],
      anchor: null,
      isTodo: false,
      isDone: false,
      remindAt: null,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      version: 1,
      deviceId: s.deviceId,
      seq: null,
      profile: s.profile,
    };
    await db("notes.put", { note, dirty: false });
    const res = await db("notes.search", {
      filter: { domain: "debug.local", profile: s.profile },
      now: Date.now(),
    });
    return { count: res.total, id: note.id };
  },
};

export function handleMessage(
  msg: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (r: Response<unknown>) => void,
): boolean {
  const m = msg as { type?: string; target?: string } | null;
  if (!m || typeof m.type !== "string" || m.target === "offscreen") return false;
  const handler = (handlers as Record<string, Handler<RequestType> | undefined>)[m.type];
  if (!handler) return false;
  if (PRIVILEGED.has(m.type) && !isExtensionPage(sender)) {
    sendResponse({
      ok: false,
      error: { code: "forbidden", message: "Not allowed from this context." },
    });
    return true;
  }
  handler(m as never, sender).then(
    (data) => sendResponse({ ok: true, data }),
    (e: unknown) =>
      sendResponse({
        ok: false,
        error: { code: "error", message: e instanceof Error ? e.message : String(e) },
      }),
  );
  return true;
}
