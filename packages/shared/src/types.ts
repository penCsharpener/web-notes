export type MatchMode = "exact" | "ignoreQuery" | "pathPrefix" | "domain" | "wildcard";

export interface TextQuoteSelector {
  exact: string;
  prefix: string;
  suffix: string;
} // prefix/suffix up to 32 chars
export interface TextPositionSelector {
  start: number;
  end: number;
} // offsets in text index
export interface TextAnchor {
  v: 1;
  quote: TextQuoteSelector;
  position: TextPositionSelector;
  textLength: number; // total text-index length at capture time (proximity scoring)
}

export interface Note {
  id: string; // uuid
  domain: string; // hostname (no port, no leading "www."), "*" if wildcard host
  matchMode: MatchMode;
  matchKey: string; // canonical key, see section 4
  url: string; // full page URL at creation (for "open page")
  pageTitle: string; // document.title at creation (max 300 chars)
  body: string; // markdown
  tags: string[]; // lowercase, unique, each 1..50 chars [\p{L}\p{N}_-]
  anchor: TextAnchor | null;
  isTodo: boolean;
  isDone: boolean; // only meaningful when isTodo
  remindAt: string | null; // ISO UTC
  expiresAt: string | null; // ISO UTC
  createdAt: string; // ISO UTC
  updatedAt: string; // ISO UTC, client clock, LWW key
  deletedAt: string | null; // tombstone marker
  version: number; // >= 1, +1 on every local edit
  deviceId: string; // device that made the last edit ("server" for server cleanup)
  seq: number | null; // server sequence of the last known server state (null = never synced)
  profile: string; // profile the note belongs to (see isValidProfile), "default" for old notes
}

/** Payload for create/update from UI. Missing id = create. */
export interface NoteDraft {
  id?: string;
  matchMode: MatchMode;
  matchKey: string;
  url: string;
  pageTitle: string;
  body: string;
  tags: string[];
  anchor: TextAnchor | null;
  isTodo: boolean;
  isDone: boolean;
  remindAt: string | null;
  expiresAt: string | null;
  profile?: string; // missing = the creating browser's profile / DEFAULT_PROFILE
}

export type TodoFilter = "all" | "only" | "open" | "done";
export type ReminderFilter = "all" | "has" | "none" | "upcoming" | "past";
export type ExpiryFilter = "all" | "active" | "expired" | "expiring";
export type DeletedFilter = "exclude" | "include" | "only";
export type SortOrder =
  | "updated_desc"
  | "updated_asc"
  | "created_desc"
  | "remind_asc"
  | "relevance";

export interface NoteFilter {
  q?: string; // full text on body + pageTitle
  key?: string; // substring on matchKey or url
  domain?: string;
  includeSubdomains?: boolean;
  todo?: TodoFilter; // default "all"
  reminder?: ReminderFilter; // default "all"
  expiry?: ExpiryFilter; // default "all"
  tags?: string[]; // AND
  dateField?: "updated" | "created" | "remind"; // default "updated"
  from?: string; // ISO inclusive
  to?: string; // ISO exclusive
  deleted?: DeletedFilter; // default "exclude"
  sort?: SortOrder; // default "updated_desc" ("relevance" only valid with q)
  page?: number; // 1-based, default 1
  pageSize?: number; // default 50, max 200
  profile?: string; // single profile; missing = all profiles
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ButtonPosition {
  edge: "left" | "right";
  yRatio: number;
} // 0..1

export interface Settings {
  userId: string; // uuid generated on install
  deviceId: string; // uuid generated on install, never synced as setting
  serverUrl: string; // "" = sync not configured, e.g. "http://notes.vpn:5080"
  syncEnabled: boolean; // default true (effective only if serverUrl set)
  syncIntervalMin: 1 | 5 | 15 | 30 | 60; // default 5
  positionScope: "perSite" | "global"; // default "perSite"
  globalButtonPosition: ButtonPosition; // default { edge: "right", yRatio: 0.85 }
  disabledHosts: string[]; // hosts where the floating button is hidden
  fadeWhenIdle: boolean; // default true
  defaultMatchMode: MatchMode; // default "exact"
  autoCleanExpired: boolean; // default true
  showReminders: boolean; // default true
  theme: "system" | "light" | "dark"; // default "system"
}

export type SyncStatus = "never" | "ok" | "syncing" | "busy" | "offline" | "error" | "disabled";
export interface SyncState {
  status: SyncStatus;
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  pendingCount: number; // dirty notes
  rejectedCount: number; // notes with sync_error
}
