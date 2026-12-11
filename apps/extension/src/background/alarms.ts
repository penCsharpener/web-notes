import { EXPIRY_GRACE_DAYS, LOCAL_TOMBSTONE_RETENTION_DAYS } from "@wn/shared";
import { loadSettings } from "../lib/settings.ts";
import { notifyChanged } from "./broadcast.ts";
import { db } from "./db-client.ts";
import { fireMissed, fireReminder, reschedule } from "./reminders.ts";
import { runSync, schedule } from "./sync.ts";

const DAY = 86_400_000;

export async function ensureAlarms(): Promise<void> {
  const settings = await loadSettings();
  const sync = await chrome.alarms.get("sync");
  if (!sync || sync.periodInMinutes !== settings.syncIntervalMin) {
    chrome.alarms.create("sync", { periodInMinutes: settings.syncIntervalMin });
  }
  if (!(await chrome.alarms.get("maintenance"))) {
    chrome.alarms.create("maintenance", { delayInMinutes: 1, periodInMinutes: 60 });
  }
}

export async function maintenance(): Promise<void> {
  const settings = await loadSettings();
  const now = Date.now();
  if (settings.autoCleanExpired) {
    const r = await db("notes.markExpired", {
      now,
      graceMs: EXPIRY_GRACE_DAYS * DAY,
      deviceId: settings.deviceId,
    });
    if (r.changedIds.length) {
      notifyChanged(r.changedIds, "expiry");
      schedule("expiry");
    }
  }
  await db("notes.purgeTombstones", {
    olderThan: now - LOCAL_TOMBSTONE_RETENTION_DAYS * DAY,
    requireSynced: !!settings.serverUrl,
  });
  await reschedule();
  await fireMissed();
}

export async function onAlarm(alarm: chrome.alarms.Alarm): Promise<void> {
  if (alarm.name === "sync") await runSync();
  else if (alarm.name === "maintenance") await maintenance();
  else if (alarm.name.startsWith("reminder:"))
    await fireReminder(alarm.name.slice("reminder:".length));
}
