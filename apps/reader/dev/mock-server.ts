/**
 * Tiny stand-in for the API on :5080 (dev only): `bun run dev/mock-server.ts`.
 * Valid sync ID: 3f2b9c1e-7a4d-4e21-9b8f-5c0a1d2e3f4a (any other valid GUID gets 404 from /api/me).
 * Mirrors the query semantics of GET /api/notes closely enough for UI work; not a test oracle.
 */
import { DEFAULT_PROFILE, type Note } from "@wn/shared";

const USER = "3f2b9c1e-7a4d-4e21-9b8f-5c0a1d2e3f4a";
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const ahead = (min: number) => new Date(NOW + min * 60_000).toISOString();

function note(p: Partial<Note> & Pick<Note, "id" | "body" | "domain" | "matchKey">): Note {
  return {
    matchMode: "exact",
    url: `https://${p.matchKey}`,
    pageTitle: "",
    tags: [],
    anchor: null,
    isTodo: false,
    isDone: false,
    remindAt: null,
    expiresAt: null,
    createdAt: ago(60 * 24 * 20),
    updatedAt: ago(30),
    deletedAt: null,
    version: 1,
    deviceId: "dev-1",
    seq: 1,
    profile: DEFAULT_PROFILE,
    ...p,
  };
}

const D = "docs.fetchline.dev";
const WORK = "work";
const NOTES: Note[] = [
  note({
    id: "00000000-0000-4000-8000-000000000001",
    domain: D,
    profile: WORK,
    matchMode: "ignoreQuery",
    matchKey: `${D}/guides/retries`,
    pageTitle: "Retries | Fetchline docs",
    body: "# Retry rollout\n\n- [x] Default client keeps 3 attempts\n- [ ] Billing client: set `maxAttempts: 1`\n- [ ] Ask infra about the **gateway retries**\n\nSee the [incident notes](https://example.com/incident) from last quarter. The double charge happened because both layers retried a POST that had already succeeded.\n\n## Proposed config\n\n```ts\nconst billing = fetchline({\n  retry: { maxAttempts: 1 },\n  timeout: { connect: 5_000 },\n});\n```\n\n> Requests with a body are never retried unless you mark them idempotent.\n\nOnce infra confirms, roll the change out behind the existing feature flag and watch the error budget for a week.",
    tags: ["billing", "infra"],
    isTodo: true,
    remindAt: ahead(60 * 24 * 3),
    expiresAt: ahead(60 * 24 * 30),
    updatedAt: ago(5),
    createdAt: ago(60 * 24 * 9),
    version: 4,
    anchor: {
      v: 1,
      quote: {
        exact: "Requests with a body are never retried unless marked idempotent.",
        prefix: "",
        suffix: "",
      },
      position: { start: 10, end: 70 },
      textLength: 900,
    },
  }),
  note({
    id: "00000000-0000-4000-8000-000000000002",
    domain: D,
    profile: WORK,
    matchKey: `${D}/guides/timeouts`,
    body: "Timeout defaults are too low\n\n10s connect timeout breaks our upload path on slow links.",
    isTodo: true,
    remindAt: ago(120),
    updatedAt: ago(60),
    tags: ["infra"],
  }),
  note({
    id: "00000000-0000-4000-8000-000000000003",
    domain: D,
    profile: WORK,
    matchKey: `${D}/guides/retries`,
    body: "## Check before the release\n\nOur gateway already retries twice. Set maxAttempts: 1 on the billing client.",
    isTodo: true,
    isDone: true,
    updatedAt: ago(60 * 24 * 2),
  }),
  note({
    id: "00000000-0000-4000-8000-000000000004",
    domain: D,
    profile: WORK,
    matchKey: `${D}/guides/streaming`,
    body: "# Streaming retries changed in 3.2\n\nStreaming now retries until the first byte arrives.",
    isTodo: true,
    updatedAt: ago(60 * 24 * 3),
    anchor: {
      v: 1,
      quote: { exact: "retries until the first byte", prefix: "", suffix: "" },
      position: { start: 0, end: 28 },
      textLength: 500,
    },
  }),
  note({
    id: "00000000-0000-4000-8000-000000000005",
    domain: D,
    profile: WORK,
    matchMode: "domain",
    matchKey: D,
    url: `https://${D}/`,
    body: "# API keys rotate every 90 days\n\nCalendar entry exists, owner is the platform team.",
    isTodo: true,
    updatedAt: ago(60 * 24 * 9),
  }),
  note({
    id: "00000000-0000-4000-8000-000000000006",
    domain: D,
    profile: WORK,
    matchMode: "wildcard",
    matchKey: `${D}/migrate/*`,
    body: "# Migration guide gaps\n\nThe section on interceptors skips error mapping entirely.",
    updatedAt: ago(60 * 24 * 17),
    expiresAt: ago(60 * 24),
  }),
  note({
    id: "00000000-0000-4000-8000-000000000007",
    domain: "github.com",
    matchMode: "pathPrefix",
    matchKey: "github.com/oven-sh/bun",
    body: "# Bun 1.4 notes\n\nWatch the `--linker hoisted` flag, needed for workspaces with Vite.",
    tags: ["tooling"],
    updatedAt: ago(60 * 24 * 40),
  }),
  note({
    id: "00000000-0000-4000-8000-000000000008",
    domain: "en.wikipedia.org",
    matchKey: "en.wikipedia.org/wiki/Sticky_note",
    body: "Post-it history: invented 1968, launched 1980.\n\nUseful for the onboarding blog post.",
    tags: ["writing"],
    updatedAt: ago(60 * 24 * 60),
    deletedAt: ago(60 * 24 * 5),
  }),
  ...Array.from({ length: 40 }, (_, i) =>
    note({
      id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`,
      domain: i % 2 ? "news.ycombinator.com" : "console.cloudhost.io",
      matchKey: `${i % 2 ? "news.ycombinator.com/item?id=" : "console.cloudhost.io/projects/"}${1000 + i}`,
      body: `# Sample note ${i + 1}\n\nFiller entry to exercise pagination and grouping.`,
      profile: i % 2 ? DEFAULT_PROFILE : WORK,
      tags: i % 3 === 0 ? ["sample"] : [],
      updatedAt: ago(60 * 24 * (50 + i)),
    }),
  ),
];

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" },
  });
const problem = (status: number, title: string) => json({ status, title }, status);

function listNotes(url: URL): Response {
  const q = url.searchParams;
  const todo = q.get("todo") ?? "all";
  const reminder = q.get("reminder") ?? "all";
  const expiry = q.get("expiry") ?? "all";
  const deleted = q.get("deleted") ?? "exclude";
  const text = (q.get("q") ?? "").toLowerCase();
  const key = (q.get("key") ?? "").toLowerCase();
  const domain = q.get("domain");
  const sub = q.get("includeSubdomains") === "true";
  const tags = q.getAll("tags");
  const profile = q.get("profile");
  const field = ({ updated: "updatedAt", created: "createdAt", remind: "remindAt" } as const)[
    (q.get("dateField") ?? "updated") as "updated" | "created" | "remind"
  ];
  const from = q.get("from");
  const to = q.get("to");
  const now = Date.now();

  let rows = NOTES.filter((n) => {
    if (profile && n.profile !== profile) return false;
    if (deleted === "exclude" && n.deletedAt) return false;
    if (deleted === "only" && !n.deletedAt) return false;
    if (text && !`${n.body} ${n.pageTitle}`.toLowerCase().includes(text)) return false;
    if (key && !`${n.matchKey} ${n.url}`.toLowerCase().includes(key)) return false;
    if (domain && !(n.domain === domain || (sub && n.domain.endsWith(`.${domain}`)))) return false;
    if (todo === "only" && !n.isTodo) return false;
    if (todo === "open" && !(n.isTodo && !n.isDone)) return false;
    if (todo === "done" && !(n.isTodo && n.isDone)) return false;
    if (reminder === "has" && !n.remindAt) return false;
    if (reminder === "none" && n.remindAt) return false;
    if (reminder === "upcoming" && !(n.remindAt && Date.parse(n.remindAt) > now)) return false;
    if (reminder === "past" && !(n.remindAt && Date.parse(n.remindAt) <= now)) return false;
    const exp = n.expiresAt ? Date.parse(n.expiresAt) : null;
    if (expiry === "active" && exp !== null && exp <= now) return false;
    if (expiry === "expired" && !(exp !== null && exp <= now)) return false;
    if (expiry === "expiring" && !(exp !== null && exp > now && exp < now + 7 * 864e5))
      return false;
    if (tags.length && !tags.every((t) => n.tags.includes(t))) return false;
    const v = n[field];
    if (from && (!v || Date.parse(v) < Date.parse(from))) return false;
    if (to && (!v || Date.parse(v) >= Date.parse(to))) return false;
    return true;
  });

  const sort = q.get("sort") ?? "updated_desc";
  const by = (k: "updatedAt" | "createdAt" | "remindAt", dir: 1 | -1) => (a: Note, b: Note) =>
    dir * (Date.parse(a[k] ?? "9999") - Date.parse(b[k] ?? "9999"));
  rows = [...rows].sort(
    sort === "updated_asc"
      ? by("updatedAt", 1)
      : sort === "created_desc"
        ? by("createdAt", -1)
        : sort === "remind_asc"
          ? by("remindAt", 1)
          : by("updatedAt", -1),
  );

  const page = Math.max(1, Number(q.get("page") ?? 1));
  const pageSize = Math.min(200, Math.max(1, Number(q.get("pageSize") ?? 50)));
  return json({
    items: rows.slice((page - 1) * pageSize, page * pageSize),
    total: rows.length,
    page,
    pageSize,
  });
}

function count<K extends string>(vals: string[][], name: K) {
  const m = new Map<string, number>();
  for (const list of vals) for (const v of list) m.set(v, (m.get(v) ?? 0) + 1);
  return {
    items: [...m.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([k, c]) => ({ [name]: k, count: c })),
  };
}

let mockSeq = 1000;
const port = Number(process.env.MOCK_PORT ?? 5080);
Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);
    await Bun.sleep(Number(process.env.MOCK_DELAY_MS ?? 80));
    if (url.pathname === "/api/health")
      return json({
        status: "ok",
        db: "ok",
        version: "mock",
        serverTime: new Date().toISOString(),
      });
    const uid = req.headers.get("x-user-id") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(uid))
      return problem(400, "X-User-Id header must be a non-empty GUID.");
    if (url.pathname === "/api/me") {
      if (uid !== USER) return problem(404, "User not found.");
      return json({
        userId: USER,
        createdAt: ago(60 * 24 * 30),
        lastSeenAt: ago(1),
        noteCount: NOTES.length,
        deletedCount: 1,
        maxSeq: 99,
      });
    }
    if (uid !== USER) {
      if (url.pathname === "/api/notes")
        return json({ items: [], total: 0, page: 1, pageSize: 50 });
      if (url.pathname === "/api/domains" || url.pathname === "/api/tags")
        return json({ items: [] });
      if (url.pathname === "/api/profiles")
        return json({ items: [{ profile: DEFAULT_PROFILE, count: 0 }] });
      return problem(404, "Not found.");
    }
    if (url.pathname === "/api/notes") return listNotes(url);
    if (url.pathname === "/api/sync/push" && req.method === "POST") {
      const { notes } = (await req.json()) as { deviceId: string; notes: Note[] };
      const results = notes.map((n) => {
        const i = NOTES.findIndex((x) => x.id === n.id);
        const cur = NOTES[i];
        if (cur && (n.updatedAt < cur.updatedAt || n.version <= cur.version))
          return { id: n.id, status: "stale", seq: cur.seq, note: cur, error: null };
        const seq = ++mockSeq;
        const saved = { ...n, seq };
        if (i >= 0) NOTES[i] = saved;
        else NOTES.push(saved);
        return { id: n.id, status: "applied", seq, note: null, error: null };
      });
      return json({ results, serverTime: new Date().toISOString() });
    }
    const m = url.pathname.match(/^\/api\/notes\/([^/]+)$/);
    if (m) {
      const n = NOTES.find((x) => x.id === m[1]);
      return n ? json(n) : problem(404, "Note not found.");
    }
    if (url.pathname === "/api/profiles") {
      const counts = new Map<string, number>([[DEFAULT_PROFILE, 0]]);
      for (const n of NOTES)
        counts.set(n.profile, (counts.get(n.profile) ?? 0) + (n.deletedAt ? 0 : 1));
      const names = [...counts.keys()].filter((p) => p !== DEFAULT_PROFILE).sort();
      return json({
        items: [DEFAULT_PROFILE, ...names].map((p) => ({ profile: p, count: counts.get(p) ?? 0 })),
      });
    }
    const profile = url.searchParams.get("profile");
    const live = NOTES.filter((n) => !n.deletedAt && (!profile || n.profile === profile));
    if (url.pathname === "/api/domains")
      return json(
        count(
          live.map((n) => [n.domain]),
          "domain",
        ),
      );
    if (url.pathname === "/api/tags")
      return json(
        count(
          live.map((n) => n.tags),
          "tag",
        ),
      );
    return problem(404, "Not found.");
  },
});
console.log(`mock API on http://localhost:${port} (sync ID ${USER})`);
