import type { MatchMode, Note, NoteFilter, Paged } from "./types";

/** API route constants (section 7 / 8.4). All routes live under /api. */
export const API_BASE = "/api";
export const API_ROUTES = {
  health: "/api/health",
  me: "/api/me",
  syncPush: "/api/sync/push",
  syncPull: "/api/sync/pull",
  notes: "/api/notes",
  note: (id: string) => `/api/notes/${encodeURIComponent(id)}`,
  domains: "/api/domains",
  tags: "/api/tags",
  profiles: "/api/profiles",
} as const;

export const HEADER_USER_ID = "X-User-Id";
export const HEADER_DEVICE_ID = "X-Device-Id";
export const HEADER_CLIENT_VERSION = "X-Client-Version";
export const CLIENT_VERSION = "0.2.0";
export const REQUEST_TIMEOUT_MS = 15_000;
export const MAX_PUSH_NOTES = 200;
export const MAX_PULL_LIMIT = 1000;
export const MAX_PAGE_SIZE = 200;

export const MATCH_MODES: readonly MatchMode[] = [
  "exact",
  "ignoreQuery",
  "pathPrefix",
  "domain",
  "wildcard",
];

/** Note as sent over the wire (mirrors C# NoteDto). `seq` is set by the server. */
export type NoteDto = Note;

/** RFC 7807 problem details as returned by the API (FastEndpoints). */
export interface ProblemError {
  name: string;
  reason: string;
}
export interface ProblemDetails {
  type?: string;
  title?: string;
  status: number;
  instance?: string;
  traceId?: string;
  errors?: ProblemError[];
  /** 410 cursor_expired only */
  purgedThroughSeq?: number;
}

// --- GET /api/health ---
export interface HealthResponse {
  status: "ok" | "degraded";
  db: "ok" | "error";
  version: string;
  serverTime: string;
}

// --- GET /api/me ---
export interface MeResponse {
  userId: string;
  createdAt: string;
  lastSeenAt: string;
  noteCount: number;
  deletedCount: number;
  maxSeq: number;
}

// --- POST /api/sync/push ---
export interface PushRequest {
  deviceId: string;
  notes: NoteDto[];
}
export type PushStatus = "applied" | "stale" | "rejected";
export interface PushResult {
  id: string;
  status: PushStatus;
  seq: number | null;
  /** Full server state; only for "stale". */
  note: NoteDto | null;
  /** Reason; only for "rejected". */
  error: string | null;
}
export interface PushResponse {
  results: PushResult[];
  serverTime: string;
}

// --- GET /api/sync/pull?since=&limit=&profile= ---
export interface PullQuery {
  since: number; // >= 0
  limit?: number; // 1..1000, default 500
  /**
   * Only notes of this profile. The cursor stays the user-global seq: with hasMore=false nextCursor
   * jumps to the user's max seq, past trailing notes of other profiles.
   */
  profile?: string;
}
export interface PullResponse {
  notes: NoteDto[];
  nextCursor: number;
  hasMore: boolean;
  serverTime: string;
}

// --- GET /api/notes ---
export type ListNotesQuery = NoteFilter;
export type ListNotesResponse = Paged<NoteDto>;

// --- GET /api/domains?profile=, /api/tags?profile= ---
export interface DomainCount {
  domain: string;
  count: number;
}
export interface TagCount {
  tag: string;
  count: number;
}
export interface DomainsResponse {
  items: DomainCount[];
}
export interface TagsResponse {
  items: TagCount[];
}

// --- GET /api/profiles, POST /api/profiles ---
export interface ProfileCount {
  profile: string;
  /** Non-deleted notes. */
  count: number;
}
/** "default" first (count 0 if empty), then created and used profiles by name. */
export interface ProfilesResponse {
  items: ProfileCount[];
}
export interface CreateProfileRequest {
  name: string; // must satisfy isValidProfile, else 400
}
export interface CreateProfileResponse {
  profile: string;
  /** false if the profile already existed (the call is idempotent). */
  created: boolean;
}
