import { beforeEach, describe, expect, test } from "bun:test";
import type { Note } from "@wn/shared";
import { bunDb } from "./bun-sqlite.ts";
import { MIGRATIONS, runMigrations } from "./migrations.ts";
import { Repo } from "./repo.ts";
import { type NoteRow, noteToParams, rowToNote } from "./row-mapping.ts";
import { compareLww, decidePushResult, decideRemote } from "./sync-merge.ts";

let n = 0;
function note(over: Partial<Note> = {}): Note {
  n++;
  const t = new Date(1_700_000_000_000 + n * 1000).toISOString();
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    domain: "example.com",
    matchMode: "exact",
    matchKey: `example.com/p${n}`,
    url: `https://example.com/p${n}`,
    pageTitle: "Page",
    body: `body ${n}`,
    tags: [],
    anchor: null,
    isTodo: false,
    isDone: false,
    remindAt: null,
    expiresAt: null,
    createdAt: t,
    updatedAt: t,
    deletedAt: null,
    version: 1,
    deviceId: "devA",
    seq: null,
    profile: "default",
    ...over,
  };
}

let repo: Repo;
beforeEach(() => {
  const db = bunDb();
  runMigrations(db);
  repo = new Repo(db);
});

describe("LWW compare", () => {
  const base = { updatedAt: "2026-01-01T00:00:00.000Z", version: 2, deviceId: "b" };
  test("updatedAt, then version, then deviceId", () => {
    expect(compareLww({ ...base, updatedAt: "2026-01-02T00:00:00.000Z" }, base)).toBeGreaterThan(0);
    expect(compareLww({ ...base, version: 3 }, base)).toBeGreaterThan(0);
    expect(compareLww({ ...base, deviceId: "c" }, base)).toBeGreaterThan(0);
    expect(compareLww({ ...base, deviceId: "a" }, base)).toBeLessThan(0);
    expect(compareLww(base, { ...base })).toBe(0);
  });
});

describe("merge decisions (section 7.4)", () => {
  const local = note({ version: 2, updatedAt: "2026-01-01T00:00:10.000Z" });
  test("remote only -> insert", () => expect(decideRemote(null, local)).toBe("insert"));
  test("clean local -> overwrite", () =>
    expect(decideRemote({ note: local, dirty: false }, { ...local, version: 1 })).toBe(
      "overwrite",
    ));
  test("dirty local, remote newer -> remote wins", () =>
    expect(
      decideRemote(
        { note: local, dirty: true },
        { ...local, updatedAt: "2026-01-01T00:00:20.000Z" },
      ),
    ).toBe("overwrite"));
  test("dirty local, local newer -> keep local", () =>
    expect(
      decideRemote(
        { note: local, dirty: true },
        { ...local, updatedAt: "2026-01-01T00:00:05.000Z", version: 9 },
      ),
    ).toBe("keepLocal"));
  test("push results", () => {
    expect(decidePushResult("applied", 3, 3)).toEqual({ kind: "markClean", dirty: false });
    expect(decidePushResult("applied", 4, 3)).toEqual({ kind: "markClean", dirty: true });
    expect(decidePushResult("stale", 3, 3)).toEqual({ kind: "overwrite" });
    expect(decidePushResult("stale", 4, 3)).toEqual({ kind: "keepDirty" });
    expect(decidePushResult("rejected", 3, 3)).toEqual({ kind: "reject" });
    expect(decidePushResult("rejected", 4, 3)).toEqual({ kind: "keepDirty" });
    expect(decidePushResult("applied", null, 3)).toEqual({ kind: "ignore" });
  });
});

describe("repo", () => {
  test("put/get round trip keeps every field", () => {
    const x = note({
      tags: ["a", "b"],
      isTodo: true,
      remindAt: "2030-01-01T00:00:00.000Z",
      anchor: {
        v: 1,
        quote: { exact: "q", prefix: "p", suffix: "s" },
        position: { start: 1, end: 2 },
        textLength: 9,
      },
    });
    repo.put({ note: x, dirty: true });
    expect(repo.get(x.id)).toEqual(x);
  });

  test("candidates only return non-deleted notes of the given domains", () => {
    const a = note();
    const b = note({ domain: "other.com", matchKey: "other.com/x" });
    const c = note({ deletedAt: new Date().toISOString() });
    for (const x of [a, b, c]) repo.put({ note: x, dirty: true });
    expect(repo.candidates(["example.com"], "default").map((x) => x.id)).toEqual([a.id]);
  });

  test("dirty list excludes rejected and clean notes; counts", () => {
    const a = note();
    const b = note();
    const c = note();
    repo.put({ note: a, dirty: true });
    repo.put({ note: b, dirty: false });
    repo.put({ note: c, dirty: true });
    repo.applyPushResults([
      { id: c.id, pushedVersion: 1, status: "rejected", seq: null, error: "bad" },
    ]);
    expect(repo.dirty(10).map((x) => x.id)).toEqual([a.id]);
    expect(repo.counts()).toEqual({ pending: 1, rejected: 1 });
    // editing clears the error
    repo.put({ note: { ...c, version: 2 }, dirty: true });
    expect(repo.counts()).toEqual({ pending: 2, rejected: 0 });
  });

  test("applyPushResults: applied keeps dirty if edited meanwhile; stale overwrites", () => {
    const a = note({ version: 2 });
    repo.put({ note: a, dirty: true });
    repo.applyPushResults([{ id: a.id, pushedVersion: 1, status: "applied", seq: 10 }]);
    expect(repo.dirty(10)).toHaveLength(1);
    repo.applyPushResults([{ id: a.id, pushedVersion: 2, status: "applied", seq: 11 }]);
    expect(repo.dirty(10)).toHaveLength(0);
    expect(repo.get(a.id)?.seq).toBe(11);

    const b = note();
    repo.put({ note: b, dirty: true });
    const server = { ...b, body: "server wins", version: 5, seq: 77 };
    const r = repo.applyPushResults([
      { id: b.id, pushedVersion: 1, status: "stale", seq: 77, note: server },
    ]);
    expect(r.changedIds).toEqual([b.id]);
    expect(repo.get(b.id)?.body).toBe("server wins");
    expect(repo.dirty(10)).toHaveLength(0);
  });

  test("applyRemote: insert, overwrite clean, LWW against dirty, cursor in the same transaction", () => {
    const fresh = note({ seq: 1 });
    const clean = note();
    repo.put({ note: clean, dirty: false });
    const dirtyLocal = note({ updatedAt: "2026-06-01T00:00:00.000Z", version: 4 });
    repo.put({ note: dirtyLocal, dirty: true });
    const dirtyLoser = note({ updatedAt: "2026-06-01T00:00:00.000Z", version: 2 });
    repo.put({ note: dirtyLoser, dirty: true });

    const res = repo.applyRemote({
      notes: [
        fresh,
        { ...clean, body: "from server", version: 3, seq: 2 },
        { ...dirtyLocal, body: "older remote", updatedAt: "2026-05-01T00:00:00.000Z", seq: 3 },
        {
          ...dirtyLoser,
          body: "newer remote",
          version: 3,
          updatedAt: "2026-07-01T00:00:00.000Z",
          seq: 4,
        },
      ],
      cursor: "4",
      profile: "default",
    });
    expect(res.changedIds.sort()).toEqual([fresh.id, clean.id, dirtyLoser.id].sort());
    expect(repo.get(clean.id)?.body).toBe("from server");
    expect(repo.get(dirtyLocal.id)?.body).toBe(dirtyLocal.body); // local wins, stays dirty
    expect(repo.get(dirtyLocal.id)?.seq).toBe(3);
    expect(repo.get(dirtyLoser.id)?.body).toBe("newer remote");
    expect(repo.dirty(10).map((x) => x.id)).toEqual([dirtyLocal.id]);
    expect(repo.metaGet("pullCursor:default")).toBe("4");
  });

  test("markExpired tombstones notes past the grace period", () => {
    const now = Date.now();
    const old = note({ expiresAt: new Date(now - 8 * 86_400_000).toISOString() });
    const recent = note({ expiresAt: new Date(now - 86_400_000).toISOString() });
    repo.put({ note: old, dirty: false });
    repo.put({ note: recent, dirty: false });
    const r = repo.markExpired({ now, graceMs: 7 * 86_400_000, deviceId: "me" });
    expect(r.changedIds).toEqual([old.id]);
    const t = repo.get(old.id);
    expect(t?.deletedAt).not.toBeNull();
    expect(t?.version).toBe(2);
    expect(t?.deviceId).toBe("me");
    expect(repo.dirty(10).map((x) => x.id)).toEqual([old.id]);
  });

  test("purgeTombstones respects requireSynced", () => {
    const longAgo = new Date(Date.now() - 40 * 86_400_000).toISOString();
    const synced = note({ deletedAt: longAgo, seq: 5 });
    const unsynced = note({ deletedAt: longAgo });
    repo.put({ note: synced, dirty: false });
    repo.put({ note: unsynced, dirty: true });
    expect(
      repo.purgeTombstones({ olderThan: Date.now() - 30 * 86_400_000, requireSynced: true }).count,
    ).toBe(1);
    expect(repo.get(unsynced.id)).not.toBeNull();
    expect(
      repo.purgeTombstones({ olderThan: Date.now() - 30 * 86_400_000, requireSynced: false }).count,
    ).toBe(1);
  });

  test("reminders and dueUnnotified", () => {
    const now = Date.now();
    const soon = note({ remindAt: new Date(now + 3600_000).toISOString() });
    const due = note({ remindAt: new Date(now - 3600_000).toISOString() });
    const doneTodo = note({
      remindAt: new Date(now - 3600_000).toISOString(),
      isTodo: true,
      isDone: true,
    });
    for (const x of [soon, due, doneTodo]) repo.put({ note: x, dirty: false });
    const p = "default";
    expect(
      repo.reminders({ from: now, to: now + 86_400_000, limit: 10, profile: p }).map((r) => r.id),
    ).toEqual([soon.id]);
    const dueNow = () => repo.dueUnnotified({ now, lookbackMs: 86_400_000, profile: p });
    expect(dueNow().map((x) => x.id)).toEqual([due.id]);
    repo.markReminded({ id: due.id, at: now });
    expect(dueNow()).toHaveLength(0);
    // reminded_at survives edits
    repo.put({ note: { ...due, version: 2 }, dirty: true });
    expect(dueNow()).toHaveLength(0);
  });

  test("resetForIdentity merge / discard and deleteMissing", () => {
    const a = note({ seq: 3 });
    const b = note({ seq: 4 });
    repo.put({ note: a, dirty: false });
    repo.put({ note: b, dirty: false });
    repo.resetForIdentity("merge");
    expect(repo.dirty(10)).toHaveLength(2);
    expect(repo.get(a.id)?.seq).toBeNull();

    repo.put({ note: a, dirty: false });
    repo.put({ note: b, dirty: false });
    expect(repo.deleteMissing([a.id], "default").count).toBe(1);
    expect(repo.get(b.id)).toBeNull();
    repo.resetForIdentity("discard");
    expect(repo.exportAll()).toHaveLength(0);
  });
});

describe("search", () => {
  function seed() {
    const a = note({
      body: "Retry with exponential backoff",
      tags: ["work", "api"],
      isTodo: true,
      domain: "docs.example.com",
      matchKey: "docs.example.com/retries",
    });
    const b = note({
      body: "Buy milk",
      tags: ["home"],
      domain: "shop.test",
      matchKey: "shop.test/list",
      remindAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    const c = note({ body: "Old thing", expiresAt: new Date(Date.now() - 1000).toISOString() });
    const d = note({ body: "deleted note", deletedAt: new Date().toISOString() });
    for (const x of [a, b, c, d]) repo.put({ note: x, dirty: false });
    return { a, b, c, d };
  }

  test("full text with prefix terms, and FTS stays in sync with updates", () => {
    const { a } = seed();
    const q = (s: string) =>
      repo.search({ filter: { q: s }, now: Date.now() }).items.map((x) => x.id);
    expect(q("expon back")).toEqual([a.id]);
    repo.put({ note: { ...a, body: "Totally different", version: 2 }, dirty: true });
    expect(q("expon")).toEqual([]);
    expect(q("totally")).toEqual([a.id]);
  });

  test("filters: deleted, todo, tags, domain, reminder, expiry", () => {
    const { a, b, c, d } = seed();
    const s = (f: object) =>
      repo
        .search({ filter: f, now: Date.now() })
        .items.map((x) => x.id)
        .sort();
    expect(s({})).toEqual([a.id, b.id, c.id].sort());
    expect(s({ deleted: "only" })).toEqual([d.id]);
    expect(s({ todo: "open" })).toEqual([a.id]);
    expect(s({ tags: ["work", "api"] })).toEqual([a.id]);
    expect(s({ tags: ["work", "home"] })).toEqual([]);
    expect(s({ domain: "example.com", includeSubdomains: true })).toContain(a.id);
    expect(s({ domain: "example.com" })).not.toContain(a.id);
    expect(s({ reminder: "upcoming" })).toEqual([b.id]);
    expect(s({ expiry: "expired" })).toEqual([c.id]);
    expect(s({ expiry: "active" })).toEqual([a.id, b.id].sort());
    expect(s({ key: "retries" })).toEqual([a.id]);
  });

  test("paging and totals", () => {
    for (let i = 0; i < 7; i++) repo.put({ note: note(), dirty: false });
    const p = repo.search({ filter: { pageSize: 3, page: 3 }, now: Date.now() });
    expect(p.items).toHaveLength(1);
    expect(p.total).toBe(7);
    const beyond = repo.search({ filter: { pageSize: 3, page: 9 }, now: Date.now() });
    expect(beyond.items).toHaveLength(0);
    expect(beyond.total).toBe(7);
  });

  test("domains and tags aggregates", () => {
    seed();
    expect(repo.domains("default").find((x) => x.domain === "shop.test")?.count).toBe(1);
    expect(
      repo
        .tags("default")
        .map((t) => t.tag)
        .sort(),
    ).toEqual(["api", "home", "work"]);
  });
});

describe("profiles", () => {
  test("migration 2 gives existing rows the default profile and turns the cursor into a full resync", () => {
    const db = bunDb();
    db.exec(MIGRATIONS[0] as string);
    db.exec("PRAGMA user_version = 1");
    const old = note();
    const v1: Record<string, unknown> = { ...noteToParams(old), $dirty: 0 };
    delete v1.$profile; // the v1 table has no profile column
    db.exec(
      `INSERT INTO notes (id, domain, match_mode, match_key, url, page_title, body, tags, anchor,
        is_todo, is_done, remind_at, expires_at, created_at, updated_at, deleted_at, version,
        device_id, server_seq, dirty)
       VALUES ($id, $domain, $match_mode, $match_key, $url, $page_title, $body, $tags, $anchor,
        $is_todo, $is_done, $remind_at, $expires_at, $created_at, $updated_at, $deleted_at, $version,
        $device_id, $server_seq, $dirty)`,
      v1,
    );
    db.exec("INSERT INTO meta (key, value) VALUES ('pullCursor', '42')");
    runMigrations(db);
    const r = new Repo(db);
    expect(r.get(old.id)?.profile).toBe("default");
    expect(r.metaGet("pullCursor")).toBeNull();
    expect(r.metaGet("fullResync:default")).toBe("1");
    expect(r.candidates(["example.com"], "default").map((x) => x.id)).toEqual([old.id]);
  });

  test("a fresh install has no pending full resync", () => {
    expect(repo.metaGet("fullResync:default")).toBeNull();
  });

  test("row mapping keeps the profile both ways; an empty column reads as default", () => {
    const w = note({ profile: "work" });
    expect(noteToParams(w).$profile).toBe("work");
    repo.put({ note: w, dirty: true });
    expect(repo.get(w.id)).toEqual(w);
    const row = { ...(noteToParams(w) as unknown as Record<string, unknown>) };
    const plain = Object.fromEntries(Object.entries(row).map(([k, v]) => [k.slice(1), v]));
    expect(rowToNote({ ...(plain as unknown as NoteRow), profile: "" }).profile).toBe("default");
  });

  test("queries only see the given profile; dirty and counts span all profiles", () => {
    const now = Date.now();
    const d = note({ tags: ["home"], remindAt: new Date(now + 3600_000).toISOString() });
    const w = note({
      profile: "work",
      tags: ["job"],
      domain: "work.test",
      matchKey: "work.test/a",
      remindAt: new Date(now - 60_000).toISOString(),
    });
    repo.put({ note: d, dirty: true });
    repo.put({ note: w, dirty: true });
    expect(repo.candidates(["example.com", "work.test"], "default").map((x) => x.id)).toEqual([
      d.id,
    ]);
    expect(repo.candidates(["example.com", "work.test"], "work").map((x) => x.id)).toEqual([w.id]);
    const ids = (profile?: string) =>
      repo.search({ filter: { profile }, now }).items.map((x) => x.id);
    expect(ids("default")).toEqual([d.id]);
    expect(ids("work")).toEqual([w.id]);
    expect(ids(undefined).sort()).toEqual([d.id, w.id].sort());
    expect(repo.search({ filter: { profile: "work", q: "body" }, now }).total).toBe(1);
    expect(repo.domains("work").map((x) => x.domain)).toEqual(["work.test"]);
    expect(repo.tags("default").map((x) => x.tag)).toEqual(["home"]);
    expect(repo.tags("private")).toEqual([]);
    const range = { from: now - 86_400_000, to: now + 86_400_000, limit: 10 };
    expect(repo.reminders({ ...range, profile: "default" }).map((x) => x.id)).toEqual([d.id]);
    expect(repo.dueUnnotified({ now, lookbackMs: 86_400_000, profile: "default" })).toEqual([]);
    expect(
      repo.dueUnnotified({ now, lookbackMs: 86_400_000, profile: "work" }).map((x) => x.id),
    ).toEqual([w.id]);
    expect(
      repo
        .dirty(10)
        .map((x) => x.id)
        .sort(),
    ).toEqual([d.id, w.id].sort());
    expect(repo.counts().pending).toBe(2);
  });

  test("a remote note keeps the server's profile; deleteMissing stays inside one profile", () => {
    const d = note({ seq: 1 });
    const w = note({ seq: 2, profile: "work" });
    repo.put({ note: d, dirty: false });
    repo.put({ note: w, dirty: false });
    // a clean local row is overwritten with the server state, profile included
    repo.applyRemote({ notes: [{ ...d, profile: "work", seq: 3 }], cursor: "3", profile: "work" });
    expect(repo.get(d.id)?.profile).toBe("work");
    repo.put({ note: { ...d, profile: "default" }, dirty: false });
    expect(repo.deleteMissing([], "work").count).toBe(1);
    expect(repo.get(w.id)).toBeNull();
    expect(repo.get(d.id)).not.toBeNull();
  });

  test("applyRemote: a note that moved away from the pulled profile is deleted locally", () => {
    const clean = note({ seq: 1 });
    const absent = note({ seq: 2 });
    const dirtyOld = note({ seq: 3 });
    const dirtyNew = note({ seq: 4 });
    repo.put({ note: clean, dirty: false });
    repo.put({ note: dirtyOld, dirty: true });
    repo.put({ note: dirtyNew, dirty: true });
    const later = (n: Note, mins: number): string =>
      new Date(Date.parse(n.updatedAt) + mins * 60_000).toISOString();
    const moved = (n: Note, mins: number, seq: number): Note => ({
      ...n,
      profile: "work",
      version: n.version + 1,
      updatedAt: later(n, mins),
      seq,
    });
    // dirtyNew was edited locally after the move: the local edit wins (LWW), like any dirty note.
    repo.put({ note: { ...dirtyNew, updatedAt: later(dirtyNew, 10), version: 5 }, dirty: true });
    const res = repo.applyRemote({
      notes: [
        moved(clean, 1, 5),
        moved(absent, 1, 6),
        moved(dirtyOld, 1, 7),
        moved(dirtyNew, 1, 8),
      ],
      cursor: "8",
      profile: "default",
    });
    expect(repo.get(clean.id)).toBeNull();
    expect(repo.get(absent.id)).toBeNull(); // never inserted
    expect(repo.get(dirtyOld.id)).toBeNull(); // the move is newer than the local edit
    expect(repo.get(dirtyNew.id)?.profile).toBe("default");
    expect(repo.get(dirtyNew.id)?.version).toBe(5);
    expect(repo.dirty(10).map((x) => x.id)).toEqual([dirtyNew.id]); // pushed back next sync
    expect(res.changedIds.sort()).toEqual([clean.id, dirtyOld.id].sort());
    expect(repo.metaGet("pullCursor:default")).toBe("8");
  });

  test("applyRemote: a moved-away note is kept under its new profile when that profile is cached", () => {
    const d = note({ seq: 1 });
    repo.put({ note: d, dirty: false });
    repo.applyRemote({ notes: [], cursor: "9", profile: "work" }); // this browser also syncs "work"
    repo.applyRemote({
      notes: [{ ...d, profile: "work", version: 2, seq: 2 }],
      cursor: "2",
      profile: "default",
    });
    expect(repo.get(d.id)?.profile).toBe("work");
    expect(repo.search({ filter: { profile: "default" }, now: Date.now() }).total).toBe(0);
  });

  test("cursors are stored per profile and reset together", () => {
    repo.applyRemote({ notes: [], cursor: "7", profile: "work" });
    repo.applyRemote({ notes: [], cursor: "3", profile: "default" });
    repo.metaSet("fullResync:work", "1");
    expect(repo.metaGet("pullCursor:work")).toBe("7");
    expect(repo.metaGet("pullCursor:default")).toBe("3");
    expect(() => repo.applyRemote({ notes: [], cursor: "1" })).toThrow("profile");
    repo.resetSyncCursors();
    expect(repo.metaGet("pullCursor:work")).toBeNull();
    expect(repo.metaGet("pullCursor:default")).toBeNull();
    expect(repo.metaGet("fullResync:work")).toBeNull();
  });
});
