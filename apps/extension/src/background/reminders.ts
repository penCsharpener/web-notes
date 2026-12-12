import { deriveTitle, EXPIRY_GRACE_DAYS, type Note, toPlainSnippet } from "@wn/shared";
import { loadSettings, PENDING_OPEN_KEY } from "../lib/settings.ts";
import { isHttpUrl } from "../lib/url-safe.ts";
import { db } from "./db-client.ts";

const DAY = 86_400_000;
const PREFIX = "reminder:";
export const NOTIFICATION_PREFIX = "note:";
const isFirefox = (): boolean => typeof chrome.offscreen === "undefined";

/** Make the set of `reminder:*` alarms equal to the reminders due in the next 30 days. */
export async function reschedule(): Promise<void> {
  const now = Date.now();
  const { profile } = await loadSettings();
  const due = await db("notes.reminders", { from: now, to: now + 30 * DAY, limit: 200, profile });
  const want = new Map(due.map((r) => [PREFIX + r.id, r.remindAt]));
  const existing = await chrome.alarms.getAll();
  for (const a of existing) {
    if (!a.name.startsWith(PREFIX)) continue;
    const when = want.get(a.name);
    if (when === undefined || Math.abs(a.scheduledTime - when) > 1000)
      await chrome.alarms.clear(a.name);
    else want.delete(a.name);
  }
  for (const [name, when] of want) chrome.alarms.create(name, { when });
}

export async function fireReminder(id: string): Promise<void> {
  const settings = await loadSettings();
  const note = await db("notes.get", { id });
  if (!note || note.deletedAt || !note.remindAt || !settings.showReminders) return;
  if (note.profile !== settings.profile) return; // only reminders of this browser's profile
  if (
    Math.abs(Date.now() - Date.parse(note.remindAt)) > 60_000 &&
    Date.parse(note.remindAt) > Date.now()
  )
    return;
  if (note.isTodo && note.isDone) return;
  await notify(note);
}

async function notify(note: Note): Promise<void> {
  const options: chrome.notifications.NotificationCreateOptions = {
    type: "basic",
    iconUrl: "icons/icon-128.png",
    title: `Reminder: ${deriveTitle(note)}`,
    message: toPlainSnippet(note.body, 140) || note.domain,
    contextMessage: note.domain,
    priority: 1,
  };
  if (!isFirefox()) {
    options.requireInteraction = true;
    options.buttons = [{ title: "Open page" }, { title: "Mark done" }];
  }
  chrome.notifications.create(NOTIFICATION_PREFIX + note.id, options);
  await db("notes.markReminded", { id: note.id, at: Date.now() });
}

/** Startup and maintenance: fire reminders that were due while the browser was closed. */
export async function fireMissed(): Promise<void> {
  const settings = await loadSettings();
  if (!settings.showReminders) return;
  const due = await db("notes.dueUnnotified", {
    now: Date.now(),
    lookbackMs: 7 * DAY,
    profile: settings.profile,
  });
  for (const n of due) await notify(n);
}

export async function openNotePage(id: string): Promise<void> {
  const note = await db("notes.get", { id });
  if (!note || !isHttpUrl(note.url)) return;
  await chrome.storage.session.set({
    [PENDING_OPEN_KEY]: { noteId: id, url: note.url, at: Date.now() },
  });
  await chrome.tabs.create({ url: note.url });
}

export { EXPIRY_GRACE_DAYS };
