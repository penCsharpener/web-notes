import type { NoteFilter } from "@wn/shared";

export interface BuiltQuery {
  sql: string;
  bind: Record<string, unknown>;
}

/** FTS query: split on whitespace, drop quotes, wrap each term as "term"* (implicit AND). */
export function buildFtsQuery(q: string): string {
  return q
    .split(/\s+/)
    .map((t) => t.replace(/"/g, "").trim())
    .filter(Boolean)
    .map((t) => `"${t}"*`)
    .join(" ");
}

export function escapeLike(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const DAY_MS = 86_400_000;

/** Translate a NoteFilter into SQLite SQL (section 6.4 `notes.search`). */
export function buildSearchQuery(filter: NoteFilter, now: number): BuiltQuery {
  const where: string[] = [];
  const bind: Record<string, unknown> = {};
  const fts = filter.q ? buildFtsQuery(filter.q) : "";
  const deleted = filter.deleted ?? "exclude";
  if (deleted === "exclude") where.push("n.deleted_at IS NULL");
  else if (deleted === "only") where.push("n.deleted_at IS NOT NULL");
  if (filter.profile) {
    bind.$profile = filter.profile;
    where.push("n.profile = $profile");
  }

  if (filter.domain) {
    bind.$domain = filter.domain.toLowerCase();
    bind.$domainSub = `%.${escapeLike(filter.domain.toLowerCase())}`;
    where.push(
      filter.includeSubdomains
        ? "(n.domain = $domain OR n.domain LIKE $domainSub ESCAPE '\\')"
        : "n.domain = $domain",
    );
  }
  if (filter.key) {
    bind.$keyLike = `%${escapeLike(filter.key)}%`;
    where.push("(n.match_key LIKE $keyLike ESCAPE '\\' OR n.url LIKE $keyLike ESCAPE '\\')");
  }
  if (fts) {
    bind.$fts = fts;
    where.push("f.rowid IS NOT NULL");
  }
  switch (filter.todo ?? "all") {
    case "only":
      where.push("n.is_todo = 1");
      break;
    case "open":
      where.push("n.is_todo = 1 AND n.is_done = 0");
      break;
    case "done":
      where.push("n.is_todo = 1 AND n.is_done = 1");
      break;
  }
  bind.$now = now;
  switch (filter.reminder ?? "all") {
    case "has":
      where.push("n.remind_at IS NOT NULL");
      break;
    case "none":
      where.push("n.remind_at IS NULL");
      break;
    case "upcoming":
      where.push("n.remind_at > $now");
      break;
    case "past":
      where.push("n.remind_at <= $now");
      break;
  }
  switch (filter.expiry ?? "all") {
    case "active":
      where.push("(n.expires_at IS NULL OR n.expires_at > $now)");
      break;
    case "expired":
      where.push("n.expires_at IS NOT NULL AND n.expires_at <= $now");
      break;
    case "expiring":
      bind.$soon = now + 7 * DAY_MS;
      where.push("n.expires_at > $now AND n.expires_at <= $soon");
      break;
  }
  (filter.tags ?? []).forEach((t, i) => {
    bind[`$tag${i}`] = t.toLowerCase();
    where.push(`EXISTS (SELECT 1 FROM json_each(n.tags) WHERE value = $tag${i})`);
  });
  const dateCol =
    filter.dateField === "created"
      ? "n.created_at"
      : filter.dateField === "remind"
        ? "n.remind_at"
        : "n.updated_at";
  if (filter.from) {
    bind.$from = Date.parse(filter.from);
    where.push(`${dateCol} >= $from`);
  }
  if (filter.to) {
    bind.$to = Date.parse(filter.to);
    where.push(`${dateCol} < $to`);
  }

  let order: string;
  switch (filter.sort ?? "updated_desc") {
    case "updated_asc":
      order = "n.updated_at ASC";
      break;
    case "created_desc":
      order = "n.created_at DESC";
      break;
    case "remind_asc":
      order = "n.remind_at IS NULL, n.remind_at ASC";
      break;
    case "relevance":
      order = fts ? "f.rank ASC, n.updated_at DESC" : "n.updated_at DESC";
      break;
    default:
      order = "n.updated_at DESC";
  }
  const pageSize = Math.min(200, Math.max(1, filter.pageSize ?? 50));
  const page = Math.max(1, filter.page ?? 1);
  bind.$limit = pageSize;
  bind.$offset = (page - 1) * pageSize;

  const join = fts
    ? "LEFT JOIN (SELECT rowid, bm25(notes_fts) AS rank FROM notes_fts WHERE notes_fts MATCH $fts) f ON f.rowid = n.rowid"
    : "";
  const sql = `SELECT n.*, count(*) OVER () AS total_count FROM notes n ${join}
${where.length ? `WHERE ${where.join(" AND ")}` : ""}
ORDER BY ${order}, n.id LIMIT $limit OFFSET $offset`;
  if (!fts) delete bind.$fts;
  return { sql, bind: pruneUnused(sql, bind) };
}

/** SQLite rejects binds that do not appear in the statement; drop the unused ones. */
function pruneUnused(sql: string, bind: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(bind)) {
    if (new RegExp(`\\${k}(?![A-Za-z0-9_])`).test(sql)) out[k] = v;
  }
  return out;
}
