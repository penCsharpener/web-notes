import type {
  CreateProfileResponse,
  Note,
  NoteDraft,
  NoteFilter,
  Paged,
  ProfileCount,
  SyncState,
} from "@wn/shared";

/** Content script / options page -> background. */
export interface Requests {
  "notes.forUrl": { req: { url: string }; res: { notes: Note[] } };
  "notes.get": { req: { id: string }; res: { note: Note | null } };
  "notes.save": { req: { draft: NoteDraft }; res: { note: Note } };
  "notes.delete": { req: { id: string }; res: { ok: true } };
  "notes.undelete": { req: { id: string }; res: { note: Note | null } };
  "notes.search": { req: { filter: NoteFilter }; res: Paged<Note> };
  "notes.domains": {
    req: Record<string, never>;
    res: { items: { domain: string; count: number }[] };
  };
  "notes.tags": { req: Record<string, never>; res: { items: { tag: string; count: number }[] } };
  "notes.import": { req: { notes: unknown[] }; res: { imported: number; rejected: number } };
  "notes.export": { req: Record<string, never>; res: { notes: Note[] } };
  "notes.deleteAll": { req: Record<string, never>; res: { count: number } };
  "sync.now": { req: Record<string, never>; res: SyncState };
  "sync.state": { req: Record<string, never>; res: SyncState };
  "server.test": {
    req: { serverUrl: string };
    res: {
      ok: boolean;
      latencyMs?: number;
      serverVersion?: string;
      userKnown?: boolean;
      error?: string;
    };
  };
  "account.switch": { req: { userId: string; mode: "merge" | "discard" }; res: { ok: true } };
  /** Profiles on the server at `serverUrl` (the saved one when omitted). */
  "profiles.list": { req: { serverUrl?: string }; res: { items: ProfileCount[] } };
  /** Creates a profile on the server; `name` is normalized first (error when invalid). */
  "profiles.create": {
    req: { name: string; serverUrl?: string };
    res: CreateProfileResponse;
  };
  "tab.setBadge": { req: { count: number }; res: { ok: true } };
  "ui.openOptions": { req: { hash?: string }; res: { ok: true } };
  "ui.openUrl": { req: { url: string; noteId?: string; newTab?: boolean }; res: { ok: true } };
  "debug.dbRoundTrip": { req: Record<string, never>; res: { count: number; id: string } };
}
export type RequestType = keyof Requests;

export type Response<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };

/** Background -> tab. */
export type TabMessage =
  | { type: "ui.toggleOverlay" }
  | { type: "ui.newNote"; kind: "page" | "selection" | "site" }
  | { type: "ui.openNote"; id: string }
  | { type: "ui.openPanel"; panel: "allNotes" | "settings" }
  | { type: "notes.changed"; ids: string[]; reason: "sync" | "local" | "expiry" | "import" };

export class RpcError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Typed request to the background service worker. */
export async function rpc<T extends RequestType>(
  type: T,
  payload: Requests[T]["req"],
): Promise<Requests[T]["res"]> {
  let res: Response<Requests[T]["res"]> | undefined;
  try {
    res = (await chrome.runtime.sendMessage({ type, ...payload })) as typeof res;
  } catch (e) {
    throw new RpcError("runtime", e instanceof Error ? e.message : String(e));
  }
  if (!res) throw new RpcError("no_response", "No response from the background worker.");
  if (!res.ok) throw new RpcError(res.error.code, res.error.message);
  return res.data;
}
