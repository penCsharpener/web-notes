import type { Note } from "@wn/shared";
import type { SqlDb } from "./migrations.ts";
import { type DbParams, type DbResult, type PushApplyResult, pullCursorKey } from "./protocol.ts";
import { type NoteRow, noteToParams, rowToNote } from "./row-mapping.ts";
import { buildSearchQuery } from "./search-sql.ts";
import { decidePushResult, decideRemote } from "./sync-merge.ts";

const UPSERT = `
INSERT INTO notes (id, domain, match_mode, match_key, url, page_title, body, tags, anchor, is_todo, is_done,
  remind_at, expires_at, created_at, updated_at, deleted_at, version, device_id, server_seq, dirty, sync_error,
  profile)
VALUES ($id, $domain, $match_mode, $match_key, $url, $page_title, $body, $tags, $anchor, $is_todo, $is_done,
  $remind_at, $expires_at, $created_at, $updated_at, $deleted_at, $version, $device_id, $server_seq, $dirty, NULL,
  $profile)
ON CONFLICT(id) DO UPDATE SET
  domain=excluded.domain, match_mode=excluded.match_mode, match_key=excluded.match_key, url=excluded.url,
  page_title=excluded.page_title, body=excluded.body, tags=excluded.tags, anchor=excluded.anchor,
  is_todo=excluded.is_todo, is_done=excluded.is_done, remind_at=excluded.remind_at,
  expires_at=excluded.expires_at, created_at=excluded.created_at, updated_at=excluded.updated_at,
  deleted_at=excluded.deleted_at, version=excluded.version, device_id=excluded.device_id,
  server_seq=excluded.server_seq, dirty=excluded.dirty, sync_error=NULL, profile=excluded.profile`;

export class Repo {
  constructor(private readonly db: SqlDb) {}

  private tx<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const r = fn();
      this.db.exec("COMMIT");
      return r;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  private rowById(id: string): NoteRow | undefined {
    return this.db.all<NoteRow>("SELECT * FROM notes WHERE id = $id", { $id: id })[0];
  }

  private upsert(note: Note, dirty: boolean): void {
    this.db.exec(UPSERT, { ...noteToParams(note), $dirty: dirty ? 1 : 0 });
  }

  get(id: string): Note | null {
    const r = this.rowById(id);
    return r ? rowToNote(r) : null;
  }

  candidates(domains: string[], profile: string): Note[] {
    if (!domains.length) return [];
    const ph = domains.map(() => "?").join(",");
    return this.db
      .all<NoteRow>(
        `SELECT * FROM notes WHERE deleted_at IS NULL AND profile = ? AND domain IN (${ph})`,
        [profile, ...domains],
      )
      .map(rowToNote);
  }

  put(p: DbParams["notes.put"]): void {
    this.tx(() => this.upsert(p.note, p.dirty));
  }

  search(p: DbParams["notes.search"]): DbResult["notes.search"] {
    const q = buildSearchQuery(p.filter, p.now);
    const rows = this.db.all<NoteRow & { total_count: number }>(q.sql, q.bind);
    const pageSize = Math.min(200, Math.max(1, p.filter.pageSize ?? 50));
    const page = Math.max(1, p.filter.page ?? 1);
    let total = rows[0]?.total_count ?? 0;
    if (!rows.length && page > 1) {
      const c = buildSearchQuery({ ...p.filter, page: 1, pageSize: 1 }, p.now);
      total = this.db.all<{ total_count: number }>(c.sql, c.bind)[0]?.total_count ?? 0;
    }
    return { items: rows.map(rowToNote), total, page, pageSize };
  }

  domains(profile: string): DbResult["notes.domains"] {
    return this.db.all<{ domain: string; count: number }>(
      `SELECT domain, count(*) AS count FROM notes WHERE deleted_at IS NULL AND profile = ?
       GROUP BY domain ORDER BY count DESC, domain`,
      [profile],
    );
  }

  tags(profile: string): DbResult["notes.tags"] {
    return this.db.all<{ tag: string; count: number }>(
      `SELECT j.value AS tag, count(*) AS count FROM notes n, json_each(n.tags) j
       WHERE n.deleted_at IS NULL AND n.profile = ? GROUP BY j.value ORDER BY count DESC, tag`,
      [profile],
    );
  }

  dirty(limit: number): Note[] {
    return this.db
      .all<NoteRow>(
        "SELECT * FROM notes WHERE dirty = 1 AND sync_error IS NULL ORDER BY updated_at LIMIT ?",
        [limit],
      )
      .map(rowToNote);
  }

  applyPushResults(results: PushApplyResult[]): { changedIds: string[] } {
    const changed: string[] = [];
    this.tx(() => {
      for (const r of results) {
        const row = this.rowById(r.id);
        const outcome = decidePushResult(r.status, row ? row.version : null, r.pushedVersion);
        switch (outcome.kind) {
          case "markClean":
            this.db.exec("UPDATE notes SET server_seq = $seq, dirty = $dirty WHERE id = $id", {
              $seq: r.seq,
              $dirty: outcome.dirty ? 1 : 0,
              $id: r.id,
            });
            break;
          case "overwrite":
            if (r.note) {
              this.upsert(r.note, false);
              changed.push(r.id);
            }
            break;
          case "reject":
            this.db.exec("UPDATE notes SET sync_error = $e WHERE id = $id", {
              $e: r.error ?? "rejected",
              $id: r.id,
            });
            break;
          default:
            break;
        }
      }
    });
    return { changedIds: changed };
  }

  applyRemote(p: DbParams["notes.applyRemote"]): { changedIds: string[] } {
    const changed: string[] = [];
    this.tx(() => {
      if (p.expectedIdentity !== undefined && this.metaGet("syncIdentity") !== p.expectedIdentity)
        throw new Error("Sync identity changed; aborting.");
      for (const remote of p.notes) {
        const row = this.rowById(remote.id);
        const local = row ? { note: rowToNote(row), dirty: row.dirty === 1 } : null;
        const decision = decideRemote(local, remote);
        if (p.profile !== undefined && remote.profile !== p.profile && decision !== "keepLocal") {
          // Moved away: the server returns a note that left the pulled profile (former_profiles) with
          // its new profile. If this browser also caches the new profile (it has a cursor for it), that
          // profile's pull may already be past this seq, so keep the row there; otherwise drop it for
          // good (no tombstone, nothing pushed). A dirty, newer local copy wins as usual (keepLocal below)
          // and its next push moves the note back.
          if (this.metaGet(pullCursorKey(remote.profile)) !== null) {
            this.upsert(remote, false);
            changed.push(remote.id);
          } else if (row) {
            this.db.exec("DELETE FROM notes WHERE id = $id", { $id: remote.id });
            changed.push(remote.id);
          }
          continue;
        }
        if (decision === "keepLocal") {
          this.db.exec("UPDATE notes SET server_seq = $seq WHERE id = $id", {
            $seq: remote.seq,
            $id: remote.id,
          });
        } else {
          this.upsert(remote, false);
          changed.push(remote.id);
        }
      }
      if (p.cursor !== undefined) {
        if (!p.profile) throw new Error("applyRemote: a cursor needs a profile");
        this.metaSet(pullCursorKey(p.profile), p.cursor);
      }
    });
    return { changedIds: changed };
  }

  markExpired(p: DbParams["notes.markExpired"]): { changedIds: string[] } {
    const rows = this.db.all<NoteRow>(
      "SELECT * FROM notes WHERE deleted_at IS NULL AND expires_at IS NOT NULL AND expires_at < ?",
      [p.now - p.graceMs],
    );
    this.tx(() => {
      for (const r of rows) {
        this.db.exec(
          `UPDATE notes SET deleted_at = $at, updated_at = $at, version = version + 1,
           device_id = $dev, dirty = 1, sync_error = NULL WHERE id = $id`,
          { $at: Math.max(p.now, r.updated_at + 1), $dev: p.deviceId, $id: r.id },
        );
      }
    });
    return { changedIds: rows.map((r) => r.id) };
  }

  purgeTombstones(p: DbParams["notes.purgeTombstones"]): { count: number } {
    const cond = p.requireSynced ? "AND dirty = 0 AND server_seq IS NOT NULL" : "";
    const n =
      this.db.all<{ c: number }>(
        `SELECT count(*) AS c FROM notes WHERE deleted_at IS NOT NULL AND deleted_at < ? ${cond}`,
        [p.olderThan],
      )[0]?.c ?? 0;
    if (n) {
      this.db.exec(`DELETE FROM notes WHERE deleted_at IS NOT NULL AND deleted_at < ? ${cond}`, [
        p.olderThan,
      ]);
    }
    return { count: n };
  }

  reminders(p: DbParams["notes.reminders"]): DbResult["notes.reminders"] {
    return this.db
      .all<{ id: string; remind_at: number }>(
        `SELECT id, remind_at FROM notes WHERE deleted_at IS NULL AND remind_at IS NOT NULL
         AND profile = ? AND remind_at >= ? AND remind_at <= ? ORDER BY remind_at LIMIT ?`,
        [p.profile, p.from, p.to, p.limit],
      )
      .map((r) => ({ id: r.id, remindAt: r.remind_at }));
  }

  dueUnnotified(p: DbParams["notes.dueUnnotified"]): Note[] {
    return this.db
      .all<NoteRow>(
        `SELECT * FROM notes WHERE deleted_at IS NULL AND remind_at IS NOT NULL AND profile = ?
         AND remind_at <= ? AND remind_at >= ? AND (reminded_at IS NULL OR reminded_at < remind_at)
         AND NOT (is_todo = 1 AND is_done = 1)`,
        [p.profile, p.now, p.now - p.lookbackMs],
      )
      .map(rowToNote);
  }

  markReminded(p: DbParams["notes.markReminded"]): void {
    this.db.exec("UPDATE notes SET reminded_at = ? WHERE id = ?", [p.at, p.id]);
  }

  counts(): DbResult["notes.counts"] {
    const r = this.db.all<{ pending: number; rejected: number }>(
      `SELECT coalesce(sum(CASE WHEN dirty = 1 AND sync_error IS NULL THEN 1 ELSE 0 END), 0) AS pending,
              coalesce(sum(CASE WHEN sync_error IS NOT NULL THEN 1 ELSE 0 END), 0) AS rejected FROM notes`,
    )[0];
    return { pending: r?.pending ?? 0, rejected: r?.rejected ?? 0 };
  }

  resetForIdentity(mode: "merge" | "discard"): void {
    if (mode === "discard") this.db.exec("DELETE FROM notes");
    else this.db.exec("UPDATE notes SET dirty = 1, server_seq = NULL, sync_error = NULL");
  }

  /** Full resync of one profile: drop its clean, synced notes the server no longer has. */
  deleteMissing(keepIds: string[], profile: string): { count: number } {
    return this.tx(() => {
      this.db.exec("CREATE TEMP TABLE IF NOT EXISTS keep_ids (id TEXT PRIMARY KEY)");
      this.db.exec("DELETE FROM keep_ids");
      for (const id of keepIds)
        this.db.exec("INSERT OR IGNORE INTO keep_ids (id) VALUES (?)", [id]);
      const n =
        this.db.all<{ c: number }>(
          `SELECT count(*) AS c FROM notes WHERE dirty = 0 AND server_seq IS NOT NULL
           AND profile = ? AND id NOT IN (SELECT id FROM keep_ids)`,
          [profile],
        )[0]?.c ?? 0;
      this.db.exec(
        `DELETE FROM notes WHERE dirty = 0 AND server_seq IS NOT NULL
         AND profile = ? AND id NOT IN (SELECT id FROM keep_ids)`,
        [profile],
      );
      this.db.exec("DELETE FROM keep_ids");
      return { count: n };
    });
  }

  exportAll(): Note[] {
    return this.db.all<NoteRow>("SELECT * FROM notes ORDER BY created_at").map(rowToNote);
  }

  metaGet(key: string): string | null {
    return (
      this.db.all<{ value: string }>("SELECT value FROM meta WHERE key = ?", [key])[0]?.value ??
      null
    );
  }

  metaSet(key: string, value: string): void {
    this.db.exec(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [key, value],
    );
  }

  resetSyncCursors(): void {
    this.db.exec(
      "DELETE FROM meta WHERE key LIKE 'pullCursor:%' OR key LIKE 'fullResync:%' OR key IN ('pullCursor', 'fullResync')",
    );
  }

  /** Dispatch a protocol method. */
  call(method: string, params: unknown): unknown {
    const p = params as never;
    switch (method) {
      case "notes.get":
        return this.get((p as DbParams["notes.get"]).id);
      case "notes.candidates":
        return this.candidates(
          (p as DbParams["notes.candidates"]).domains,
          (p as DbParams["notes.candidates"]).profile,
        );
      case "notes.put":
        return this.put(p);
      case "notes.search":
        return this.search(p);
      case "notes.domains":
        return this.domains((p as DbParams["notes.domains"]).profile);
      case "notes.tags":
        return this.tags((p as DbParams["notes.tags"]).profile);
      case "notes.dirty":
        return this.dirty((p as DbParams["notes.dirty"]).limit);
      case "notes.applyPushResults":
        return this.applyPushResults((p as DbParams["notes.applyPushResults"]).results);
      case "notes.applyRemote":
        return this.applyRemote(p);
      case "notes.markExpired":
        return this.markExpired(p);
      case "notes.purgeTombstones":
        return this.purgeTombstones(p);
      case "notes.reminders":
        return this.reminders(p);
      case "notes.dueUnnotified":
        return this.dueUnnotified(p);
      case "notes.markReminded":
        return this.markReminded(p);
      case "notes.counts":
        return this.counts();
      case "notes.resetForIdentity":
        return this.resetForIdentity((p as DbParams["notes.resetForIdentity"]).mode);
      case "notes.deleteMissing":
        return this.deleteMissing(
          (p as DbParams["notes.deleteMissing"]).keepIds,
          (p as DbParams["notes.deleteMissing"]).profile,
        );
      case "notes.exportAll":
        return this.exportAll();
      case "meta.get":
        return this.metaGet((p as DbParams["meta.get"]).key);
      case "meta.set":
        return this.metaSet((p as DbParams["meta.set"]).key, (p as DbParams["meta.set"]).value);
      case "meta.resetSyncCursors":
        return this.resetSyncCursors();
      default:
        throw new Error(`Unknown db method ${method}`);
    }
  }
}
