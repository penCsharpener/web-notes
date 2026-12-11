import type { Note, NoteFilter, Paged } from "@wn/shared";

export interface PushApplyResult {
  id: string;
  pushedVersion: number;
  status: "applied" | "stale" | "rejected";
  seq: number | null;
  note?: Note | null;
  error?: string | null;
}

export interface DbParams {
  "notes.get": { id: string };
  "notes.candidates": { domains: string[] };
  "notes.put": { note: Note; dirty: boolean };
  "notes.search": { filter: NoteFilter; now: number };
  "notes.domains": Record<string, never>;
  "notes.tags": Record<string, never>;
  "notes.dirty": { limit: number };
  "notes.applyPushResults": { results: PushApplyResult[] };
  "notes.applyRemote": { notes: Note[]; cursor?: string; expectedIdentity?: string };
  "notes.markExpired": { now: number; graceMs: number; deviceId: string };
  "notes.purgeTombstones": { olderThan: number; requireSynced: boolean };
  "notes.reminders": { from: number; to: number; limit: number };
  "notes.dueUnnotified": { now: number; lookbackMs: number };
  "notes.markReminded": { id: string; at: number };
  "notes.counts": Record<string, never>;
  "notes.resetForIdentity": { mode: "merge" | "discard" };
  "notes.deleteMissing": { keepIds: string[] };
  "notes.exportAll": Record<string, never>;
  "meta.get": { key: string };
  "meta.set": { key: string; value: string };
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
