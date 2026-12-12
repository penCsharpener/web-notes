import type { Note, NoteFilter, Paged } from "@wn/shared";

export interface PushApplyResult {
  id: string;
  pushedVersion: number;
  status: "applied" | "stale" | "rejected";
  seq: number | null;
  note?: Note | null;
  error?: string | null;
}

/** Meta key of the pull cursor of one profile (the cursor value itself is the user-global seq). */
export const pullCursorKey = (profile: string): string => `pullCursor:${profile}`;
/** Meta key of the "full resync pending" flag of one profile. */
export const fullResyncKey = (profile: string): string => `fullResync:${profile}`;

/**
 * Methods taking a `profile` only see notes of that profile. Push-side methods (dirty, counts,
 * applyPushResults) and lookups by id work across all profiles.
 */
export interface DbParams {
  "notes.get": { id: string };
  "notes.candidates": { domains: string[]; profile: string };
  "notes.put": { note: Note; dirty: boolean };
  "notes.search": { filter: NoteFilter; now: number };
  "notes.domains": { profile: string };
  "notes.tags": { profile: string };
  "notes.dirty": { limit: number };
  "notes.applyPushResults": { results: PushApplyResult[] };
  /**
   * `cursor` is stored as the pull cursor of `profile` (required with a cursor). With `profile`, a note
   * whose profile differs moved away from it and is deleted locally (see Repo.applyRemote).
   */
  "notes.applyRemote": {
    notes: Note[];
    cursor?: string;
    profile?: string;
    expectedIdentity?: string;
  };
  "notes.markExpired": { now: number; graceMs: number; deviceId: string };
  "notes.purgeTombstones": { olderThan: number; requireSynced: boolean };
  "notes.reminders": { from: number; to: number; limit: number; profile: string };
  "notes.dueUnnotified": { now: number; lookbackMs: number; profile: string };
  "notes.markReminded": { id: string; at: number };
  "notes.counts": Record<string, never>;
  "notes.resetForIdentity": { mode: "merge" | "discard" };
  "notes.deleteMissing": { keepIds: string[]; profile: string };
  "notes.exportAll": Record<string, never>;
  "meta.get": { key: string };
  "meta.set": { key: string; value: string };
  /** Forget the pull cursors and full-resync flags of every profile. */
  "meta.resetSyncCursors": Record<string, never>;
}

export interface DbResult {
  "notes.get": Note | null;
  "notes.candidates": Note[];
  "notes.put": undefined;
  "notes.search": Paged<Note>;
  "notes.domains": { domain: string; count: number }[];
  "notes.tags": { tag: string; count: number }[];
  "notes.dirty": Note[];
  "notes.applyPushResults": { changedIds: string[] };
  "notes.applyRemote": { changedIds: string[] };
  "notes.markExpired": { changedIds: string[] };
  "notes.purgeTombstones": { count: number };
  "notes.reminders": { id: string; remindAt: number }[];
  "notes.dueUnnotified": Note[];
  "notes.markReminded": undefined;
  "notes.counts": { pending: number; rejected: number };
  "notes.resetForIdentity": undefined;
  "notes.deleteMissing": { count: number };
  "notes.exportAll": Note[];
  "meta.get": string | null;
  "meta.set": undefined;
  "meta.resetSyncCursors": undefined;
}

export type DbMethod = keyof DbParams;

export interface DbRequest<M extends DbMethod = DbMethod> {
  target: "offscreen";
  kind: "db";
  id: string;
  method: M;
  params: DbParams[M];
}

export type DbResponse =
  | { ok: true; result: unknown }
  | { ok: false; error: { code: string; message: string } };

/** Messages between offscreen doc and worker. */
export interface WorkerRequest {
  id: string;
  method: DbMethod;
  params: unknown;
}
export type WorkerResponse = { id: string } & DbResponse;
