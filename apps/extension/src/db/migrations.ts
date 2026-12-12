/** Ordered migrations. `PRAGMA user_version` stores the number of applied entries. */
export const MIGRATIONS: string[] = [
  `
CREATE TABLE notes (
  id            TEXT PRIMARY KEY,
  domain        TEXT NOT NULL,
  match_mode    TEXT NOT NULL CHECK (match_mode IN ('exact','ignoreQuery','pathPrefix','domain','wildcard')),
  match_key     TEXT NOT NULL,
  url           TEXT NOT NULL,
  page_title    TEXT NOT NULL DEFAULT '',
  body          TEXT NOT NULL DEFAULT '',
  tags          TEXT NOT NULL DEFAULT '[]',
  anchor        TEXT NULL,
  is_todo       INTEGER NOT NULL DEFAULT 0,
  is_done       INTEGER NOT NULL DEFAULT 0,
  remind_at     INTEGER NULL,
  reminded_at   INTEGER NULL,
  expires_at    INTEGER NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  deleted_at    INTEGER NULL,
  version       INTEGER NOT NULL DEFAULT 1,
  device_id     TEXT NOT NULL,
  server_seq    INTEGER NULL,
  dirty         INTEGER NOT NULL DEFAULT 1,
  sync_error    TEXT NULL
);
CREATE INDEX ix_notes_domain   ON notes(domain) WHERE deleted_at IS NULL;
CREATE INDEX ix_notes_dirty    ON notes(dirty) WHERE dirty = 1;
CREATE INDEX ix_notes_updated  ON notes(updated_at DESC);
CREATE INDEX ix_notes_remind   ON notes(remind_at) WHERE remind_at IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX ix_notes_expires  ON notes(expires_at) WHERE expires_at IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE VIRTUAL TABLE notes_fts USING fts5(
  body, page_title, match_key, tags,
  content='notes', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER notes_ai AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts(rowid, body, page_title, match_key, tags)
  VALUES (new.rowid, new.body, new.page_title, new.match_key, new.tags);
END;
CREATE TRIGGER notes_ad AFTER DELETE ON notes BEGIN
  INSERT INTO notes_fts(notes_fts, rowid, body, page_title, match_key, tags)
  VALUES ('delete', old.rowid, old.body, old.page_title, old.match_key, old.tags);
END;
CREATE TRIGGER notes_au AFTER UPDATE ON notes BEGIN
  INSERT INTO notes_fts(notes_fts, rowid, body, page_title, match_key, tags)
  VALUES ('delete', old.rowid, old.body, old.page_title, old.match_key, old.tags);
  INSERT INTO notes_fts(rowid, body, page_title, match_key, tags)
  VALUES (new.rowid, new.body, new.page_title, new.match_key, new.tags);
END;
`,
  // 2: profiles. Existing notes belong to "default". The old user-global pull cursor becomes a
  // per-profile cursor; an install that had synced does one full resync of "default" so notes of
  // other profiles that an older version pulled (and stored without profile) are dropped again.
  `
ALTER TABLE notes ADD COLUMN profile TEXT NOT NULL DEFAULT 'default';
CREATE INDEX ix_notes_profile_domain ON notes(profile, domain) WHERE deleted_at IS NULL;
INSERT OR REPLACE INTO meta (key, value)
  SELECT 'fullResync:default', '1' WHERE EXISTS (SELECT 1 FROM meta WHERE key = 'pullCursor');
DELETE FROM meta WHERE key IN ('pullCursor', 'fullResync');
`,
];

/** Minimal sync SQLite surface used by migrations and the repository. */
export interface SqlDb {
  /** Run statements without results (may contain several statements when no bind is given). */
  exec(sql: string, bind?: unknown[] | Record<string, unknown>): void;
  /** Run a query and return all rows as objects. */
  all<T = Record<string, unknown>>(sql: string, bind?: unknown[] | Record<string, unknown>): T[];
}

export function runMigrations(db: SqlDb): void {
  const row = db.all<{ user_version: number }>("PRAGMA user_version")[0];
  const current = row?.user_version ?? 0;
  for (let i = current; i < MIGRATIONS.length; i++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[i] as string);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
}
