import { DEFAULT_PROFILE } from "@wn/shared";
import { loadSettings, SETTINGS_KEY } from "../lib/settings.ts";
import { ensureAlarms, onAlarm } from "./alarms.ts";
import { notifyChanged } from "./broadcast.ts";
import { createContextMenus, onContextMenuClicked } from "./context-menus.ts";
import { db } from "./db-client.ts";
import { saveDraft, setHooks } from "./notes-service.ts";
import { fireMissed, NOTIFICATION_PREFIX, openNotePage, reschedule } from "./reminders.ts";
import { handleMessage } from "./router.ts";
import { runSync, runSyncAfterCurrent, schedule, setRescheduleHook } from "./sync.ts";

void chrome.storage.session.setAccessLevel?.({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" });
setHooks({ reminders: { reschedule }, sync: { schedule } });
setRescheduleHook(reschedule);

function sendToTab(tab: chrome.tabs.Tab | undefined, msg: object): Promise<boolean> {
  if (tab?.id === undefined) return Promise.resolve(false);
  return chrome.tabs.sendMessage(tab.id, msg).then(
    () => true,
    () => false,
  );
}

async function injectContentScripts(): Promise<void> {
  const files = chrome.runtime.getManifest().content_scripts?.[0]?.js;
  if (!files?.length) return;
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  for (const t of tabs) {
    if (t.id === undefined) continue;
    await chrome.scripting.executeScript({ target: { tabId: t.id }, files }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  await loadSettings(); // creates ids + defaults on first run
  createContextMenus();
  await ensureAlarms();
  if (details.reason === "install") {
    await injectContentScripts();
    await chrome.tabs.create({ url: chrome.runtime.getURL("src/options/index.html?onboarding=1") });
  } else {
    await reschedule().catch(() => {});
    await fireMissed().catch(() => {});
  }
});

chrome.runtime.onStartup.addListener(async () => {
  createContextMenus();
  await ensureAlarms();
  await reschedule().catch(() => {});
  await fireMissed().catch(() => {});
  schedule("startup");
});

chrome.runtime.onMessage.addListener(handleMessage);
chrome.alarms.onAlarm.addListener((a) => void onAlarm(a));
chrome.contextMenus.onClicked.addListener(onContextMenuClicked);

chrome.commands.onCommand.addListener(async (command, tab) => {
  const t = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (command === "new-note") await sendToTab(t, { type: "ui.newNote", kind: "selection" });
  else if (command === "open-panel")
    await sendToTab(t, { type: "ui.openPanel", panel: "allNotes" });
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!(await sendToTab(tab, { type: "ui.toggleOverlay" }))) await chrome.runtime.openOptionsPage();
});

chrome.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith(NOTIFICATION_PREFIX)) return;
  await openNotePage(id.slice(NOTIFICATION_PREFIX.length));
  chrome.notifications.clear(id);
});

chrome.notifications.onButtonClicked.addListener(async (id, button) => {
  if (!id.startsWith(NOTIFICATION_PREFIX)) return;
  const noteId = id.slice(NOTIFICATION_PREFIX.length);
  if (button === 0) await openNotePage(noteId);
  else if (button === 1) {
    const n = await db("notes.get", { id: noteId });
    if (n && !n.deletedAt) await saveDraft({ ...n, isTodo: true, isDone: true });
  }
  chrome.notifications.clear(id);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[SETTINGS_KEY]) return;
  const o = changes[SETTINGS_KEY].oldValue as Record<string, unknown> | undefined;
  const n = changes[SETTINGS_KEY].newValue as Record<string, unknown> | undefined;
  if (!n) return;
  if (
    !o ||
    o.serverUrl !== n.serverUrl ||
    o.userId !== n.userId ||
    o.syncEnabled !== n.syncEnabled
  ) {
    void runSync();
  }
  if (!o || o.syncIntervalMin !== n.syncIntervalMin) {
    chrome.alarms.create("sync", { periodInMinutes: Number(n.syncIntervalMin) || 5 });
  }
  if (!o || o.showReminders !== n.showReminders) void reschedule().catch(() => {});
  // Profile switch: tabs re-query (lists are scoped to the active profile), reminders follow the
  // profile, and the new profile pulls from its own cursor (after a sync still running for the old one).
  if (o && (o.profile ?? DEFAULT_PROFILE) !== (n.profile ?? DEFAULT_PROFILE)) {
    notifyChanged(["*"], "sync");
    void reschedule().catch(() => {});
    void runSyncAfterCurrent();
  }
});
