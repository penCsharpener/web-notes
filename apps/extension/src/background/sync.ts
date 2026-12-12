import { MAX_PUSH_NOTES, type Note, PULL_PAGE_SIZE, type SyncState } from "@wn/shared";
import {
  type DbMethod,
  type DbParams,
  type DbResult,
  fullResyncKey,
  pullCursorKey,
} from "../db/protocol.ts";
import { type ExtSettings, loadSettings, SYNC_LOCK_KEY, SYNC_STATE_KEY } from "../lib/settings.ts";
import { ApiError, createSyncApi, type SyncApi } from "./api-client.ts";
import { notifyChanged } from "./broadcast.ts";
import { db } from "./db-client.ts";

const MAX_PUSH_BATCHES = 10;
/** Serialized-size cap for one push request; the server rejects bigger bodies with 413. */
export const MAX_PUSH_BYTES = 2 * 1024 * 1024;
export const TOO_LARGE_ERROR = "Note is too large to sync";
const encoder = new TextEncoder();
const byteSize = (n: unknown): number => encoder.encode(JSON.stringify(n)).length;

/** Longest prefix of `notes` whose serialized size fits `cap` bytes (always at least one note). */
export function capBatch(notes: Note[], cap: number): Note[] {
  const out: Note[] = [];
  let total = 0;
  for (const n of notes) {
    const size = byteSize(n) + 1;
    if (out.length && total + size > cap) break;
    out.push(n);
    total += size;
  }
  return out;
}

type Db = <M extends DbMethod>(m: M, p: DbParams[M]) => Promise<DbResult[M]>;

export interface SyncDeps {
  db: Db;
  api: SyncApi;
  settings: Pick<ExtSettings, "userId" | "deviceId" | "serverUrl" | "profile">;
  now(): number;
}

export interface SyncOutcome {
  changedIds: string[];
  sent: number;
  received: number;
  /** Set when the push phase failed; the pull phase still ran. */
  pushError?: ApiError | Error;
}

/**
 * Section 7.4: push dirty notes, then pull. Pure orchestration over injected deps so it can be tested
 * against a fake server. Throws ApiError on transport/server failure (local data is never deleted).
 * Push sends every dirty note with its own profile; pull only fetches the active profile and keeps
 * its cursor (and the full-resync flag) per profile.
 */
export async function syncOnce(d: SyncDeps): Promise<SyncOutcome> {
  const identity = `${d.settings.userId}|${d.settings.serverUrl}`;
  if ((await d.db("meta.get", { key: "syncIdentity" })) !== identity) {
    await d.db("notes.resetForIdentity", { mode: "merge" });
    await d.db("meta.resetSyncCursors", {});
    await d.db("meta.set", { key: "syncIdentity", value: identity });
  }
  const changed = new Set<string>();
  let sent = 0;
  let received = 0;

  // 1. PUSH (size-capped batches; a failure does not prevent the pull phase)
  let pushError: Error | undefined;
  let cap = MAX_PUSH_BYTES;
  let okBatches = 0;
  for (let attempts = 0; okBatches < MAX_PUSH_BATCHES && attempts < 40; attempts++) {
    const dirty = await d.db("notes.dirty", { limit: MAX_PUSH_NOTES });
    if (!dirty.length) break;
    const batch = capBatch(dirty, cap);
    const versions = new Map(batch.map((n) => [n.id, n.version]));
    let resp: Awaited<ReturnType<SyncApi["push"]>>;
    try {
      resp = await d.api.push({ deviceId: d.settings.deviceId, notes: batch });
    } catch (e) {
      if (e instanceof ApiError && e.status === 413) {
        const only = batch[0];
        if (batch.length === 1 && only) {
          // A single note the server will never accept: reject it locally so it stops blocking.
          await d.db("notes.applyPushResults", {
            results: [
              {
                id: only.id,
                pushedVersion: only.version,
                status: "rejected",
                seq: null,
                error: TOO_LARGE_ERROR,
              },
            ],
          });
          cap = MAX_PUSH_BYTES;
          continue;
        }
        cap = Math.max(1, Math.floor(byteSize(batch) / 2));
        continue;
      }
      pushError = e instanceof Error ? e : new Error(String(e));
      break;
    }
    okBatches++;
    sent += batch.length;
    const r = await d.db("notes.applyPushResults", {
      results: resp.results.map((x) => ({
        id: x.id,
        pushedVersion: versions.get(x.id) ?? 0,
        status: x.status,
        seq: x.seq,
        note: x.note,
        error: x.error,
      })),
    });
    for (const id of r.changedIds) changed.add(id);
  }

  // 2. PULL (active profile only)
  const profile = d.settings.profile;
  const fullKey = fullResyncKey(profile);
  let full = (await d.db("meta.get", { key: fullKey })) === "1";
  let since = full
    ? 0
    : Number.parseInt((await d.db("meta.get", { key: pullCursorKey(profile) })) ?? "0", 10) || 0;
  const seen: string[] = [];
  for (;;) {
    let resp: Awaited<ReturnType<SyncApi["pull"]>>;
    try {
      resp = await d.api.pull(since, PULL_PAGE_SIZE, profile);
    } catch (e) {
      if (e instanceof ApiError && e.kind === "cursorExpired" && !full) {
        // FULL RESYNC, persisted until deleteMissing has run so an interruption resumes as full.
        full = true;
        since = 0;
        await d.db("meta.set", { key: fullKey, value: "1" });
        continue;
      }
      throw e;
    }
    received += resp.notes.length;
    if (full) for (const n of resp.notes) seen.push(n.id);
    const r = await d.db("notes.applyRemote", {
      notes: resp.notes,
      cursor: String(resp.nextCursor),
      profile,
      expectedIdentity: identity,
    });
    for (const id of r.changedIds) changed.add(id);
    since = resp.nextCursor;
    if (!resp.hasMore) break;
  }
  if (full) {
    const del = await d.db("notes.deleteMissing", { keepIds: seen, profile });
    await d.db("meta.set", { key: fullKey, value: "0" });
    if (del.count) changed.add("*"); // rows vanished; listeners re-query everything
  }
  return { changedIds: [...changed], sent, received, pushError };
}

// ---------------------------------------------------------------------------------------------
// Runtime wrapper (service worker)

let running: Promise<SyncState> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

async function readState(): Promise<SyncState> {
  const s = (await chrome.storage.local.get(SYNC_STATE_KEY))[SYNC_STATE_KEY] as
    | SyncState
    | undefined;
  return (
    s ?? {
      status: "never",
      lastSyncAt: null,
      lastAttemptAt: null,
      lastError: null,
      pendingCount: 0,
      rejectedCount: 0,
    }
  );
}

async function writeState(patch: Partial<SyncState>): Promise<SyncState> {
  const next = { ...(await readState()), ...patch };
  await chrome.storage.local.set({ [SYNC_STATE_KEY]: next });
  return next;
}

export async function getSyncState(): Promise<SyncState> {
  const s = await readState();
  const counts = await db("notes.counts", {});
  return { ...s, pendingCount: counts.pending, rejectedCount: counts.rejected };
}

export function schedule(_reason: string): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void runSync();
  }, 2000);
}

let paused = 0;

/** Run `fn` with no sync in flight and none starting (e.g. while switching identity). */
export async function withSyncPaused<T>(fn: () => Promise<T>): Promise<T> {
  paused++;
  try {
    if (running) await running.catch(() => undefined);
    return await fn();
  } finally {
    paused--;
  }
}

export const LOCK_STALE_MS = 120_000;
export const MANUAL_LOCK_BREAK_MS = 30_000;

/** Like runSync, but when a sync is in flight (e.g. for the previous profile) run another one after it. */
export async function runSyncAfterCurrent(): Promise<SyncState> {
  if (running) await running.catch(() => undefined);
  return runSync();
}

export function runSync(manual = false): Promise<SyncState> {
  if (running) return running;
  if (paused) return getSyncState();
  running = doRun(manual).finally(() => {
    running = null;
  });
  return running;
}

async function doRun(manual: boolean): Promise<SyncState> {
  const settings = await loadSettings();
  if (!settings.serverUrl || !settings.syncEnabled) {
    return writeState({ status: "disabled", lastError: null, ...(await counts()) });
  }
  const lock = (await chrome.storage.session.get(SYNC_LOCK_KEY))[SYNC_LOCK_KEY] as
    | { at: number }
    | undefined;
  if (lock) {
    const age = Date.now() - lock.at;
    // A killed service worker leaves its lock behind; a manual "Sync now" may break it sooner.
    if (age < LOCK_STALE_MS && !(manual && age >= MANUAL_LOCK_BREAK_MS)) {
      return { ...(await getSyncState()), status: "busy" };
    }
  }
  await chrome.storage.session.set({ [SYNC_LOCK_KEY]: { at: Date.now() } });
  const attemptAt = new Date().toISOString();
  await writeState({ status: "syncing", lastAttemptAt: attemptAt });
  try {
    const api = createSyncApi({
      serverUrl: settings.serverUrl,
      userId: settings.userId,
      deviceId: settings.deviceId,
    });
    const out = await syncOnce({ db, api, settings, now: Date.now });
    if (out.changedIds.length) {
      notifyChanged(out.changedIds, "sync");
      await rescheduleHook?.();
    }
    if (out.pushError) {
      const pe = out.pushError;
      const offline = pe instanceof ApiError && pe.kind === "offline";
      return await writeState({
        status: offline ? "offline" : "error",
        lastError: offline ? "Could not reach the server." : pe.message,
        ...(await counts()),
      });
    }
    return await writeState({
      status: "ok",
      lastSyncAt: new Date().toISOString(),
      lastError: null,
      ...(await counts()),
    });
  } catch (e) {
    const err = e instanceof ApiError ? e : null;
    const status = err?.kind === "offline" ? "offline" : "error";
    const message =
      err?.kind === "offline"
        ? "Could not reach the server."
        : (err?.message ?? (e instanceof Error ? e.message : String(e)));
    return await writeState({ status, lastError: message, ...(await counts()) });
  } finally {
    await chrome.storage.session.remove(SYNC_LOCK_KEY);
  }
}

async function counts(): Promise<{ pendingCount: number; rejectedCount: number }> {
  try {
    const c = await db("notes.counts", {});
    return { pendingCount: c.pending, rejectedCount: c.rejected };
  } catch {
    return { pendingCount: 0, rejectedCount: 0 };
  }
}

let rescheduleHook: (() => Promise<void>) | undefined;
export function setRescheduleHook(fn: () => Promise<void>): void {
  rescheduleHook = fn;
}
