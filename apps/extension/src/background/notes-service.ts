import {
  candidateDomains,
  domainFromKey,
  MAX_BODY_CHARS,
  matches,
  type Note,
  type NoteDraft,
  normalizeUrl,
  sortBySpecificity,
  validateKey,
} from "@wn/shared";
import { compareLww } from "../db/sync-merge.ts";
import { loadSettings } from "../lib/settings.ts";
import { notifyChanged } from "./broadcast.ts";
import { db } from "./db-client.ts";
import { validateImportedNote } from "./import-validate.ts";

export function normalizeTags(tags: string[]): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const v = t.trim().toLowerCase();
    if (v && v.length <= 50 && /^[\p{L}\p{N}_-]+$/u.test(v) && !out.includes(v)) out.push(v);
    if (out.length >= 20) break;
  }
  return out;
}

/** Notes of the active profile that match `url`, most specific first. */
export async function forUrl(url: string): Promise<Note[]> {
  const n = normalizeUrl(url);
  if (!n) return [];
  const { profile } = await loadSettings();
  const candidates = await db("notes.candidates", {
    domains: candidateDomains(n.hostname),
    profile,
  });
  return sortBySpecificity(candidates.filter((c) => matches(c, url)));
}

type Scheduler = { reschedule(): Promise<void> };
type SyncScheduler = { schedule(reason: string): void };
interface Hooks {
  reminders?: Scheduler;
  sync?: SyncScheduler;
}
const hooks: Hooks = {};
/** Wired in background/index.ts to avoid import cycles. */
export function setHooks(h: Hooks): void {
  Object.assign(hooks, h);
}

function afterWrite(id: string): void {
  notifyChanged([id], "local");
  void hooks.reminders?.reschedule();
  hooks.sync?.schedule("local");
}

export async function saveDraft(draft: NoteDraft): Promise<Note> {
  const err = validateKey(draft.matchMode, draft.matchKey);
  if (err) throw new Error(err);
  const settings = await loadSettings();
  const now = Date.now();
  const prev = draft.id ? await db("notes.get", { id: draft.id }) : null;
  const base = {
    domain: domainFromKey(draft.matchMode, draft.matchKey),
    matchMode: draft.matchMode,
    matchKey: draft.matchKey,
    url: draft.url,
    pageTitle: draft.pageTitle.slice(0, 300),
    body: draft.body.slice(0, MAX_BODY_CHARS),
    tags: normalizeTags(draft.tags),
    anchor: draft.anchor,
    isTodo: draft.isTodo,
    isDone: draft.isTodo && draft.isDone,
    remindAt: draft.remindAt,
    expiresAt: draft.expiresAt,
    deviceId: settings.deviceId,
  };
  let note: Note;
  if (prev) {
    const updatedAt = new Date(Math.max(now, Date.parse(prev.updatedAt) + 1)).toISOString();
    note = {
      ...prev,
      ...base,
      // restoring a tombstoned note (undo) is allowed
      deletedAt: null,
      version: prev.version + 1,
      updatedAt,
    };
  } else {
    const iso = new Date(now).toISOString();
    note = {
      ...base,
      // a note's profile is fixed at creation (edits above keep prev.profile)
      profile: settings.profile,
      id: draft.id ?? crypto.randomUUID(),
      createdAt: iso,
      updatedAt: iso,
      deletedAt: null,
      version: 1,
      seq: null,
    };
  }
  await db("notes.put", { note, dirty: true });
  afterWrite(note.id);
  return note;
}

export async function deleteNote(id: string): Promise<void> {
  const prev = await db("notes.get", { id });
  if (!prev || prev.deletedAt) return;
  const settings = await loadSettings();
  const at = new Date(Math.max(Date.now(), Date.parse(prev.updatedAt) + 1)).toISOString();
  await db("notes.put", {
    note: {
      ...prev,
      deletedAt: at,
      updatedAt: at,
      version: prev.version + 1,
      deviceId: settings.deviceId,
    },
    dirty: true,
  });
  afterWrite(id);
}

/** Undo a delete: new version without tombstone. */
export async function undeleteNote(id: string): Promise<Note | null> {
  const prev = await db("notes.get", { id });
  if (!prev) return null;
  if (!prev.deletedAt) return prev;
  const settings = await loadSettings();
  const at = new Date(Math.max(Date.now(), Date.parse(prev.updatedAt) + 1)).toISOString();
  const note = {
    ...prev,
    deletedAt: null,
    updatedAt: at,
    version: prev.version + 1,
    deviceId: settings.deviceId,
  };
  await db("notes.put", { note, dirty: true });
  afterWrite(id);
  return note;
}

/** Tombstones every note of the active profile (notes of other profiles are left alone). */
export async function deleteAll(): Promise<number> {
  const settings = await loadSettings();
  const all = (await db("notes.exportAll", {})).filter(
    (n) => !n.deletedAt && n.profile === settings.profile,
  );
  const now = Date.now();
  for (const prev of all) {
    const at = new Date(Math.max(now, Date.parse(prev.updatedAt) + 1)).toISOString();
    await db("notes.put", {
      note: {
        ...prev,
        deletedAt: at,
        updatedAt: at,
        version: prev.version + 1,
        deviceId: settings.deviceId,
      },
      dirty: true,
    });
  }
  notifyChanged(
    all.map((n) => n.id),
    "local",
  );
  void hooks.reminders?.reschedule();
  hooks.sync?.schedule("local");
  return all.length;
}

/** Import notes with the LWW rule against local data; imported winners are marked dirty. */
export async function importNotes(
  notes: unknown[],
): Promise<{ imported: number; rejected: number }> {
  let imported = 0;
  let rejected = 0;
  const ids: string[] = [];
  const { profile } = await loadSettings();
  for (const entry of notes) {
    const raw = validateImportedNote(entry, profile);
    if (!raw) {
      rejected++;
      continue;
    }
    const local = await db("notes.get", { id: raw.id });
    if (local && compareLww(raw, local) <= 0) continue;
    await db("notes.put", { note: { ...raw, seq: local?.seq ?? raw.seq ?? null }, dirty: true });
    imported++;
    ids.push(raw.id);
  }
  if (imported) {
    notifyChanged(ids, "import");
    void hooks.reminders?.reschedule();
    hooks.sync?.schedule("local");
  }
  return { imported, rejected };
}
