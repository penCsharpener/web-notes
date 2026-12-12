import { beforeEach, describe, expect, test } from "bun:test";
import type { Note, PullResponse, PushRequest, PushResponse, PushResult } from "@wn/shared";
import { bunDb } from "../db/bun-sqlite.ts";
import { runMigrations } from "../db/migrations.ts";
import type { DbMethod, DbParams, DbResult } from "../db/protocol.ts";
import { Repo } from "../db/repo.ts";
import { compareLww } from "../db/sync-merge.ts";
import { ApiError, type SyncApi } from "./api-client.ts";
import { capBatch, syncOnce, TOO_LARGE_ERROR } from "./sync.ts";

class FakeServer implements SyncApi {
  notes = new Map<string, Note>();
  seq = 0;
  purgedThrough = 0;
  pushes = 0;
  pulledProfiles: string[] = [];
  /** Server-internal former_profiles per note id (never part of a Note). */
  former = new Map<string, string[]>();
  put(n: Note): Note {
    const stored = { ...n, seq: ++this.seq };
    const cur = this.notes.get(n.id);
    if (cur && cur.profile !== n.profile) {
      // like the real upsert: add the old profile once, drop the new one (A -> B -> A leaves [B])
      const f = this.former.get(n.id) ?? [];
      this.former.set(
        n.id,
        [...f, ...(f.includes(cur.profile) ? [] : [cur.profile])].filter((p) => p !== n.profile),
      );
    }
    this.notes.set(n.id, stored);
    return stored;
  }
  async push(req: PushRequest): Promise<PushResponse> {
    this.pushes++;
    const results: PushResult[] = req.notes.map((n) => {
      if (!n.matchKey)
        return {
          id: n.id,
          status: "rejected",
          seq: null,
          note: null,
          error: "matchKey: must not be empty",
        };
      const cur = this.notes.get(n.id);
      if (!cur || compareLww(n, cur) > 0) {
        return { id: n.id, status: "applied", seq: this.put(n).seq, note: null, error: null };
      }
      return { id: n.id, status: "stale", seq: cur.seq, note: cur, error: null };
    });
    return { results, serverTime: new Date().toISOString() };
  }
  /**
   * Like the real server: `profile`'s notes plus notes that moved away from it (former_profiles, with
   * their new profile); at the end the cursor jumps to the max seq.
   */
  async pull(since: number, limit: number, profile: string): Promise<PullResponse> {
    this.pulledProfiles.push(profile);
    if (since > 0 && since < this.purgedThrough)
      throw new ApiError("cursorExpired", "expired", 410);
    const all = [...this.notes.values()]
      .filter(
        (n) =>
          (n.seq ?? 0) > since &&
          (n.profile === profile || (this.former.get(n.id) ?? []).includes(profile)),
      )
      .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    const page = all.slice(0, limit);
    const hasMore = all.length > limit;
    const last = page.length ? (page[page.length - 1]?.seq ?? since) : since;
    return {
      notes: page,
      nextCursor: hasMore ? last : Math.max(last, this.seq),
      hasMore,
      serverTime: new Date().toISOString(),
    };
  }
}

let n = 0;
const note = (over: Partial<Note> = {}): Note => {
  n++;
  const t = new Date(1_800_000_000_000 + n * 1000).toISOString();
  return {
    id: `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`,
    domain: "a.com",
    matchMode: "exact",
    matchKey: `a.com/${n}`,
    url: `https://a.com/${n}`,
    pageTitle: "",
    body: `b${n}`,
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
};

function client(server: SyncApi, userId = "u1", profile = "default") {
  const db = bunDb();
  runMigrations(db);
  const repo = new Repo(db);
  const run = <M extends DbMethod>(m: M, p: DbParams[M]) =>
    Promise.resolve(repo.call(m, p) as DbResult[M]);
  const settings = { userId, deviceId: "devA", serverUrl: "http://s", profile };
  const sync = () => syncOnce({ db: run, api: server, settings, now: Date.now });
  return { repo, sync, settings };
}

let server: FakeServer;
beforeEach(() => {
  server = new FakeServer();
});

describe("syncOnce", () => {
  test("pushes dirty notes, marks them clean, and pulls the cursor", async () => {
    const c = client(server);
    const a = note();
    c.repo.put({ note: a, dirty: true });
    const out = await c.sync();
    expect(out.sent).toBe(1);
    expect(server.notes.get(a.id)).toBeDefined();
    expect(c.repo.dirty(10)).toHaveLength(0);
    expect(c.repo.get(a.id)?.seq).toBe(1);
    expect(c.repo.metaGet("pullCursor:default")).toBe("1");
    const again = await c.sync();
    expect(again.sent).toBe(0);
    expect(server.pushes).toBe(1);
  });

  test("a second device receives notes and the later edit wins on both", async () => {
    const c1 = client(server);
    const c2 = client(server);
    const a = note({ updatedAt: "2027-01-01T00:00:00.000Z" });
    c1.repo.put({ note: a, dirty: true });
    await c1.sync();
    await c2.sync();
    expect(c2.repo.get(a.id)?.body).toBe(a.body);

    // both edit offline; c2's edit is later
    c1.repo.put({
      note: { ...a, body: "from 1", version: 2, updatedAt: "2027-01-02T00:00:00.000Z", seq: 1 },
      dirty: true,
    });
    c2.repo.put({
      note: {
        ...a,
        body: "from 2",
        version: 2,
        updatedAt: "2027-01-03T00:00:00.000Z",
        deviceId: "devB",
        seq: 1,
      },
      dirty: true,
    });
    await c2.sync();
    await c1.sync(); // push is stale, server copy replaces the local one
    expect(c1.repo.get(a.id)?.body).toBe("from 2");
    expect(c1.repo.dirty(10)).toHaveLength(0);
    await c2.sync();
    expect(c2.repo.get(a.id)?.body).toBe("from 2");
    expect(server.notes.get(a.id)?.body).toBe("from 2");
  });

  test("a rejected note does not block the others and is excluded until edited", async () => {
    const c = client(server);
    const good = note();
    const bad = note({ matchKey: "" });
    c.repo.put({ note: good, dirty: true });
    c.repo.put({ note: bad, dirty: true });
    await c.sync();
    expect(server.notes.has(good.id)).toBe(true);
    expect(c.repo.counts()).toEqual({ pending: 0, rejected: 1 });
    const before = server.pushes;
    await c.sync();
    expect(server.pushes).toBe(before); // nothing left to push
  });

  test("pulls tombstones and 410 triggers a full resync that deletes missing clean notes", async () => {
    const c = client(server);
    const keep = server.put(note());
    const gone = note({ seq: 99 });
    c.repo.put({ note: gone, dirty: false });
    c.repo.metaSet("syncIdentity", "u1|http://s");
    c.repo.metaSet("pullCursor:default", "5");
    server.purgedThrough = 50;
    await c.sync();
    expect(c.repo.get(keep.id)).not.toBeNull();
    expect(c.repo.get(gone.id)).toBeNull();
    expect(c.repo.metaGet("pullCursor:default")).toBe(String(server.seq));
  });

  test("changing identity re-marks all notes dirty and resets the cursor", async () => {
    const c = client(server, "u1");
    const a = note();
    c.repo.put({ note: a, dirty: true });
    await c.sync();
    const c2 = { ...c };
    const other = new FakeServer();
    const run = <M extends DbMethod>(m: M, p: DbParams[M]) =>
      Promise.resolve(c2.repo.call(m, p) as DbResult[M]);
    await syncOnce({
      db: run,
      api: other,
      settings: { userId: "u2", deviceId: "devA", serverUrl: "http://s", profile: "default" },
      now: Date.now,
    });
    expect(other.notes.has(a.id)).toBe(true);
    expect(c2.repo.metaGet("syncIdentity")).toBe("u2|http://s");
  });

  test("push failure is reported but the pull phase still runs and local data is untouched", async () => {
    const c = client(server);
    const a = note();
    c.repo.put({ note: a, dirty: true });
    const remote = server.put(note());
    server.push = async () => {
      throw new ApiError("offline", "down");
    };
    const out = await c.sync();
    expect(out.pushError?.message).toBe("down");
    expect(c.repo.get(remote.id)).not.toBeNull(); // pulled despite the failed push
    expect(c.repo.get(a.id)).not.toBeNull();
    expect(c.repo.dirty(10)).toHaveLength(1);
  });

  test("capBatch limits by serialized size but always keeps one note", () => {
    const big = [note({ body: "x".repeat(500) }), note({ body: "y".repeat(500) }), note()];
    expect(capBatch(big, 1200)).toHaveLength(1);
    expect(capBatch(big, 100)).toHaveLength(1);
    expect(capBatch(big, 1_000_000)).toHaveLength(3);
  });

  test("a 413 halves the batch; a single oversized note is rejected locally", async () => {
    const c = client(server);
    const huge = note({ body: "h".repeat(3000) });
    const small = [note(), note(), note()];
    c.repo.put({ note: huge, dirty: true });
    for (const x of small) c.repo.put({ note: x, dirty: true });
    const orig = server.push.bind(server);
    const sizes: number[] = [];
    server.push = async (req) => {
      sizes.push(req.notes.length);
      if (JSON.stringify(req).length > 1000) throw new ApiError("http", "too big", 413);
      return orig(req);
    };
    await c.sync();
    expect(sizes[0]).toBe(4);
    for (const x of small) expect(server.notes.has(x.id)).toBe(true);
    expect(server.notes.has(huge.id)).toBe(false);
    expect(c.repo.counts().rejected).toBe(1);
    expect(c.repo.get(huge.id)).not.toBeNull();
    const errRow = c.repo.exportAll().find((n) => n.id === huge.id);
    expect(errRow).toBeDefined();
    expect(TOO_LARGE_ERROR).toContain("too large");
  });

  test("an interrupted full resync resumes as a full resync", async () => {
    const c = client(server);
    const keep = server.put(note());
    const gone = note({ seq: 99 });
    c.repo.put({ note: gone, dirty: false });
    c.repo.metaSet("syncIdentity", "u1|http://s");
    c.repo.metaSet("pullCursor:default", "5");
    server.purgedThrough = 50;
    const origPull = server.pull.bind(server);
    let calls = 0;
    server.pull = async (since, limit, profile) => {
      calls++;
      if (calls === 2) throw new ApiError("offline", "dropped"); // after the 410
      return origPull(since, limit, profile);
    };
    await expect(c.sync()).rejects.toThrow("dropped");
    expect(c.repo.metaGet("fullResync:default")).toBe("1");
    expect(c.repo.get(gone.id)).not.toBeNull();
    server.purgedThrough = 0;
    // cursor is not expired any more, yet the pending flag forces a full resync
    c.repo.metaSet("pullCursor:default", String(server.seq));
    await c.sync();
    expect(c.repo.get(keep.id)).not.toBeNull();
    expect(c.repo.get(gone.id)).toBeNull();
    expect(c.repo.metaGet("fullResync:default")).toBe("0");
  });

  test("applyRemote aborts when the sync identity changed mid-sync", () => {
    const c = client(server);
    c.repo.metaSet("syncIdentity", "u2|http://s");
    expect(() =>
      c.repo.applyRemote({
        notes: [note({ seq: 1 })],
        cursor: "1",
        profile: "default",
        expectedIdentity: "u1|http://s",
      }),
    ).toThrow("identity changed");
    expect(c.repo.metaGet("pullCursor:default")).toBeNull();
    expect(c.repo.exportAll()).toHaveLength(0);
  });
});

describe("profiles", () => {
  test("pull passes the active profile and only stores that profile's notes", async () => {
    server.put(note({ profile: "work" }));
    const mine = server.put(note());
    const c = client(server);
    const out = await c.sync();
    expect(server.pulledProfiles).toEqual(["default"]);
    expect(out.received).toBe(1);
    expect(c.repo.exportAll().map((x) => x.id)).toEqual([mine.id]);
    // the server moved the cursor past the trailing note of the other profile
    expect(c.repo.metaGet("pullCursor:default")).toBe(String(server.seq));
  });

  test("push sends dirty notes of every profile with their own profile", async () => {
    const c = client(server, "u1", "work");
    const d = note();
    const w = note({ profile: "work" });
    c.repo.put({ note: d, dirty: true });
    c.repo.put({ note: w, dirty: true });
    await c.sync();
    expect(server.notes.get(d.id)?.profile).toBe("default");
    expect(server.notes.get(w.id)?.profile).toBe("work");
    expect(c.repo.dirty(10)).toHaveLength(0);
  });

  test("each profile pulls from its own cursor; switching back catches up", async () => {
    const c = client(server, "u1", "work");
    server.put(note({ profile: "work" }));
    await c.sync();
    const workCursor = c.repo.metaGet("pullCursor:work");
    expect(workCursor).toBe(String(server.seq));
    expect(c.repo.metaGet("pullCursor:default")).toBeNull();

    // switch to default: starts at 0 and gets the default notes written meanwhile
    const d1 = server.put(note());
    c.settings.profile = "default";
    const since: number[] = [];
    const orig = server.pull.bind(server);
    server.pull = (s, l, p) => {
      since.push(s);
      return orig(s, l, p);
    };
    await c.sync();
    expect(since).toEqual([0]);
    expect(c.repo.get(d1.id)).not.toBeNull();
    expect(c.repo.metaGet("pullCursor:work")).toBe(workCursor);

    // back to work: resumes from the work cursor, then sees new work notes
    const w2 = server.put(note({ profile: "work" }));
    c.settings.profile = "work";
    since.length = 0;
    await c.sync();
    expect(since).toEqual([Number(workCursor)]);
    expect(c.repo.get(w2.id)).not.toBeNull();
    // notes of the other profile stay local
    expect(c.repo.get(d1.id)).not.toBeNull();
  });

  test("a 410 full resync only deletes missing notes of the active profile", async () => {
    const c = client(server, "u1", "work");
    const goneWork = note({ seq: 98, profile: "work" });
    const keptDefault = note({ seq: 99 });
    c.repo.put({ note: goneWork, dirty: false });
    c.repo.put({ note: keptDefault, dirty: false });
    c.repo.metaSet("syncIdentity", "u1|http://s");
    c.repo.metaSet("pullCursor:work", "5");
    server.purgedThrough = 50;
    await c.sync();
    expect(c.repo.get(goneWork.id)).toBeNull();
    expect(c.repo.get(keptDefault.id)).not.toBeNull();
    expect(c.repo.metaGet("fullResync:work")).toBe("0");
  });

  /** What the reader does: push the note with another profile (normal LWW update). */
  const moveOnServer = (id: string, profile: string, mins = 1): Note => {
    const cur = server.notes.get(id);
    if (!cur) throw new Error("no such note");
    return server.put({
      ...cur,
      profile,
      version: cur.version + 1,
      updatedAt: new Date(Date.parse(cur.updatedAt) + mins * 60_000).toISOString(),
      deviceId: "reader",
    });
  };

  test("a note moved to another profile is deleted locally, without pushing anything", async () => {
    const c = client(server);
    const a = server.put(note());
    await c.sync();
    expect(c.repo.get(a.id)).not.toBeNull();

    moveOnServer(a.id, "work");
    const pushes = server.pushes;
    const out = await c.sync();
    expect(out.received).toBe(1);
    expect(out.changedIds).toContain(a.id);
    expect(c.repo.get(a.id)).toBeNull();
    expect(c.repo.counts().pending).toBe(0);
    expect(server.pushes).toBe(pushes);
    expect(server.notes.get(a.id)?.profile).toBe("work");

    // Later edits in "work" still reach this browser once each (former_profiles) but are not stored.
    moveOnServer(a.id, "work");
    await c.sync();
    expect(c.repo.get(a.id)).toBeNull();
    expect(c.repo.exportAll()).toHaveLength(0);
  });

  test("a note moved into the active profile is pulled normally", async () => {
    const c = client(server, "u1", "work");
    const a = server.put(note());
    await c.sync();
    expect(c.repo.get(a.id)).toBeNull();
    moveOnServer(a.id, "work");
    await c.sync();
    expect(c.repo.get(a.id)?.profile).toBe("work");
  });

  test("A -> B -> A: the browser of B drops it, the browser of A gets it back", async () => {
    const ca = client(server, "u1", "a");
    const cb = client(server, "u1", "b");
    const n1 = server.put(note({ profile: "a" }));
    await ca.sync();
    moveOnServer(n1.id, "b");
    await ca.sync();
    await cb.sync();
    expect(ca.repo.get(n1.id)).toBeNull();
    expect(cb.repo.get(n1.id)?.profile).toBe("b");
    moveOnServer(n1.id, "a", 2);
    expect(server.former.get(n1.id)).toEqual(["b"]);
    await ca.sync();
    await cb.sync();
    expect(ca.repo.get(n1.id)?.profile).toBe("a");
    expect(cb.repo.get(n1.id)).toBeNull();
  });

  test("a local edit newer than the move wins and moves the note back", async () => {
    const c = client(server);
    const a = server.put(note());
    await c.sync();
    moveOnServer(a.id, "work");
    const local = c.repo.get(a.id);
    if (!local) throw new Error("missing");
    c.repo.put({
      note: {
        ...local,
        body: "edited offline",
        version: local.version + 1,
        updatedAt: new Date(Date.parse(local.updatedAt) + 10 * 60_000).toISOString(),
      },
      dirty: true,
    });
    await c.sync(); // push runs first: the newer local edit (profile "default") is applied
    expect(server.notes.get(a.id)?.profile).toBe("default");
    expect(server.former.get(a.id)).toEqual(["work"]);
    expect(c.repo.get(a.id)?.body).toBe("edited offline");
    expect(c.repo.counts().pending).toBe(0);
  });

  test("a local edit older than the move loses and the note is deleted locally", async () => {
    const c = client(server);
    const a = server.put(note());
    await c.sync();
    const local = c.repo.get(a.id);
    if (!local) throw new Error("missing");
    moveOnServer(a.id, "work", 10);
    c.repo.put({
      note: {
        ...local,
        body: "older edit",
        version: local.version + 1,
        updatedAt: new Date(Date.parse(local.updatedAt) + 60_000).toISOString(),
      },
      dirty: true,
    });
    await c.sync(); // push: stale; pull: the move arrives and the row goes away
    expect(server.notes.get(a.id)?.profile).toBe("work");
    expect(c.repo.get(a.id)).toBeNull();
    expect(c.repo.counts().pending).toBe(0);
  });

  test("a moved note stays under its new profile when this browser also syncs that profile", async () => {
    const c = client(server, "u1", "work");
    await c.sync(); // creates the "work" cursor
    c.settings.profile = "default";
    const a = server.put(note());
    await c.sync();
    moveOnServer(a.id, "work");
    await c.sync();
    // the "work" cursor may already be past the move, so the row is kept for "work"
    expect(c.repo.get(a.id)?.profile).toBe("work");
    c.settings.profile = "work";
    await c.sync();
    expect(c.repo.get(a.id)?.profile).toBe("work");
  });

  test("changing identity resets the cursors of all profiles", async () => {
    const c = client(server);
    c.repo.metaSet("syncIdentity", "u0|http://s");
    c.repo.metaSet("pullCursor:work", "9");
    c.repo.metaSet("pullCursor:default", "9");
    await c.sync();
    expect(c.repo.metaGet("pullCursor:work")).toBeNull();
    expect(c.repo.metaGet("pullCursor:default")).toBe(String(server.seq));
  });
});
