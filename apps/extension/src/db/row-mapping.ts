import { DEFAULT_PROFILE, type Note, type TextAnchor } from "@wn/shared";

export interface NoteRow {
  id: string;
  domain: string;
  match_mode: string;
  match_key: string;
  url: string;
  page_title: string;
  body: string;
  tags: string;
  anchor: string | null;
  is_todo: number;
  is_done: number;
  remind_at: number | null;
  reminded_at: number | null;
  expires_at: number | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  version: number;
  device_id: string;
  server_seq: number | null;
  dirty: number;
  sync_error: string | null;
  profile: string;
}

const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());
const ms = (s: string | null): number | null => {
  if (s === null) return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
};

export function rowToNote(r: NoteRow): Note {
  let tags: string[] = [];
  try {
    const parsed: unknown = JSON.parse(r.tags);
    if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === "string");
  } catch {
    /* keep empty */
  }
  let anchor: TextAnchor | null = null;
  if (r.anchor) {
    try {
      anchor = JSON.parse(r.anchor) as TextAnchor;
    } catch {
      anchor = null;
    }
  }
  return {
    id: r.id,
    domain: r.domain,
    matchMode: r.match_mode as Note["matchMode"],
    matchKey: r.match_key,
    url: r.url,
    pageTitle: r.page_title,
    body: r.body,
    tags,
    anchor,
    isTodo: r.is_todo === 1,
    isDone: r.is_done === 1,
    remindAt: iso(r.remind_at),
    expiresAt: iso(r.expires_at),
    createdAt: iso(r.created_at) as string,
    updatedAt: iso(r.updated_at) as string,
    deletedAt: iso(r.deleted_at),
    version: r.version,
    deviceId: r.device_id,
    seq: r.server_seq,
    profile: r.profile || DEFAULT_PROFILE,
  };
}

/** Column values in the order of `NOTE_COLUMNS` (without reminded_at, dirty, sync_error). */
export function noteToParams(n: Note): Record<string, unknown> {
  return {
    $id: n.id,
    $domain: n.domain,
    $match_mode: n.matchMode,
    $match_key: n.matchKey,
    $url: n.url,
    $page_title: n.pageTitle,
    $body: n.body,
    $tags: JSON.stringify(n.tags),
    $anchor: n.anchor ? JSON.stringify(n.anchor) : null,
    $is_todo: n.isTodo ? 1 : 0,
    $is_done: n.isDone ? 1 : 0,
    $remind_at: ms(n.remindAt),
    $expires_at: ms(n.expiresAt),
    $created_at: ms(n.createdAt) ?? Date.now(),
    $updated_at: ms(n.updatedAt) ?? Date.now(),
    $deleted_at: ms(n.deletedAt),
    $version: n.version,
    $device_id: n.deviceId,
    $server_seq: n.seq,
    $profile: n.profile || DEFAULT_PROFILE,
  };
}
