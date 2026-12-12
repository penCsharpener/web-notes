# Website Notes: Design Specification

Status: implementation-ready, v1.0, 2026-12-11.
Audience: implementers. Follow this document literally. Where it says "verify", check at build time and record the result in `docs/DECISIONS.md`.

Facts checked against the npm and NuGet registries on 2026-12-11: `typescript` latest = **7.0.2** (native compiler, binary `tsc`), `vite` 8.4.2, `@vitejs/plugin-react` 6.3.1 (peer `vite ^8`), `tailwindcss` / `@tailwindcss/vite` / `@tailwindcss/postcss` 4.3.5 (`@tailwindcss/vite` peer allows `vite ^8`), `react` 19.3.1, `@biomejs/biome` 2.6.10, `@sqlite.org/sqlite-wasm` 3.55.0-build1, `@crxjs/vite-plugin` 3.0.0 (peer allows vite ^8), `marked` 18.4.1, `dompurify` 3.5.1, `approx-string-match` 2.0.3, `@tanstack/react-query` 5.108.7, `lucide-react` 1.90.0, `@happy-dom/global-registrator` 21.0.4, FastEndpoints 9.0.0, Npgsql 11.0.0, dbup-postgresql 7.0.1, Dapper 2.1.100 (verify, see section 12). Docker images: `postgres:18-alpine`, `mcr.microsoft.com/dotnet/{sdk,aspnet,runtime}:11.0(-alpine)`, `oven/bun:1.4`.

---

## 1. Overview and component diagram

Website Notes is a local-first browser extension for notes attached to web pages (URL, URL pattern, domain, or a text selection). It syncs to a self-hosted API and has a read-only reader web app.

```
 Browser (Chrome MV3; Firefox later)
 +-----------------------------------------------------------------------------------+
 |  Web page tab                                                                     |
 |  +----------------------------------------------+                                 |
 |  | Content script (isolated world)              |                                 |
 |  |  <website-notes-root> -> shadowRoot (open)   |  CSS Custom Highlight API       |
 |  |   React 19 app: FloatingButton + Ring,       |  (::highlight(wn-anchor) style  |
 |  |   NoteOverlay, AllNotesPanel, SettingsPanel, |   injected in document)         |
 |  |   AnchorLayer (inline icons)                 |                                 |
 |  +-----------------------|----------------------+                                 |
 |                          | chrome.runtime.sendMessage (typed RPC)                 |
 |                          v                                                        |
 |  +----------------------------------------------+     +-------------------------+ |
 |  | Background service worker                    |<--->| Options page (React)    | |
 |  |  router, sync engine, alarms, notifications, |     +-------------------------+ |
 |  |  context menus, commands, badge              |                                 |
 |  +-----------------------|----------------------+                                 |
 |                          | runtime message {target:'offscreen'}                   |
 |                          v                                                        |
 |  +----------------------------------------------+                                 |
 |  | Offscreen document (reason WORKERS)          |                                 |
 |  |   -> Dedicated Worker: sqlite-wasm           |                                 |
 |  |      VFS opfs-sahpool, FTS5, repository API  |                                 |
 |  +----------------------------------------------+                                 |
 +----------------------------|------------------------------------------------------+
                              | HTTP (VPN), X-User-Id header, CORS
                              v
 +--------------------------- docker compose (project "website-notes") ---------------+
 |  reader (nginx, :8080 -> host 5081)  --/api/*-->  api (.NET 11 FastEndpoints,      |
 |   static React SPA                                 :8080 -> host 5080)             |
 |                                                       | Dapper/Npgsql              |
 |  migrator (DbUp, one-shot) ----------------------> postgres:18 (:5432, host bind   |
 |                                                      127.0.0.1 only)               |
 |  extension (one-shot build) -> bind mount ./dist/extension  (load unpacked)        |
 |  extension-watch (profile dev)                                                     |
 +------------------------------------------------------------------------------------+
```

Key decisions (each with its reason):

| #   | Decision                                                                                                                        | Why                                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Monorepo with Bun workspaces: `apps/extension`, `apps/reader`, `packages/shared`; .NET solution in `apps/api`                   | Types, the matching algorithm and markdown rendering are written once and shared.                                                      |
| D2  | Local DB: official `@sqlite.org/sqlite-wasm` with the `opfs-sahpool` VFS in a dedicated Worker started by an offscreen document | OPFS sync access handles exist only in dedicated workers. `opfs-sahpool` needs no COOP/COEP headers. The official build includes FTS5. |
| D3  | Firefox: same worker, started directly from the background event page (Firefox has no offscreen API)                            | Firefox MV3 background scripts have DOM access and can start a Worker.                                                                 |
| D4  | Build the extension with `@crxjs/vite-plugin` 3                                                                                 | The manifest drives the build, and it handles ESM loading for content scripts. A manual fallback is in section 12.                     |
| D5  | Note IDs come from `crypto.randomUUID()` (v4) on the client                                                                     | Offline creation needs no server round trip.                                                                                           |
| D6  | Conflicts: last write wins on the tuple `(updatedAt, version, deviceId)`, decided by the server                                 | One user on several devices; conflicts are rare; the result is deterministic.                                                          |
| D7  | Sync cursor: a global Postgres sequence `note_seq`, assigned on every accepted write while holding a per-user advisory lock     | For a given user, sequence order equals commit order, so an incremental pull never skips rows.                                         |
| D8  | Highlights use the CSS Custom Highlight API (no DOM wrapping)                                                                   | No change to the page DOM, robust on SPAs. Chrome 105+, Firefox 140+.                                                                  |
| D9  | Button position: snapped to the left or right edge, stored per site (global optional)                                           | Covers less content and gives a predictable ring direction.                                                                            |
| D10 | Reader served by `nginxinc/nginx-unprivileged`, which reverse-proxies `/api`                                                    | Mature, small, runs as non-root, and envsubst templates are built in.                                                                  |
| D11 | Markdown: `marked` (GFM) + `DOMPurify`, shared                                                                                  | Small, fast, safe, renders task lists.                                                                                                 |
| D12 | Editor: plain `<textarea>` with toolbar transforms (no CodeMirror)                                                              | Small bundle inside a content script; the transforms are easy to test.                                                                 |
| D13 | Reminders: `chrome.alarms` (one alarm per note) + `chrome.notifications`                                                        | Survives service-worker shutdown; standard API.                                                                                        |
| D14 | Expiry: a note becomes "expired" at `expiresAt`. Auto-cleanup soft-deletes it after a 7-day grace period (client and server)    | Users can still see and extend expired notes for a short while.                                                                        |
| D15 | Timestamps: ISO 8601 UTC strings on the wire and in TS types; epoch milliseconds (INTEGER) in SQLite; `timestamptz` in Postgres | Readable on the wire, cheap to compare locally.                                                                                        |
| D16 | Tags: an explicit `tags: string[]` field (lowercase)                                                                            | The reader needs a tag filter; cheap to add now.                                                                                       |

---

## 2. Repository layout

```
website-notes/
  .dockerignore
  .editorconfig
  .env.example
  .gitattributes                 # * text=auto eol=lf
  .gitignore                     # node_modules, dist, bin, obj, .env, *.local
  biome.json
  bunfig.toml                    # [install] linker = "hoisted"
  bun.lock
  docker-compose.yml
  package.json                   # workspaces + root scripts
  tsconfig.base.json
  README.md                      # quick start (compose up, load unpacked, set server URL)
  docs/
    DESIGN.md                    # this file
    DECISIONS.md                 # verification log (versions, fallbacks taken)
  dist/                          # gitignored; build output
    extension/                   # load unpacked from here (Chrome)
  packages/
    shared/
      package.json               # name "@wn/shared", exports TS source
      tsconfig.json
      src/
        index.ts                 # re-exports
        types.ts                 # Note, TextAnchor, MatchMode, NoteFilter, Settings...
        api.ts                   # API DTO types + route constants
        match.ts                 # normalizeUrl, buildKey, matches, specificity...
        match.test.ts
        markdown.ts              # renderMarkdown(), deriveTitle(), toPlainSnippet()
        markdown.test.ts
        format.ts                # relative time, date presets
        editor.ts                # toolbar markdown transforms, tool list, shortcuts, applyEdit (tested)
        editor.test.ts
        constants.ts             # EXPIRY_GRACE_DAYS, limits, TRACKING_PARAMS
        styles/
          tokens.css             # @theme design tokens (shared by both apps)
          markdown.css           # .wn-prose styles for rendered markdown
  apps/
    extension/
      Dockerfile
      package.json
      tsconfig.json
      vite.config.ts
      postcss.config.mjs
      postcss-rem-to-px.mjs      # tiny inline PostCSS plugin (section 6.9)
      manifest.config.ts         # CRXJS defineManifest (chrome | firefox via TARGET)
      public/
        icons/icon-16.png icon-32.png icon-48.png icon-128.png icon.svg
      scripts/
        gen-icons.ts             # svg -> png with @resvg/resvg-js (run once, PNGs committed)
      src/
        background/
          index.ts               # listeners registration (top level, sync)
          router.ts              # message dispatch
          db-client.ts           # DbHost: ensureOffscreen() / Firefox worker; rpc()
          notes-service.ts       # save/delete/query logic (timestamps, versions)
          sync.ts                # sync engine
          api-client.ts          # fetch wrapper for the backend
          alarms.ts              # sync, maintenance, reminders
          reminders.ts
          notifications.ts
          context-menus.ts
          commands.ts
          settings.ts            # load/save/defaults, migrations of settings
          broadcast.ts           # notes.changed -> all tabs
        offscreen/
          offscreen.html
          offscreen.ts           # relays runtime messages <-> worker
        db/
          db.worker.ts           # sqlite init + method dispatch
          migrations.ts          # PRAGMA user_version migrations (SQL strings)
          repo.ts                # repository functions (SQL)
          search-sql.ts          # NoteFilter -> SQL (SQLite dialect)
          row-mapping.ts         # row <-> Note
          protocol.ts            # DbMethod names + param/result types
        content/
          index.tsx              # bootstrap: host element, shadow root, styles, React root
          styles.css             # @import tailwind + tokens + content-specific
          shadow-styles.ts       # split @property rules -> document; rest -> shadow
          store.ts               # zustand store
          messaging.ts           # typed rpc to background, incoming handler
          url-watch.ts           # SPA URL change detection
          anchoring/
            text-index.ts        # build text index of document
            capture.ts           # selection -> TextAnchor
            resolve.ts           # TextAnchor -> Range | null
            highlights.ts        # CSS.highlights management
            anchoring.test.ts
          components/
            App.tsx
            FloatingButton.tsx
            Ring.tsx
            ring-geometry.ts     # pure geometry (tested)
            NoteOverlay.tsx
            NoteHeader.tsx       # match mode + key editor + page notes switcher
            AnchorQuote.tsx
            MarkdownEditor.tsx   # toolbar + textarea + preview
            Toolbar.tsx
            NoteFooter.tsx       # todo, reminder, expiry, tags, delete, done
            AllNotesPanel.tsx
            SettingsPanel.tsx    # wraps shared SettingsForm
            AnchorLayer.tsx      # inline icons near anchored text
            Toast.tsx
        options/
          index.html
          main.tsx
          OptionsApp.tsx
        ui/                      # components used by content + options
          SettingsForm.tsx
          NoteFilters.tsx
          NoteListItem.tsx
          MarkdownView.tsx
          Button.tsx IconButton.tsx Toggle.tsx Select.tsx Chip.tsx
        lib/
          messages.ts            # Message union + response types
          ids.ts                 # uuid helpers
          time.ts
    reader/
      Dockerfile
      nginx/default.conf.template
      package.json
      tsconfig.json
      vite.config.ts
      index.html
      src/
        main.tsx
        App.tsx
        api/client.ts
        api/queries.ts           # react-query hooks
        lib/filters.ts           # NoteFilter <-> URLSearchParams
        lib/filters.test.ts
        lib/user.ts              # GUID storage
        components/
          GuidGate.tsx AppHeader.tsx FilterSidebar.tsx NoteList.tsx NoteCard.tsx
          NoteDetail.tsx Pagination.tsx EmptyState.tsx ErrorBanner.tsx
        styles/app.css
    api/
      .dockerignore
      Dockerfile                 # targets: migrator, api
      WebsiteNotes.slnx
      Directory.Build.props
      Directory.Packages.props
      src/
        WebsiteNotes.Api/
          WebsiteNotes.Api.csproj
          Program.cs
          appsettings.json
          appsettings.Development.json
          Options/CleanupOptions.cs
          Options/CorsSettings.cs
          Infrastructure/DapperSetup.cs
          Infrastructure/IUserScoped.cs
          Infrastructure/CorsPolicy.cs
          Contracts/NoteDto.cs
          Contracts/MatchModes.cs
          Contracts/NoteValidation.cs
          Data/NoteRepository.cs
          Data/UserRepository.cs
          Data/ListNotesSqlBuilder.cs
          Data/NoteRow.cs
          Features/Health/HealthEndpoint.cs
          Features/Me/GetMeEndpoint.cs
          Features/Sync/PushEndpoint.cs     (+ PushRequest, PushResponse, PushValidator)
          Features/Sync/PullEndpoint.cs     (+ PullRequest, PullResponse, PullValidator)
          Features/Notes/ListNotesEndpoint.cs (+ ListNotesRequest, ListNotesResponse, Validator)
          Features/Notes/GetNoteEndpoint.cs
          Features/Notes/ListDomainsEndpoint.cs
          Features/Notes/ListTagsEndpoint.cs
          Background/CleanupService.cs
        WebsiteNotes.Migrations/
          WebsiteNotes.Migrations.csproj
          Program.cs
          Scripts/
            0001_extensions.sql
            0002_users.sql
            0003_notes.sql
            0004_notes_indexes.sql
      tests/
        WebsiteNotes.Api.Tests/
          WebsiteNotes.Api.Tests.csproj    # xUnit v3, Testcontainers.PostgreSql, FastEndpoints.Testing
          SyncTests.cs ListNotesTests.cs CleanupTests.cs
```

Root `package.json`:

```json
{
  "name": "website-notes",
  "private": true,
  "packageManager": "bun@1.4.4",
  "workspaces": ["packages/shared", "apps/extension", "apps/reader"],
  "scripts": {
    "check": "biome check .",
    "format": "biome format --write .",
    "typecheck": "bun run --filter '*' typecheck",
    "test": "bun test"
  },
  "devDependencies": { "@biomejs/biome": "2.6.10", "typescript": "7.0.2" }
}
```

`tsconfig.base.json` (TS 7 compatible: no `baseUrl`, `moduleResolution: bundler`):

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "noEmit": true,
    "resolveJsonModule": true,
    "allowImportingTsExtensions": true
  }
}
```
Each workspace has `"typecheck": "tsc -p tsconfig.json"`. `packages/shared/package.json`:

```json
{
  "name": "@wn/shared",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts",
    "./markdown": "./src/markdown.ts",
    "./styles/tokens.css": "./src/styles/tokens.css",
    "./styles/markdown.css": "./src/styles/markdown.css"
  },
  "dependencies": { "marked": "18.4.1", "dompurify": "3.5.1" }
}
```

`biome.json`: `formatter.indentStyle "space"`, `indentWidth 2`, `lineWidth 100`; linter `recommended: true`; `files.includes` excludes `dist`, `node_modules`, `apps/api`. Enable `nursery.useSortedClasses` if it is available in 2.6; otherwise skip it.

---

## 3. Data model

### 3.1 Shared TypeScript types (`packages/shared/src/types.ts`)

```ts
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

export type SyncStatus = "never" | "ok" | "syncing" | "offline" | "error" | "disabled";
export interface SyncState {
  status: SyncStatus;
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  pendingCount: number; // dirty notes
  rejectedCount: number; // notes with sync_error
}
```

`constants.ts`:

```ts
export const EXPIRY_GRACE_DAYS = 7;
export const LOCAL_TOMBSTONE_RETENTION_DAYS = 30;
export const PUSH_BATCH_SIZE = 200;
export const PULL_PAGE_SIZE = 500;
export const MAX_BODY_CHARS = 200_000;
export const MAX_ANCHOR_EXACT_CHARS = 2000;
export const ANCHOR_CONTEXT_CHARS = 32;
export const TRACKING_PARAMS = [
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "_ga",
  "_gl",
  "igshid",
  "yclid",
  "twclid",
  "ref_src",
  "si",
  "spm",
  "_hsenc",
  "_hsmi",
  "mkt_tok",
]; // plus any key starting "utm_"
```

### 3.2 Local SQLite DDL (`apps/extension/src/db/migrations.ts`, migration 1)

```sql
CREATE TABLE notes (
  id            TEXT PRIMARY KEY,
  domain        TEXT NOT NULL,
  match_mode    TEXT NOT NULL CHECK (match_mode IN ('exact','ignoreQuery','pathPrefix','domain','wildcard')),
  match_key     TEXT NOT NULL,
  url           TEXT NOT NULL,
  page_title    TEXT NOT NULL DEFAULT '',
  body          TEXT NOT NULL DEFAULT '',
  tags          TEXT NOT NULL DEFAULT '[]',     -- JSON array
  anchor        TEXT NULL,                      -- JSON TextAnchor
  is_todo       INTEGER NOT NULL DEFAULT 0,
  is_done       INTEGER NOT NULL DEFAULT 0,
  remind_at     INTEGER NULL,                   -- epoch ms
  reminded_at   INTEGER NULL,                   -- local only: when notification fired
  expires_at    INTEGER NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  deleted_at    INTEGER NULL,
  version       INTEGER NOT NULL DEFAULT 1,
  device_id     TEXT NOT NULL,
  server_seq    INTEGER NULL,
  dirty         INTEGER NOT NULL DEFAULT 1,     -- 1 = needs push
  sync_error    TEXT NULL                       -- set when server rejected this version
);
CREATE INDEX ix_notes_domain   ON notes(domain) WHERE deleted_at IS NULL;
CREATE INDEX ix_notes_dirty    ON notes(dirty) WHERE dirty = 1;
CREATE INDEX ix_notes_updated  ON notes(updated_at DESC);
CREATE INDEX ix_notes_remind   ON notes(remind_at) WHERE remind_at IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX ix_notes_expires  ON notes(expires_at) WHERE expires_at IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- keys: 'pullCursor' (string int), 'syncIdentity' ("<userId>|<serverUrl>")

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
```
Migrations: an array `MIGRATIONS: string[]`. On init, read `PRAGMA user_version`, run each pending migration in a transaction, then set `PRAGMA user_version = n`. Connection pragmas: `PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;`. Keep the default `journal_mode` (DELETE), because `opfs-sahpool` does not support WAL. FTS query building: split the user input on whitespace, drop `"`, wrap each term as `"term"*`, join with spaces (implicit AND).

### 3.3 Postgres DDL (DbUp scripts, embedded resources)

`0001_extensions.sql`

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE SEQUENCE IF NOT EXISTS note_seq AS bigint START 1;
```
`0002_users.sql`

```sql
CREATE TABLE users (
  id                 uuid PRIMARY KEY,
  created_at         timestamptz NOT NULL DEFAULT now(),
  last_seen_at       timestamptz NOT NULL DEFAULT now(),
  purged_through_seq bigint      NOT NULL DEFAULT 0
);
```
`0003_notes.sql`

```sql
CREATE TABLE notes (
  user_id           uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id                uuid        NOT NULL,
  domain            text        NOT NULL,
  match_mode        text        NOT NULL CHECK (match_mode IN ('exact','ignoreQuery','pathPrefix','domain','wildcard')),
  match_key         text        NOT NULL,
  url               text        NOT NULL,
  page_title        text        NOT NULL DEFAULT '',
  body              text        NOT NULL DEFAULT '',
  tags              text[]      NOT NULL DEFAULT '{}',
  anchor            jsonb       NULL,
  is_todo           boolean     NOT NULL DEFAULT false,
  is_done           boolean     NOT NULL DEFAULT false,
  remind_at         timestamptz NULL,
  expires_at        timestamptz NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  deleted_at        timestamptz NULL,
  version           integer     NOT NULL CHECK (version >= 1),
  device_id         text        NOT NULL DEFAULT '',
  seq               bigint      NOT NULL DEFAULT nextval('note_seq'),
  server_updated_at timestamptz NOT NULL DEFAULT now(),
  search            tsvector GENERATED ALWAYS AS (
                      setweight(to_tsvector('simple', page_title), 'A') ||
                      setweight(to_tsvector('simple', body), 'B')) STORED,
  PRIMARY KEY (user_id, id)
);
```
`0004_notes_indexes.sql`

```sql
CREATE UNIQUE INDEX ux_notes_user_seq     ON notes (user_id, seq);
CREATE INDEX ix_notes_user_domain         ON notes (user_id, domain);
CREATE INDEX ix_notes_user_updated        ON notes (user_id, updated_at DESC);
CREATE INDEX ix_notes_search              ON notes USING gin (search);
CREATE INDEX ix_notes_body_trgm           ON notes USING gin (body gin_trgm_ops);
CREATE INDEX ix_notes_key_trgm            ON notes USING gin (match_key gin_trgm_ops);
CREATE INDEX ix_notes_url_trgm            ON notes USING gin (url gin_trgm_ops);
CREATE INDEX ix_notes_tags                ON notes USING gin (tags);
CREATE INDEX ix_notes_expiry              ON notes (expires_at) WHERE deleted_at IS NULL AND expires_at IS NOT NULL;
CREATE INDEX ix_notes_tombstones          ON notes (deleted_at) WHERE deleted_at IS NOT NULL;
```
`0005_notes_title_trgm.sql` adds `ix_notes_title_trgm` (gin trigram on `page_title`).

`0006_profiles.sql` (profiles: one user, several browsers, e.g. `work` and `private`; every note belongs to exactly one profile)

```sql
ALTER TABLE notes ADD COLUMN IF NOT EXISTS profile text NOT NULL DEFAULT 'default'
  CONSTRAINT ck_notes_profile_len CHECK (char_length(profile) BETWEEN 1 AND 50);
CREATE INDEX IF NOT EXISTS ix_notes_user_profile_seq     ON notes (user_id, profile, seq);              -- filtered pull
CREATE INDEX IF NOT EXISTS ix_notes_user_profile_updated ON notes (user_id, profile, updated_at DESC);  -- filtered list
CREATE TABLE IF NOT EXISTS profiles (
  user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 50),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, name)
);
-- plus a backfill of profiles from the distinct note profiles
```
Profile names: lowercase letters, digits, `_` and `-` (tag character set, `^[\p{Ll}\p{Lo}\p{N}_-]+$`), 1..50 chars (`isValidProfile` / `normalizeProfile` in `packages/shared/src/profile.ts`, `ProfileNames` in the API). Existing notes and notes pushed without `profile` (old clients) get `default`. `profiles` holds explicitly created profiles; every push that applies a note also registers its profile there, so a profile exists before and after it has notes. Deleting or renaming profiles is not supported.

`0007_notes_former_profiles.sql` (profile moves, see 7.2 Pull)

```sql
ALTER TABLE notes ADD COLUMN IF NOT EXISTS former_profiles text[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS ix_notes_user_seq_moved ON notes (user_id, seq) WHERE cardinality(former_profiles) > 0;
```
`former_profiles` lists the profiles a note used to belong to. It is server-internal: only the push upsert writes it, clients cannot set it and it is not part of `NoteDto`. The partial index holds only moved notes (rare) and returns them in seq order for the second branch of the profile-filtered pull; a GIN index would find them too, but unordered.

Text search config `'simple'`: works for any language (no stemming). Naming rule for future migrations: `NNNN_snake_case.sql`. Never edit a script that has already shipped.

---

## 4. Key and match model

### 4.1 URL normalization: `normalizeUrl(input: string): NormalizedUrl | null`

```ts
export interface NormalizedUrl {
  host: string; // lowercase hostname, leading "www." stripped, ":port" appended if non-default
  hostname: string; // same without port (used for Note.domain)
  path: string; // pathname, always starts with "/", trailing "/" removed unless path === "/"
  query: string; // canonical query without "?" ("" if none)
  hashRoute: string; // "#/..." or "#!/..." if the hash looks like a SPA route, else ""
  full: string; // host + path + (query ? "?" + query : "") + hashRoute     <- exact key
  noQuery: string; // host + path + hashRouteWithoutQuery                      <- ignoreQuery key
}
```
Algorithm:

1. Parse with `new URL(input)`. If parsing throws, or the protocol is not `http:` or `https:`, return `null`. The scheme is not part of the key, so http and https match the same notes.
2. `hostname = url.hostname.toLowerCase()`, then strip `^www\.`. `host = hostname + (url.port ? ":" + url.port : "")`.
3. `path = url.pathname`, keeping its percent-encoding (paths are case-sensitive). Collapse repeated `/` into one. Remove a single trailing `/` if `path.length > 1`.
4. Query: from `url.searchParams`, drop every key that starts with `utm_` or appears in `TRACKING_PARAMS`. Sort the remaining pairs by key, then by value (stable), and serialize with `new URLSearchParams(pairs).toString()`.
5. Hash: if `url.hash` starts with `#/` or `#!/`, set `hashRoute = url.hash` (keeping its own `?...`) and `hashRouteWithoutQuery = hashRoute` cut at the first `?`. Otherwise both are `""`. Plain fragments such as `#section-2` are dropped.
6. Assemble `full` and `noQuery` as defined in the interface.

### 4.2 Keys per mode

| Mode            | Key format                        | Built from current URL by `buildKey(mode, url)` | Example key                          |
| --------------- | --------------------------------- | ----------------------------------------------- | ------------------------------------ |
| exact (default) | `full`                            | `n.full`                                        | `example.com/docs/intro?lang=en&v=2` |
| ignoreQuery     | `noQuery`                         | `n.noQuery`                                     | `example.com/docs/intro`             |
| pathPrefix      | `host + pathPrefix`               | `n.host + n.path` (user then shortens it)       | `example.com/docs`                   |
| domain          | `host` or `*.host`                | `n.host`                                        | `example.com` or `*.example.com`     |
| wildcard        | glob over `full`, `*` = any chars | `n.noQuery + "*"`                               | `github.com/*/issues/*`              |

`normalizeKeyInput(mode, raw): string` runs when the user edits a key. It trims, strips a leading `https?://`, lowercases the host part (everything before the first `/`, `?` or `#`), strips a leading `www.` from the host (also after `*.`), and removes a trailing `/` from pathPrefix keys unless the key is host-only.

`validateKey(mode, key): string | null` returns an error message or null:

- The key must be non-empty, contain no whitespace, and be at most 2048 characters.
- exact, ignoreQuery and pathPrefix keys need a host with no `*`.
- domain keys must match `^(\*\.)?[a-z0-9.-]+(:\d+)?$`.
- wildcard keys need at least 3 characters that are not `*`.

`domainFromKey(mode, key): string`: take the host part (before the first `/`, `?` or `#`) and drop `:port`. If it starts with `*.`, drop that prefix. If it still contains `*`, return `"*"`.

### 4.3 Matching: `matches(note: {matchMode, matchKey}, url: string): boolean`

```ts
const n = normalizeUrl(url); if (!n) return false;
switch (note.matchMode) {
  case "exact":       return n.full === note.matchKey;
  case "ignoreQuery": return n.noQuery === note.matchKey;
  case "pathPrefix": {
    const i = note.matchKey.indexOf("/");
    const kHost = i < 0 ? note.matchKey : note.matchKey.slice(0, i);
    const kPath = i < 0 ? "/" : note.matchKey.slice(i);
    if (n.host !== kHost) return false;
    const p = n.path + n.hashRoute.split("?")[0];
    return kPath === "/" || p === kPath || p.startsWith(kPath + "/") || p.startsWith(kPath + "#");
  }
  case "domain": {
    const k = note.matchKey;
    if (k.startsWith("*.")) { const base = k.slice(2); return n.host === base || n.host.endsWith("." + base); }
    return n.host === k;
  }
  case "wildcard":    return globToRegExp(note.matchKey).test(n.full);
}
// globToRegExp: escape all regex specials, replace "\*" with ".*", anchor ^...$, no flags. Cache by key (Map, max 500).
```

`candidateDomains(hostname)` returns every dot-suffix of the hostname plus `"*"`. Example: `a.b.example.com` gives `["a.b.example.com","b.example.com","example.com","com","*"]`. The DB loads all non-deleted notes whose `domain IN (...)`, then applies `matches()` in JS.

`specificity(note)` sorts the results:

| Mode        | Specificity                         |
| ----------- | ----------------------------------- |
| exact       | 5000                                |
| ignoreQuery | 4000                                |
| pathPrefix  | 3000 + key length                   |
| wildcard    | 2000 + number of non-`*` characters |
| domain      | 1000 (`*.` form: 900)               |

Sort by specificity descending, then by `updatedAt` descending.

### 4.4 Test cases (`match.test.ts`, all must pass)

| #   | Note mode / key                        | URL                                                            | Expected                       |
| --- | -------------------------------------- | -------------------------------------------------------------- | ------------------------------ |
| 1   | exact `example.com/docs/intro?a=1&b=2` | `https://www.example.com/docs/intro/?b=2&a=1&utm_source=x#top` | true                           |
| 2   | exact `example.com/docs/intro?a=1`     | `https://example.com/docs/intro?a=2`                           | false                          |
| 3   | exact `example.com/`                   | `http://example.com`                                           | true                           |
| 4   | ignoreQuery `example.com/docs/intro`   | `https://example.com/docs/intro?a=9`                           | true                           |
| 5   | ignoreQuery `example.com/docs/intro`   | `https://example.com/docs/intro/more`                          | false                          |
| 6   | pathPrefix `example.com/docs`          | `https://example.com/docs`                                     | true                           |
| 7   | pathPrefix `example.com/docs`          | `https://example.com/docs/a/b?x=1`                             | true                           |
| 8   | pathPrefix `example.com/docs`          | `https://example.com/docsearch`                                | false                          |
| 9   | pathPrefix `example.com`               | `https://example.com/anything`                                 | true                           |
| 10  | domain `example.com`                   | `https://example.com/x`                                        | true                           |
| 11  | domain `example.com`                   | `https://api.example.com/x`                                    | false                          |
| 12  | domain `*.example.com`                 | `https://api.example.com/x`                                    | true                           |
| 13  | domain `*.example.com`                 | `https://example.com/`                                         | true                           |
| 14  | domain `*.example.com`                 | `https://badexample.com/`                                      | false                          |
| 15  | wildcard `github.com/*/issues/*`       | `https://github.com/org/repo/issues/12`                        | true                           |
| 16  | wildcard `github.com/*/issues/*`       | `https://github.com/org/repo/pulls/12`                         | false                          |
| 17  | wildcard `*.google.com/*`              | `https://mail.google.com/u/0`                                  | true                           |
| 18  | exact `localhost:3000/app#/settings`   | `http://localhost:3000/app#/settings`                          | true                           |
| 19  | exact `localhost:3000/app`             | `http://localhost:3000/app#/settings`                          | false                          |
| 20  | any                                    | `chrome://extensions`                                          | false (normalize returns null) |
| 21  | exact `example.com/a+b`                | `https://example.com/a+b`                                      | true                           |
| 22  | ignoreQuery `app.io/x#/list`           | `https://app.io/x?q=1#/list?page=2`                            | true                           |

Also test that `buildKey`, `normalizeKeyInput`, `domainFromKey`, `candidateDomains` and the `specificity` ordering produce the documented values.

---

## 5. Anchoring

### 5.1 Text index (`text-index.ts`)

`buildTextIndex(root = document.body): TextIndex`

```ts
interface TextIndex {
  text: string;
  nodes: Text[];
  starts: number[];
} // starts[i] = offset of nodes[i] in text
```

- Walk with `document.createTreeWalker(root, NodeFilter.SHOW_TEXT, filter)`. The filter rejects a node if `parentElement.closest("script,style,noscript,template,textarea,select,website-notes-root")` matches, or if `node.data.length === 0`.
- `text` is the concatenation of the `node.data` values, with no separators. Positions are therefore stable as long as the text is stable, whatever the element structure.
- `offsetToPoint(index, offset) -> {node, offset}` uses a binary search on `starts`. `pointToOffset(node, offset)` handles element containers by mapping to the first text node at or after the boundary (TreeWalker from the container's child at that offset).
- Build the index lazily, only when the page has anchored notes or when capturing. Throw it away after use. Never cache it across mutations.

### 5.2 Capture (`capture.ts`)

1. Selection snapshot: the FloatingButton `pointerdown` handler calls `e.preventDefault()`, which keeps the page selection, and stores `window.getSelection().getRangeAt(0).cloneRange()` if the range is non-collapsed. As a fallback, a `selectionchange` listener caches the last non-collapsed range together with a timestamp, and that cached range is used if it is less than 5 s old. Ignore ranges whose `commonAncestorContainer` is inside our host.
2. `captureAnchor(range): TextAnchor | {error}`
   - Build the index and compute `start = pointToOffset(range.startContainer, range.startOffset)`, `end = pointToOffset(range.endContainer, range.endOffset)`.
   - Trim leading and trailing whitespace by moving `start` and `end`.
   - If `end - start < 1`, return an error (no anchor).
   - If `end - start > MAX_ANCHOR_EXACT_CHARS`, return the error "Selection too long to attach (max 2000 characters)". The UI shows a toast and creates the note without an anchor.
   - `exact = text.slice(start, end)`, `prefix = text.slice(max(0, start-32), start)`, `suffix = text.slice(end, end+32)`, `position = {start, end}`, `textLength = text.length`.

### 5.3 Resolve (`resolve.ts`): `resolveAnchor(anchor, index): {start, end} | null`

Run these stages in order and return the first hit:

1. **Exact.** Find all occurrences of `quote.exact` (indexOf loop, at most 1000). If there are any, score each occurrence `o`:
   - `ps` = length of the common suffix of `text.slice(o-32, o)` and `prefix`
   - `ss` = length of the common prefix of `text.slice(o+len, o+len+32)` and `suffix`
   - `pos = 1 - min(1, |o - position.start| / max(1, index.text.length))`
   - `score = ps + ss + 8*pos`. Return the occurrence with the highest score.
2. **Whitespace-normalized.** Build `norm` (collapse runs of `\s+` into one space, record a `map[]` from normalized offsets to original offsets). Normalize `exact`, `prefix` and `suffix` the same way. Repeat stage 1 on `norm` and map the result back.
3. **Position.** If `position.end <= text.length` and `normalize(text.slice(start,end)).toLowerCase() === normalize(exact).toLowerCase()`, return the position.
4. **Fuzzy.** Only when `exact.length >= 8 && exact.length <= 512 && text.length <= 3_000_000`. Run `approx-string-match` `search(text, exact, maxErrors)` with `maxErrors = Math.floor(exact.length * 0.15)`. Rank by fewest errors, then by context score (as in stage 1). Accept the best match.
5. Otherwise return `null`, which makes the anchor orphaned.

Unit tests (`anchoring.test.ts`, happy-dom) must cover:

- an identical DOM;
- the text wrapped in extra `<span>`s;
- a duplicate occurrence (prefix and suffix must decide);
- whitespace changes;
- one changed word (fuzzy);
- the text removed (null).

### 5.4 Lifecycle in the content script

- **On boot** (document_idle): fetch notes for the URL, then call `reanchorAll()` for the notes that have `anchor != null`.
- **`reanchorAll()`:** build one index, resolve every anchor, and convert the results to `Range` objects via `offsetToPoint`. Store `anchorState: Record<noteId, {status: "anchored", range} | {status: "pending" | "orphaned"}>`.
- **Grace period:** for the first 3000 ms after boot or a URL change, unresolved anchors are `pending` and are not shown as orphaned. After that they become `orphaned`.
- **MutationObserver** on `document.body` with `{childList, subtree, characterData}`. Ignore records whose target is inside our host. Debounce 400 ms with a max wait of 2000 ms, then:
  - validate anchored ranges (a range is still valid if its start container `isConnected` and `range.toString()` normalized equals the exact quote normalized);
  - re-resolve the invalid ones and any pending or orphaned ones.
  - Disconnect the observer when there are no anchored notes on the page.
- **SPA URL changes** (`url-watch.ts`):
  - listen to the Navigation API (`window.navigation?.addEventListener("navigatesuccess", ...)`), `popstate` and `hashchange`;
  - also poll `location.href` every 1000 ms as a fallback.
  - On change: clear highlights and icons, re-query notes, re-anchor, and update the badge.

### 5.5 Rendering

- **Highlight style:** once per document, insert `<style id="wn-highlight-style">` into `document.head` (or into `documentElement` if there is no head):

  ```css
  ::highlight(wn-anchor){background-color:rgba(250,204,21,.35);text-decoration:underline 2px rgba(234,179,8,.9);}
  ::highlight(wn-anchor-active){background-color:rgba(250,204,21,.65);}
  ```
- **Highlight API calls:** `CSS.highlights.set("wn-anchor", new Highlight(...ranges))`. The note that is open or hovered goes in `wn-anchor-active`. If `CSS.highlights` is undefined, skip highlighting (the icons still work).
- **Inline icon (`AnchorLayer`):** for each anchored range, take the last rect of `range.getClientRects()` that has non-zero width.
  - Place the icon `position: fixed` in the shadow layer at `left = rect.right + 2`, `top = rect.top + rect.height/2 - 9`.
  - Size 18x18 px, a yellow `#FACC15` circle with a 1px `#CA8A04` border, a lucide `StickyNote` glyph of 12 px in `#1C1917`, and `shadow-sm`.
  - Several notes on the same range: show one icon with a count badge. Clicking it opens a small menu listing the notes.
  - Hover: a tooltip card (max 260 px wide) with the note title and a 2-line snippet. The note becomes the active highlight.
  - Click: open that note in the overlay.
  - Hide icons whose rect is outside the viewport or has zero size.
- **Repositioning:** on `scroll` (window, `capture: true`, passive, which also catches inner scroll containers), on `resize`, and after re-anchoring, throttled with `requestAnimationFrame`.
- **Jump to text** (from the overlay): `range.startContainer.parentElement?.scrollIntoView({block: "center", behavior: "smooth"})`, then make the anchor active for 1500 ms.

### 5.6 Orphan behaviour

- An orphaned note is never deleted or modified automatically. Its anchor stays stored and is retried on every mutation batch and URL change.
- The overlay shows the anchor quote block with the chip "Text not found" (amber `#F59E0B`) and the actions:
  - "Re-attach to selection": enabled when a non-collapsed page selection exists. Captures a new anchor and saves.
  - "Remove anchor": sets `anchor = null` and saves. The note stays a normal page note.
- Orphaned notes still count in the button badge and are listed in the page-notes switcher with a small amber dot.
- Anchor status is runtime state only. It is never stored or synced.

---

## 6. Extension architecture

### 6.1 Manifest (`manifest.config.ts`, CRXJS `defineManifest`)

```ts
{
  manifest_version: 3,
  name: "Website Notes",
  version: pkg.version,                     // "0.2.0"
  description: "Sticky markdown notes on any web page, synced to your own server.",
  minimum_chrome_version: "120",
  icons: { 16: "icons/icon-16.png", 32: "icons/icon-32.png", 48: "icons/icon-48.png", 128: "icons/icon-128.png" },
  action: { default_title: "Website Notes", default_icon: { 16: "icons/icon-16.png", 32: "icons/icon-32.png" } },
  background: { service_worker: "src/background/index.ts", type: "module" },
  content_scripts: [{ matches: ["http://*/*", "https://*/*"], js: ["src/content/index.tsx"], run_at: "document_idle", all_frames: false }],
  options_ui: { page: "src/options/index.html", open_in_tab: true },
  permissions: ["storage", "unlimitedStorage", "alarms", "notifications", "offscreen", "contextMenus", "scripting"],
  host_permissions: ["<all_urls>"],
  commands: {
    "new-note":    { suggested_key: { default: "Alt+N" },       description: "New note on this page (uses selection if any)" },
    "open-panel":  { suggested_key: { default: "Alt+Shift+N" }, description: "Show all notes" }
  }
}
```
`offscreen.html` is not referenced in the manifest. Add it to `build.rollupOptions.input` in `vite.config.ts`, and make sure the worker and the wasm file are emitted (section 6.4). For `TARGET=firefox`:

- replace `background` with `{ scripts: ["src/background/index.ts"], type: "module" }`;
- remove `offscreen` from permissions;
- add `browser_specific_settings: { gecko: { id: "website-notes@local", strict_min_version: "140.0" } }`;
- output to `dist/extension-firefox`.

### 6.2 Entry points

| Entry                                   | Responsibility                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| background SW `src/background/index.ts` | Registers all listeners synchronously at top level: `runtime.onInstalled`, `runtime.onStartup`, `runtime.onMessage`, `alarms.onAlarm`, `notifications.onClicked/onButtonClicked`, `contextMenus.onClicked`, `commands.onCommand`, `action.onClicked`, `storage.onChanged`. Holds no long-lived state: everything lives in storage or the DB. |
| offscreen doc                           | Creates `new Worker(new URL("../db/db.worker.ts", import.meta.url), { type: "module" })` and relays messages.                                                                                                                                                                                                                                |
| DB worker                               | Opens SQLite and serves `DbMethod` calls. It is the only owner of the DB file.                                                                                                                                                                                                                                                               |
| content script                          | All in-page UI and anchoring.                                                                                                                                                                                                                                                                                                                |
| options page                            | Full-page settings, data import/export, onboarding (opened on install).                                                                                                                                                                                                                                                                      |
| No popup                                | Clicking the action sends `ui.toggleOverlay` to the tab. If that fails (restricted page), it calls `chrome.runtime.openOptionsPage()`.                                                                                                                                                                                                       |

**onInstalled (reason "install"):**

1. Generate `userId` and `deviceId` and write the default settings.
2. Create the context menus.
3. Create alarms: `sync` (period `syncIntervalMin`), `maintenance` (period 60 min, first after 1 min).
4. Inject the content script into open http(s) tabs with `chrome.scripting.executeScript` (use the files from `chrome.runtime.getManifest().content_scripts[0].js`).
5. Open the options page with `?onboarding=1`.

**onInstalled (update) and onStartup:** recreate the context menus, ensure the alarms exist, and run `reminders.reschedule()` + `reminders.fireMissed()`.

**Context menus:**

- `wn-note-selection`: "Add note to selected text", contexts `["selection"]`
- `wn-note-page`: "Add note for this page", contexts `["page"]`
- `wn-note-site`: "Add site-wide note", contexts `["page"]`

Each sends `ui.newNote` to the tab with the matching `kind`.

### 6.3 DbHost (`background/db-client.ts`)

```ts
async function ensureOffscreen(): Promise<void>; // promise-locked singleton
//   const ctx = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
//   if (!ctx.length) await chrome.offscreen.createDocument({ url: "src/offscreen/offscreen.html",
//        reasons: ["WORKERS"], justification: "Run SQLite (WASM + OPFS) in a dedicated worker" });
export async function db<M extends DbMethod>(method: M, params: DbParams[M]): Promise<DbResult[M]>;
//   Chrome: ensureOffscreen(); chrome.runtime.sendMessage({ target: "offscreen", kind: "db", id, method, params })
//   Firefox (no chrome.offscreen): lazily create the Worker directly in the background page, use postMessage
//   Timeout 15 s -> throw DbError("timeout"). The response is {ok:true,result} | {ok:false,error:{code,message}}.
```
The offscreen relay keeps a `Map<id, sendResponse>`. Its `onMessage` listener returns `true` only for `target === "offscreen"` and ignores every other message (important: the options page and other listeners also receive runtime messages).

Worker typing without WebWorker lib conflicts: `const port = self as unknown as Worker; port.onmessage = ...; port.postMessage(msg)`.

### 6.4 DB worker (`db/db.worker.ts`)

```ts
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
const sqlite3 = await sqlite3InitModule({ print: () => {}, printErr: console.error });
const pool = await sqlite3.installOpfsSAHPoolVfs({ name: "wn-pool", initialCapacity: 6 });
const db = new pool.OpfsSAHPoolDb("/website-notes.sqlite3");
runMigrations(db);
```
Vite config:

- `optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] }`
- `worker: { format: "es" }`
- make sure `sqlite3.wasm` is emitted as an asset. If the module cannot locate it, pass `locateFile: (f) => new URL(\`./${f}\`, import.meta.url).href`and copy the wasm next to the worker chunk with`vite-plugin-static-copy`, or import it via `?url` and pass that.

Requests are serialized with a simple promise queue, because SQLite is synchronous inside the worker anyway.

**DbMethod list** (`db/protocol.ts`). All times are epoch ms inside the DB; the repo converts to and from `Note` (ISO strings).

| Method                   | Params                                                         | Result                                                                                                       |
| ------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `notes.get`              | `{id}`                                                         | `Note \| null`                                                                                               |
| `notes.candidates`       | `{domains: string[]}`                                          | `Note[]` (non-deleted)                                                                                       |
| `notes.put`              | `{note: Note, dirty: boolean}`                                 | `void` (INSERT OR REPLACE preserving `reminded_at`, clears `sync_error` if dirty)                            |
| `notes.search`           | `{filter: NoteFilter, now: number}`                            | `Paged<Note>`                                                                                                |
| `notes.domains`          | `{}`                                                           | `{domain, count}[]`                                                                                          |
| `notes.tags`             | `{}`                                                           | `{tag, count}[]`                                                                                             |
| `notes.dirty`            | `{limit}`                                                      | `Note[]` (dirty=1, sync_error IS NULL, order updated_at)                                                     |
| `notes.applyPushResults` | `{results: {id, pushedVersion, status, seq, note?, error?}[]}` | `{changedIds: string[]}`                                                                                     |
| `notes.applyRemote`      | `{notes: Note[]}`                                              | `{changedIds: string[]}`                                                                                     |
| `notes.markExpired`      | `{now, graceMs, deviceId}`                                     | `{changedIds}`                                                                                               |
| `notes.purgeTombstones`  | `{olderThan: number, requireSynced: boolean}`                  | `{count}`                                                                                                    |
| `notes.reminders`        | `{from, to, limit}`                                            | `{id, remindAt}[]`                                                                                           |
| `notes.dueUnnotified`    | `{now, lookbackMs}`                                            | `Note[]`                                                                                                     |
| `notes.markReminded`     | `{id, at}`                                                     | `void`                                                                                                       |
| `notes.counts`           | `{}`                                                           | `{pending, rejected}`                                                                                        |
| `notes.resetForIdentity` | `{mode: "merge" \| "discard"}`                                 | `void` (merge: all dirty=1, server_seq=NULL, sync_error=NULL; discard: DELETE all)                           |
| `notes.deleteMissing`    | `{keepIds: string[]}`                                          | `{count}` (full resync: delete non-dirty notes with server_seq not null and id not in set, via a temp table) |
| `notes.exportAll`        | `{}`                                                           | `Note[]` (including tombstones)                                                                              |
| `meta.get` / `meta.set`  | `{key}` / `{key, value}`                                       | `string \| null` / `void`                                                                                    |

### 6.5 Runtime messaging (`lib/messages.ts`)

Every request is `{ type: string, ...payload }`. Every response is `{ ok: true, data } | { ok: false, error: { code: string, message: string } }`. The background `onMessage` handler returns `true` and calls `sendResponse` asynchronously. Content scripts and the options page use the `rpc<T extends keyof Requests>(type, payload)` helper.

**Content script or options page to background:**

| type             | payload                                | data                                                                              |
| ---------------- | -------------------------------------- | --------------------------------------------------------------------------------- |
| `notes.forUrl`   | `{url}`                                | `{notes: Note[]}` (matched, sorted by specificity)                                |
| `notes.get`      | `{id}`                                 | `{note: Note \| null}`                                                            |
| `notes.save`     | `{draft: NoteDraft}`                   | `{note: Note}`                                                                    |
| `notes.delete`   | `{id}`                                 | `{ok: true}` (tombstone)                                                          |
| `notes.search`   | `{filter: NoteFilter}`                 | `Paged<Note>`                                                                     |
| `notes.domains`  | `{}`                                   | `{items: {domain, count}[]}`                                                      |
| `notes.tags`     | `{}`                                   | `{items: {tag, count}[]}`                                                         |
| `notes.import`   | `{notes: Note[]}`                      | `{imported: number}` (each applied with the LWW rule against local, marked dirty) |
| `notes.export`   | `{}`                                   | `{notes: Note[]}`                                                                 |
| `sync.now`       | `{}`                                   | `SyncState` (awaits completion)                                                   |
| `sync.state`     | `{}`                                   | `SyncState`                                                                       |
| `server.test`    | `{serverUrl}`                          | `{ok: boolean, latencyMs?, serverVersion?, userKnown?: boolean, error?: string}`  |
| `account.switch` | `{userId, mode: "merge" \| "discard"}` | `{ok: true}`                                                                      |
| `tab.setBadge`   | `{count}`                              | `{ok: true}` (uses `sender.tab.id`)                                               |
| `ui.openOptions` | `{}`                                   | `{ok: true}`                                                                      |
| `ui.openUrl`     | `{url, noteId?}`                       | `{ok: true}` (opens a tab and sets pendingOpen)                                   |

**Background to tab** (`chrome.tabs.sendMessage`):

| type               | payload                                                              |
| ------------------ | -------------------------------------------------------------------- |
| `ui.toggleOverlay` | `{}`                                                                 |
| `ui.newNote`       | `{kind: "page" \| "selection" \| "site"}`                            |
| `ui.openNote`      | `{id}`                                                               |
| `ui.openPanel`     | `{panel: "allNotes" \| "settings"}`                                  |
| `notes.changed`    | `{ids: string[], reason: "sync" \| "local" \| "expiry" \| "import"}` |

`broadcast.ts` sends `notes.changed` to all tabs (`chrome.tabs.query({})`), ignoring errors. The content script re-runs `notes.forUrl` when any changed id is on its page or could match; simplest: always re-query, debounced 300 ms.

**notes.save logic** (`notes-service.ts`):

1. Validate the key with `validateKey`.
2. `domain = domainFromKey`.
3. Normalize tags: lowercase, trim, unique, max 20.
4. Clamp the body to `MAX_BODY_CHARS`.
5. `now = Date.now()`.
6. Existing note: `version = prev.version + 1`, `updatedAt = max(now, prev.updatedAt + 1)`, keep `createdAt` and `seq`.
7. New note: `id = crypto.randomUUID()`, `version = 1`, `createdAt = updatedAt = now`, `seq = null`.
8. `deviceId = settings.deviceId`, `put` with dirty = true.
9. Then `broadcast`, `reminders.reschedule()`, `sync.schedule("local")` (debounced 2000 ms).

**notes.delete:** same steps, with `deletedAt = updatedAt`, `body` kept, `version + 1`.

### 6.6 Storage of settings (`chrome.storage.local`)

| Key                  | Type                             | Notes                                                                                             |
| -------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------- |
| `wn.settings`        | `Settings`                       | Defaults in `settings.ts`. Content scripts read it directly and subscribe to `storage.onChanged`. |
| `wn.buttonPositions` | `Record<string, ButtonPosition>` | Key = `NormalizedUrl.host`. Written by the content script after a drag.                           |
| `wn.syncState`       | `SyncState`                      | Written only by the background.                                                                   |

`chrome.storage.session` holds `wn.pendingOpen: {noteId, url, at}` (set when a notification or panel opens a page) and `wn.syncLock: {at}`.

Changing `userId` or `serverUrl` goes through `account.switch` (for userId) or through the background `storage.onChanged` watcher (for serverUrl). Both call `notes.resetForIdentity("merge")` and reset `pullCursor` to `0`. The `meta.syncIdentity` value stores `userId|serverUrl`. Sync compares it with the current settings and resets if they differ.

### 6.7 Content script bootstrap (`content/index.tsx`)

1. If `window.top !== window`, return.
2. If the URL is not http or https, return.
3. Create `<website-notes-root>` with inline style `all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;` and append it to `document.documentElement`. A MutationObserver on `documentElement` (childList) re-appends it if the page removes it.
4. `const shadow = host.attachShadow({ mode: "open" })`.
5. Styles (section 6.9).
6. Mount React into `<div id="wn-app" class="wn-root" style="pointer-events:none">`. Interactive children set `pointer-events: auto`.
7. Key-event isolation: on the app container, add listeners for `keydown`, `keyup` and `keypress` (bubble phase) that call `e.stopPropagation()`. This stops page shortcuts (GitHub `s`, YouTube `k`, ...) from firing while the user types in our inputs. Also `stopPropagation` on `wheel` inside scrollable panels.
8. Theme: set `data-theme` on `.wn-root` from settings (`system` follows `matchMedia("(prefers-color-scheme: dark)")`).
9. Check `wn.pendingOpen`: if its url matches the current URL with `ignoreQuery` semantics and it is less than 60 s old, open that note and clear the entry.

**Zustand store shape:**

```ts
{
  url,
  normalized,
  pageNotes: Note[],
  anchorState: Record<string, AnchorStatus>,
  ui: { ringOpen, overlay: { open, noteId | null, draft: NoteDraft | null }, panel: null | "allNotes" | "settings" },
  settings,
  buttonPos,
  pendingSelection: Range | null,
}
```

### 6.8 Sync, alarms, reminders (background)

**Alarms:**

| Alarm               | Schedule                                                                 | Action                                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sync`              | `periodInMinutes = syncIntervalMin` (recreated when the setting changes) | `runSync()`                                                                                                                                                                                                |
| `maintenance`       | every 60 min                                                             | if `autoCleanExpired`: `notes.markExpired(now, EXPIRY_GRACE_DAYS)` and `schedule("expiry")`; `purgeTombstones(now - 30d, requireSynced = !!serverUrl)`; `reminders.reschedule()`; `reminders.fireMissed()` |
| `reminder:<noteId>` | `when = remindAt`                                                        | see below                                                                                                                                                                                                  |

`purgeTombstones` with `requireSynced = true` deletes only tombstones that are `dirty=0` and have `server_seq` set. With `requireSynced = false` it ignores those conditions.

**Reminders:**

- `reschedule()`: query `notes.reminders(now, now + 30d, 200)`. Clear every existing `reminder:*` alarm that is not in that set, then create the missing ones.
- `onAlarm reminder:<id>`: load the note. Notify only if it is not deleted, `remindAt` equals the alarm time within 60 s, `showReminders` is on, `reminded_at` is null or earlier than `remindAt`, and the note is not done.
  - `chrome.notifications.create("note:" + id, { type: "basic", iconUrl: "icons/icon-128.png", title: "Reminder: " + deriveTitle(note), message: toPlainSnippet(note.body, 140), contextMessage: note.domain, priority: 1, requireInteraction: true, buttons: [{title: "Open page"}, {title: "Mark done"}] })`. Omit `buttons` and `requireInteraction` on Firefox.
  - Then `markReminded`.
- `fireMissed()` (on startup and maintenance): `dueUnnotified(now, 7 days)` and fire each one.
- **Notification click or button 0:** `chrome.tabs.create({url: note.url})`, set `wn.pendingOpen`, clear the notification.
- **Button 1 "Mark done":** save the note with `isTodo: true, isDone: true`.

**Sync engine** (`sync.ts`):

- `schedule(reason)`: debounce 2000 ms, then `runSync()`.
- `runSync()`: a module-level promise mutex, plus `wn.syncLock` in session storage. A lock older than 2 minutes is treated as stale.
- If `serverUrl` is empty or `syncEnabled` is false, set status `disabled` and return.

The algorithm is in section 7.

### 6.9 Styling inside the Shadow DOM

- `content/styles.css`:

  ```css
  @import "tailwindcss";
  @import "@wn/shared/styles/tokens.css";
  @import "@wn/shared/styles/markdown.css";
  @source "../../../../packages/shared/src";
  @custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));
  :host { all: initial; }
  .wn-root { font-family: var(--font-sans); font-size: 14px; line-height: 1.5; color: var(--color-ink); -webkit-font-smoothing: antialiased; }
  ```
- Import with `import css from "./styles.css?inline"`.
- `shadow-styles.ts`:
  - Split out all `@property ... { ... }` blocks with a regex. Inject them once into the document through `document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]`. Tailwind v4 relies on registered custom properties, which do not work when declared inside a shadow root. These rules are global and inert.
  - Put the rest into a `CSSStyleSheet` set on `shadow.adoptedStyleSheets`.
- **rem to px:** the page's `html { font-size }` must not scale our UI. The extension uses `@tailwindcss/postcss` (not the vite plugin) with `postcss.config.mjs`:

  ```js
  import tailwind from "@tailwindcss/postcss";
  import remToPx from "./postcss-rem-to-px.mjs";
  export default { plugins: [tailwind(), remToPx({ base: 16 })] };
  ```

  `postcss-rem-to-px.mjs` is a ~15-line plugin. In `Declaration`, replace `/(-?\d*\.?\d+)rem\b/g` with `value * base + "px"`, and do the same inside `AtRule` params (media queries).
- The options page uses the same CSS pipeline (px is harmless there).

---

## 7. Sync protocol

### 7.1 Transport

- **Base URL:** `settings.serverUrl` with any trailing `/` removed. All routes live under `/api`. The URL can point at the API directly (`http://host:5080`) or at the reader proxy (`http://host:5081`).
- **Headers on every call except health:**
  - `X-User-Id: <uuid>` (required)
  - `X-Device-Id: <uuid>`
  - `X-Client-Version: 0.2.0`
  - `Content-Type: application/json`
- **Timeout:** 15 s (`AbortSignal.timeout(15000)`).
- **Errors** are RFC 7807 problem details:

  ```json
  { "type": "https://httpstatuses.io/400", "title": "One or more validation errors occurred.",
    "status": 400, "instance": "/api/sync/push", "traceId": "...",
    "errors": [{ "name": "notes", "reason": "At most 200 notes per push." }] }
  ```

### 7.2 Endpoints

**Push.** `POST /api/sync/push`

```json
{
  "deviceId": "6f1c...",
  "notes": [
    {
      "id": "1b9e...",
      "domain": "example.com",
      "matchMode": "exact",
      "matchKey": "example.com/docs?a=1",
      "url": "https://example.com/docs?a=1&utm_source=x",
      "pageTitle": "Docs",
      "body": "# Hello",
      "tags": ["work"],
      "anchor": {
        "v": 1,
        "quote": { "exact": "foo", "prefix": "a ", "suffix": " b" },
        "position": { "start": 10, "end": 13 },
        "textLength": 5000
      },
      "isTodo": true,
      "isDone": false,
      "remindAt": "2026-12-12T08:00:00.000Z",
      "expiresAt": null,
      "createdAt": "2026-12-11T10:00:00.000Z",
      "updatedAt": "2026-12-11T10:05:00.000Z",
      "deletedAt": null,
      "version": 3,
      "deviceId": "6f1c...",
      "profile": "work"
    }
  ]
}
```
Response 200:

```json
{
  "results": [
    { "id": "1b9e...", "status": "applied", "seq": 1201, "note": null, "error": null },
    {
      "id": "77aa...",
      "status": "stale",
      "seq": 1188,
      "note": { "...full NoteDto with seq...": "" },
      "error": null
    },
    {
      "id": "88bb...",
      "status": "rejected",
      "seq": null,
      "note": null,
      "error": "matchKey: must not be empty"
    }
  ],
  "serverTime": "2026-12-11T10:05:01.123Z"
}
```
Push rules:

- The envelope validation (400) covers only: header present, `notes.length` between 1 and 200, `deviceId` non-empty, and a JSON body of at most 10 MB.
- Problems in individual notes produce `rejected`, so one bad note never blocks the rest.
- `profile` missing, `null` or `""` means `default` (old clients); an invalid name is `rejected` (`profile: ...`). The profile is part of the LWW-replaced state like every other field; every applied note registers its profile in `profiles`. A note can change its profile (the reader moves it by pushing it with another `profile`: a normal LWW update with version+1 and a newer `updatedAt`). When an applied update changes the profile, the upsert sets `former_profiles = (old.former_profiles + old.profile, once) - new.profile` inside the same `ON CONFLICT ... DO UPDATE ... WHERE (LWW tuple)` statement, so a stale or repeated push changes nothing; moving A -> B -> A leaves `{B}`, A -> B -> C leaves `{A, B}`. An update that keeps the profile keeps `former_profiles`.

**Pull.** `GET /api/sync/pull?since=1188&limit=500&profile=work`. `since` is at least 0. `limit` is 1..1000, default 500. `profile` is optional (missing or empty = all profiles; invalid name = 400); a browser pulls only its own profile.

```json
{
  "notes": [{ "...NoteDto incl. seq...": "" }],
  "nextCursor": 1450,
  "hasMore": false,
  "serverTime": "..."
}
```

- `nextCursor` = the seq of the last returned note, or `since` if none were returned.
- With `profile`, `since`/`nextCursor` stay the user-global seq. When `hasMore` is false, `nextCursor` = max(that value, the user's highest seq in the same snapshot), so the cursor moves past trailing notes of other profiles instead of staying behind them until they are purged (which would cause a needless 410). Safe because all writes of one user run under the per-user advisory lock, so committed seqs of a user always form a prefix. The 410 check below is user-global, also with `profile`.
- Profile moves: with `profile=P` the pull returns `profile = P OR P = ANY(former_profiles)`, so a note that moved away from P reaches P's browsers with its new `profile`, once per change of the note (each later edit in the new profile shows up again, it gets a new seq). Without this a browser of the old profile would keep a stale copy forever. The query is two disjoint `UNION ALL` branches (`profile = P` via `ix_notes_user_profile_seq`; `profile <> P AND P = ANY(former_profiles)` via `ix_notes_user_seq_moved`), each `ORDER BY seq LIMIT n`, merged by seq; cursor and `hasMore` rules are unchanged. Pull without `profile`, the reader list and the domain/tag/profile counts ignore `former_profiles` (strictly `profile = P`).
- Notes are ordered by seq ascending and include tombstones.
- 410 when `since > 0 AND since < users.purged_through_seq`:

  ```json
  { "type": "https://httpstatuses.io/410", "title": "cursor_expired", "status": 410, "purgedThroughSeq": 900 }
  ```
- An unknown user gets 200 with an empty list (no user row is created).

### 7.3 Server algorithm (push)

For each push request:

```
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended(@UserId::text, 0));
INSERT INTO users (id) VALUES (@UserId) ON CONFLICT (id) DO UPDATE SET last_seen_at = now();
FOR EACH note:
  validate (section 8.4); on failure -> result rejected, continue
  clamp: if updatedAt > now()+5min -> updatedAt = now()   (protects LWW from broken clocks)
  domain := recompute server-side? NO: trust client but validate format.
  run UPSERT (below); if a row is returned -> applied(seq)
  else -> SELECT current row -> stale(seq, note)
COMMIT;
```
UPSERT (Dapper, one statement):

```sql
INSERT INTO notes (user_id, id, domain, match_mode, match_key, url, page_title, body, tags, anchor,
                   is_todo, is_done, remind_at, expires_at, created_at, updated_at, deleted_at, version, device_id)
VALUES (@UserId, @Id, @Domain, @MatchMode, @MatchKey, @Url, @PageTitle, @Body, @Tags, CAST(@AnchorJson AS jsonb),
        @IsTodo, @IsDone, @RemindAt, @ExpiresAt, @CreatedAt, @UpdatedAt, @DeletedAt, @Version, @DeviceId)
ON CONFLICT (user_id, id) DO UPDATE SET
  domain = EXCLUDED.domain, match_mode = EXCLUDED.match_mode, match_key = EXCLUDED.match_key,
  url = EXCLUDED.url, page_title = EXCLUDED.page_title, body = EXCLUDED.body, tags = EXCLUDED.tags,
  anchor = EXCLUDED.anchor, is_todo = EXCLUDED.is_todo, is_done = EXCLUDED.is_done,
  remind_at = EXCLUDED.remind_at, expires_at = EXCLUDED.expires_at, updated_at = EXCLUDED.updated_at,
  deleted_at = EXCLUDED.deleted_at, version = EXCLUDED.version, device_id = EXCLUDED.device_id,
  seq = nextval('note_seq'), server_updated_at = now()
WHERE (EXCLUDED.updated_at, EXCLUDED.version, EXCLUDED.device_id)
    > (notes.updated_at, notes.version, notes.device_id)
RETURNING seq;
```
`created_at` is never overwritten. A re-push of an identical tuple returns no row, so the server answers `stale` with the server copy, which equals the client copy. Clients treat that as success.

### 7.4 Client algorithm (`runSync`)

```
0. guard: serverUrl && syncEnabled; set status "syncing".
   identity = userId|serverUrl; if meta.syncIdentity != identity:
       notes.resetForIdentity("merge"); meta.pullCursor = "0"; meta.syncIdentity = identity.
1. PUSH loop (max 10 batches per run):
     batch = db notes.dirty(limit 200); if empty break
     resp = POST /api/sync/push
     db notes.applyPushResults(resp.results mapped with pushedVersion from batch):
       applied : UPDATE notes SET server_seq=seq, dirty = CASE WHEN version = pushedVersion THEN 0 ELSE 1 END
       stale   : if local.version == pushedVersion -> overwrite local with resp.note (dirty=0, server_seq=note.seq)
                 else (edited meanwhile) -> keep local dirty (it will be pushed next round)
       rejected: if local.version == pushedVersion -> sync_error = error  (excluded from dirty until edited)
2. PULL loop:
     since = int(meta.pullCursor)
     loop: resp = GET /api/sync/pull?since&limit=500
           on 410 -> FULL RESYNC (below), then break
           db notes.applyRemote(resp.notes):
             for each remote r: local = get(r.id)
               if !local                      -> insert r (dirty=0, server_seq=r.seq)
               else if !local.dirty           -> overwrite with r (dirty=0)
               else if lww(r) > lww(local)    -> overwrite with r (dirty=0)   // remote wins
               else                           -> set local.server_seq = r.seq, keep dirty (local wins; push next)
             lww(x) = [Date.parse(x.updatedAt), x.version, x.deviceId] compared lexicographically
             moved away: r.profile != active profile (the server sent it via former_profiles) and the
               rule above did not say "local wins":
                 if this browser has a pull cursor for r.profile -> upsert r (it caches that profile, whose
                                                                    cursor may already be past r.seq)
                 else                                         -> hard DELETE the local row (no tombstone,
                                                                    nothing pushed); a missing row stays missing
               a dirty local copy newer than r is kept (local wins) and its next push, carrying the old
               profile, moves the note back on the server.
           meta.pullCursor = resp.nextCursor (same worker transaction as applyRemote)
           until !resp.hasMore
3. If any ids changed: broadcast notes.changed(reason "sync"), reminders.reschedule().
4. SyncState = { status: "ok", lastSyncAt: now, lastError: null, pending/rejected from notes.counts }.
FULL RESYNC: cursor = 0; collect all ids while pulling every page (applyRemote as above);
             then notes.deleteMissing(keepIds = collected); meta.pullCursor = last nextCursor.
```
**Error handling:**

| Condition                          | Status    | Behaviour                                                            |
| ---------------------------------- | --------- | -------------------------------------------------------------------- |
| `TypeError` from fetch, or timeout | `offline` | Retry on the next alarm.                                             |
| HTTP 5xx                           | `error`   | `lastError` = "Server error 5xx".                                    |
| HTTP 400                           | `error`   | Show the first problem `reason`.                                     |
| Any failure                        |           | Never deletes local data. Push results already applied stay applied. |

**Manual sync:** the "Sync now" button calls `sync.now`, which awaits `runSync()` and returns `SyncState`.

**Triggers:**

- the `sync` alarm;
- a local save or delete (debounced 2 s);
- SW startup (`onStartup`);
- the `sync.now` message;
- a change to `serverUrl` or `userId`.

### 7.5 Expiry cleanup

- A note is "expired" when `expiresAt <= now`. Expired notes still show (dimmed, with an "Expired" chip) until cleanup.
- **Client:** if `autoCleanExpired` is on, notes with `expiresAt < now - 7d` that are not deleted become tombstones (`deletedAt = updatedAt = now`, `version + 1`, `deviceId = own`, dirty).
- **Server:** `CleanupService` does the same with `device_id = 'server'`. Duplicate tombstoning is harmless under LWW.
- **Tombstone purge:** the client purges after 30 days if synced. The server purges after `TombstoneRetentionDays` (default 90) and advances `purged_through_seq`.

---

## 8. API (.NET 11, FastEndpoints, Dapper, Npgsql)

### 8.1 Projects and packages

`Directory.Build.props`: `TargetFramework net11.0`, `Nullable enable`, `ImplicitUsings enable`, `TreatWarningsAsErrors true`, `InvariantGlobalization true`.
`Directory.Packages.props` (central package management):

| Package                          | Version                                           |
| -------------------------------- | ------------------------------------------------- |
| FastEndpoints                    | 9.0.0                                             |
| FastEndpoints.Swagger            | 9.0.0                                             |
| Dapper                           | latest stable (registry returned 2.1.100, verify) |
| Npgsql                           | 11.0.0                                            |
| Npgsql.DependencyInjection       | 11.0.0                                            |
| dbup-postgresql                  | 7.0.1                                             |
| xunit.v3                         | latest                                            |
| Testcontainers.PostgreSql        | latest                                            |
| FastEndpoints.Testing            | 9.0.0                                             |
| Microsoft.AspNetCore.Mvc.Testing | 11.0.x                                            |

### 8.2 Program.cs (sketch)

```csharp
var bld = WebApplication.CreateBuilder(args);
bld.Services.AddNpgsqlDataSource(bld.Configuration.GetConnectionString("Notes")!);
bld.Services.Configure<CleanupOptions>(bld.Configuration.GetSection("Cleanup"));
bld.Services.Configure<CorsSettings>(bld.Configuration.GetSection("Cors"));
bld.Services.AddSingleton<NoteRepository>().AddSingleton<UserRepository>();
bld.Services.AddHostedService<CleanupService>();
bld.Services.AddCors(o => o.AddPolicy("wn", CorsPolicy.Build(bld.Configuration)));
bld.Services.AddFastEndpoints();
if (bld.Configuration.GetValue<bool>("Api:EnableSwagger")) bld.Services.SwaggerDocument();
bld.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = 10 * 1024 * 1024);
DapperSetup.Configure(); // DefaultTypeMap.MatchNamesWithUnderscores = true
var app = bld.Build();
app.UseCors("wn");
app.UseFastEndpoints(c => {
  c.Endpoints.RoutePrefix = "api";
  c.Errors.UseProblemDetails();
  c.Serializer.Options.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
  c.Serializer.Options.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
});
if (app.Configuration.GetValue<bool>("Api:EnableSwagger")) app.UseSwaggerGen(); // /swagger
app.Run();
```
All endpoints call `AllowAnonymous()`.

`CorsPolicy.Build` uses `SetIsOriginAllowed(origin => ...)`. It allows:

- origins with scheme `chrome-extension`, `moz-extension` or `safari-web-extension`;
- origins in `Cors:AllowedOrigins` (comma-separated);
- any origin if that list contains `*`.

It also sets `.AllowAnyMethod()`, `.WithHeaders("Content-Type","X-User-Id","X-Device-Id","X-Client-Version")` and `.SetPreflightMaxAge(TimeSpan.FromMinutes(10))`. No credentials.

### 8.3 User scoping

```csharp
public interface IUserScoped { Guid UserId { get; set; } }
// in every request DTO:
[FromHeader("X-User-Id")] public Guid UserId { get; set; }
// validator rule (shared extension): RuleFor(x => x.UserId).NotEqual(Guid.Empty).WithMessage("X-User-Id header must be a non-empty GUID.");
```
A missing or unparsable header gives a 400 problem response (FastEndpoints binding failure).

### 8.4 Endpoints

| Method and route      | Request                                                                                            | Response                                                                                              | Notes                                                                                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`     | none                                                                                               | 200 `{status:"ok", db:"ok", version:"0.2.0", serverTime}`; 503 `{status:"degraded", db:"error", ...}` | `SELECT 1` with a 2 s timeout. No header.                                                                                                                                                             |
| `GET /api/me`         | header                                                                                             | 200 `{userId, createdAt, lastSeenAt, noteCount, deletedCount, maxSeq}`; 404 problem                   | Used by the reader gate and the extension's test connection.                                                                                                                                          |
| `POST /api/sync/push` | `PushRequest {UserId, DeviceId, Notes: NoteDto[]}`                                                 | `PushResponse {Results: PushResult[], ServerTime}`                                                    | Section 7.                                                                                                                                                                                            |
| `GET /api/sync/pull`  | `PullRequest {UserId, Since, Limit=500, Profile?}`                                                 | `PullResponse {Notes, NextCursor, HasMore, ServerTime}`; 410                                          | `limit+1` trick for `hasMore`; profile cursor rules in 7.2.                                                                                                                                           |
| `GET /api/notes`      | `ListNotesRequest` (NoteFilter fields as query params; `tags` repeated; optional single `profile`) | `Paged<NoteDto>`                                                                                      | Reader. No `profile` = all profiles.                                                                                                                                                                  |
| `GET /api/notes/{id}` | `{UserId, Id}`                                                                                     | `NoteDto` or 404                                                                                      | Includes tombstones.                                                                                                                                                                                  |
| `GET /api/domains`    | header, optional `profile`                                                                         | `{items: [{domain, count}]}`                                                                          | Non-deleted notes only.                                                                                                                                                                               |
| `GET /api/tags`       | header, optional `profile`                                                                         | `{items: [{tag, count}]}`                                                                             | Non-deleted notes only.                                                                                                                                                                               |
| `GET /api/profiles`   | header                                                                                             | `{items: [{profile, count}]}`                                                                         | Always contains `default` (count 0 if empty), all rows of `profiles` and all profiles of non-deleted notes; `default` first, then by name. `count` = non-deleted notes. Unknown user: only `default`. |
| `POST /api/profiles`  | header, body `{name}`                                                                              | 200 `{profile, created}`; 400 problem for an invalid name                                             | Idempotent (`created:false` if it existed); creates the user row if missing.                                                                                                                          |

**NoteDto (C#):**

```csharp
public sealed class NoteDto {
  public Guid Id { get; set; } public string Domain { get; set; } = ""; public string MatchMode { get; set; } = "";
  public string MatchKey { get; set; } = ""; public string Url { get; set; } = ""; public string PageTitle { get; set; } = "";
  public string Body { get; set; } = ""; public string[] Tags { get; set; } = []; public JsonElement? Anchor { get; set; }
  public bool IsTodo { get; set; } public bool IsDone { get; set; }
  public DateTime? RemindAt { get; set; } public DateTime? ExpiresAt { get; set; }
  public DateTime CreatedAt { get; set; } public DateTime UpdatedAt { get; set; } public DateTime? DeletedAt { get; set; }
  public int Version { get; set; } public string DeviceId { get; set; } = ""; public long? Seq { get; set; }
  public string Profile { get; set; } = "default";
}
```
All DateTimes are UTC (`DateTimeKind.Utc`). Npgsql returns UTC for `timestamptz`; incoming values are converted with `ToUniversalTime()`. The anchor is written as `anchor?.GetRawText()` and read as `anchor::text AS anchor_json`, then parsed with `JsonDocument.Parse(...).RootElement.Clone()`.

**Per-note validation** (`NoteValidation.Validate(NoteDto) -> string?`):

| Field       | Rule                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------- |
| `Id`        | not empty                                                                                     |
| `MatchMode` | one of the five modes                                                                         |
| `MatchKey`  | 1..2048 chars, no whitespace                                                                  |
| `Domain`    | 1..253 chars, regex `^(\*\|[a-z0-9.-]+)$`                                                     |
| `Url`       | 1..4096 chars                                                                                 |
| `PageTitle` | at most 300 chars                                                                             |
| `Body`      | at most 200000 chars                                                                          |
| `Tags`      | at most 20 tags; each 1..50 chars, regex `^[\p{Ll}\p{Lo}\p{N}_-]+$`                           |
| `Anchor`    | null, or an object with `quote.exact` as a string of 1..2000 chars; raw JSON at most 10 KB    |
| `Version`   | at least 1                                                                                    |
| `CreatedAt` | at most `UpdatedAt`                                                                           |
| `DeviceId`  | 1..64 chars                                                                                   |
| `Profile`   | 1..50 chars, regex `^[\p{Ll}\p{Lo}\p{N}_-]+$` (missing/empty was already mapped to `default`) |

**ListNotesRequest validation:**

- the enum strings for `todo`, `reminder`, `expiry`, `deleted`, `sort` and `dateField` must be in their sets;
- `page` at least 1; `pageSize` 1..200;
- `sort=relevance` requires `q`;
- `from < to` when both are given;
- `profile`, when given and not empty, must be a valid profile name (same for pull, domains and tags).

### 8.5 Dapper query sketches

**Pull:**

```sql
SELECT <cols>, anchor::text AS anchor_json FROM notes
WHERE user_id = @UserId AND seq > @Since ORDER BY seq LIMIT @LimitPlusOne;
```
**List notes** (`ListNotesSqlBuilder`). Only fixed fragments are concatenated; every value is a parameter.

```sql
SELECT <cols>, anchor::text AS anchor_json, count(*) OVER () AS total_count
FROM notes n WHERE n.user_id = @UserId
  [deleted=exclude]  AND n.deleted_at IS NULL
  [deleted=only]     AND n.deleted_at IS NOT NULL
  [domain]           AND (n.domain = @Domain OR (@Subdomains AND n.domain LIKE '%.' || @Domain))
  [key]              AND (n.match_key ILIKE @KeyLike ESCAPE '\' OR n.url ILIKE @KeyLike ESCAPE '\')
  [q]                AND (n.search @@ websearch_to_tsquery('simple', @Q) OR n.body ILIKE @QLike ESCAPE '\' OR n.page_title ILIKE @QLike ESCAPE '\')
  [todo=only]        AND n.is_todo
  [todo=open]        AND n.is_todo AND NOT n.is_done
  [todo=done]        AND n.is_todo AND n.is_done
  [reminder=has]     AND n.remind_at IS NOT NULL
  [reminder=none]    AND n.remind_at IS NULL
  [reminder=upcoming] AND n.remind_at > now()
  [reminder=past]    AND n.remind_at <= now()
  [expiry=active]    AND (n.expires_at IS NULL OR n.expires_at > now())
  [expiry=expired]   AND n.expires_at <= now()
  [expiry=expiring]  AND n.expires_at > now() AND n.expires_at <= now() + interval '7 days'
  [tags]             AND n.tags @> @Tags
  [from]             AND n.<dateCol> >= @From      -- dateCol from whitelist {updated_at, created_at, remind_at}
  [to]               AND n.<dateCol> <  @To
ORDER BY <whitelist: updated_at DESC | updated_at ASC | created_at DESC | remind_at ASC NULLS LAST |
          ts_rank(n.search, websearch_to_tsquery('simple', @Q)) DESC, updated_at DESC>, n.id
LIMIT @PageSize OFFSET (@Page - 1) * @PageSize;
```
`@KeyLike` and `@QLike` are `'%' + escape(value) + '%'`, where escape prefixes `\`, `%` and `_` with `\`. If the page has no rows, `total` is 0. If the page is past the end, run a separate `count(*)`.

### 8.6 CleanupService (BackgroundService)

`PeriodicTimer(TimeSpan.FromMinutes(opts.IntervalMinutes))`. The first run happens 1 minute after start. Each tick:

```sql
SELECT DISTINCT user_id FROM notes
WHERE (deleted_at IS NULL AND expires_at < now() - make_interval(days => @GraceDays))
   OR (deleted_at < now() - make_interval(days => @RetentionDays));
-- per user, own transaction:
SELECT pg_advisory_xact_lock(hashtextextended(@UserId::text, 0));
UPDATE notes SET deleted_at = now(), updated_at = now(), version = version + 1, device_id = 'server',
                 seq = nextval('note_seq'), server_updated_at = now()
WHERE user_id = @UserId AND deleted_at IS NULL AND expires_at < now() - make_interval(days => @GraceDays);
WITH purged AS (DELETE FROM notes WHERE user_id = @UserId
                AND deleted_at < now() - make_interval(days => @RetentionDays) RETURNING seq)
UPDATE users SET purged_through_seq = GREATEST(purged_through_seq, (SELECT max(seq) FROM purged))
WHERE id = @UserId AND EXISTS (SELECT 1 FROM purged);
```
Log the counts. Catch and log exceptions so the loop never dies.

### 8.7 Configuration

`appsettings.json`:

```json
{
  "ConnectionStrings": {
    "Notes": "Host=localhost;Port=5432;Database=website_notes;Username=notes;Password=change-me"
  },
  "Api": { "EnableSwagger": false },
  "Cors": { "AllowedOrigins": "" },
  "Cleanup": { "IntervalMinutes": 60, "ExpiryGraceDays": 7, "TombstoneRetentionDays": 90 },
  "Logging": { "LogLevel": { "Default": "Information", "Microsoft.AspNetCore": "Warning" } }
}
```
Env overrides use `__`, for example `ConnectionStrings__Notes`, `Cleanup__IntervalMinutes`. Port: container default `ASPNETCORE_HTTP_PORTS=8080`.

### 8.8 Migrator (DbUp console)

`WebsiteNotes.Migrations.csproj`: `<OutputType>Exe</OutputType>`, `<EmbeddedResource Include="Scripts\*.sql" />`.

```csharp
var cs = Environment.GetEnvironmentVariable("ConnectionStrings__Notes") ?? args.FirstOrDefault()
         ?? throw new InvalidOperationException("Connection string missing");
for (var i = 1; ; i++) { try { EnsureDatabase.For.PostgresqlDatabase(cs); break; }
  catch when (i < 10) { Thread.Sleep(2000); } }
var result = DeployChanges.To.PostgresqlDatabase(cs)
  .WithScriptsEmbeddedInAssembly(Assembly.GetExecutingAssembly(), s => s.EndsWith(".sql"))
  .WithTransactionPerScript().LogToConsole().Build().PerformUpgrade();
return result.Successful ? 0 : 1;
```

### 8.9 Tests (backend)

Use Testcontainers Postgres 18. Run the migrator logic in-process, then cover:

- push then pull round-trip;
- LWW (an older `updatedAt` gives `stale` with the server copy);
- a tie broken by version, then by deviceId;
- a rejected note does not block the others;
- the pull cursor and `hasMore`;
- 410 after a purge;
- cleanup tombstones expired notes and advances the seq;
- list filters (each fragment);
- CORS preflight allows a `chrome-extension://` origin.

---

## 9. Reader (SPA)

- **Stack:** React 19, Vite 8, `@tailwindcss/vite`, `@tailwindcss/typography` is not used (the shared `markdown.css` is used instead, for parity with the extension), `@tanstack/react-query`, `lucide-react`, `@wn/shared`.
- **No router.** State lives in URL query params. The user GUID is never put in a URL.
- **Dev:** `vite.config.ts` uses `server.port 5173` and `server.proxy {"/api": "http://localhost:5080"}`.

**GUID storage** (`lib/user.ts`): `localStorage["wn.userId"]` if "Remember on this device" is checked, otherwise `sessionStorage`.

**API client** (`api/client.ts`): `apiGet<T>(path, params)` sends the `X-User-Id` header, uses a relative base `/api`, and throws `ApiError {status, problem}`.

Hooks:

- `useMe()` calls `GET /api/me`.
- `useNotes(filter)` calls `GET /api/notes` with `keepPreviousData` and `staleTime` 15 s.
- `useNote(id)`, `useDomains()`, `useTags()`.

**Screens:**

1. **GuidGate** (no stored GUID, or "Switch ID"):
   - A centered card, 440 px wide: the logo (yellow circle + note icon), the title "Website Notes", the subtitle "Enter your user ID from the extension settings".
   - A GUID input (monospace, validated against `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`, case-insensitive), the checkbox "Remember on this device", and the primary button "Open notes".
   - Submit calls `/api/me`. On 404, show an inline warning "This ID has no notes on the server yet." with a "Continue anyway" link. A network error shows an error banner.
2. **NotesPage** with a three-column layout at 1024 px and wider (sidebar 280 px / list 400 px / detail flex). Below 1024 px the detail opens as a full-screen sheet. Below 768 px the sidebar becomes a slide-over drawer opened by a "Filters" button.
   - **AppHeader** (56 px): logo + "Website Notes", a global search input (bound to `q`), the masked ID chip `3f2a...9c1e` with a copy button, a "Switch ID" button and a theme toggle (system / light / dark, stored in localStorage).
   - **FilterSidebar**:

     | Control            | Behaviour                                                                                                                                  |
     | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
     | Domain             | combobox from `/api/domains` with counts, plus an "Include subdomains" checkbox                                                            |
     | URL / key contains | text input                                                                                                                                 |
     | To-do              | segmented: All / To-dos / Open / Done                                                                                                      |
     | Reminder           | select: All / Has reminder / No reminder / Upcoming / Past                                                                                 |
     | Expiry             | select: All / Active / Expiring soon (7 days) / Expired                                                                                    |
     | Tags               | multi-select chips from `/api/tags`                                                                                                        |
     | Date               | field select (Updated / Created / Reminder) + from/to date inputs (local dates, converted to ISO: from = local 00:00, to = next day 00:00) |
     | Show deleted       | select: Hide / Include / Only deleted                                                                                                      |
     | Sort               | select                                                                                                                                     |
     | Reset filters      | link                                                                                                                                       |

     Text inputs are debounced 300 ms. `lib/filters.ts` serializes the filter to and from `URLSearchParams` with the same names as the API, and omits defaults.
   - **NoteList**: a "N notes" header, a list of `NoteCard`, and `Pagination` (prev/next + "page x of y"). Selecting a card sets `?note=<id>`.
   - **NoteCard**:
     - first line: the title from `deriveTitle` (semibold, 1 line);
     - second line: the domain + a match-mode chip + the key in monospace, truncated with a tooltip;
     - a snippet of 2 lines of muted text;
     - a badge row: To-do / Done (green), reminder with date (red if past), "Expires in 3d" / "Expired", up to 3 tags, an anchor quote icon if anchored;
     - right aligned: the relative time of `updatedAt`.
     - A deleted note shows line-through on the title and a "Deleted" badge.
   - **NoteDetail**:
     - the title, the metadata grid (Domain, Match: mode + key, Page: the url as a link with `target=_blank rel=noopener noreferrer`, Created, Updated, Reminder, Expires, Tags, Version);
     - if anchored, a blockquote with the anchor text and a "Text anchor" label;
     - the body rendered with `renderMarkdown` inside `.wn-prose`;
     - actions: "Copy markdown", "Open page".
     - Read-only in v1.
   - **EmptyState** messages: "No notes match these filters." with a reset button; "No notes yet. Create one with the extension."

---

## 10. UI design spec

### 10.1 Design tokens (`packages/shared/src/styles/tokens.css`)

```css
@theme {
  --color-brand: #facc15; /* yellow-400: primary button, accents */
  --color-brand-hover: #eab308; /* yellow-500 */
  --color-brand-active: #ca8a04; /* yellow-600 */
  --color-brand-soft: #fef9c3; /* yellow-100: selected rows, chips */
  --color-on-brand: #1c1917; /* text/icons on yellow */
  --color-ink: #1c1917; /* primary text (light) */
  --color-muted: #78716c; /* secondary text */
  --color-surface: #ffffff;
  --color-surface-2: #fafaf9;
  --color-surface-3: #f5f5f4;
  --color-line: #e7e5e4;
  --color-danger: #dc2626;
  --color-success: #16a34a;
  --color-info: #2563eb;
  --color-warning: #f59e0b;
  --radius-sm: 6px;
  --radius-md: 10px;
  --radius-lg: 16px;
  --radius-full: 9999px;
  --shadow-fab: 0 4px 12px rgb(0 0 0 / 0.18), 0 1px 3px rgb(0 0 0 / 0.12);
  --shadow-fab-hover: 0 6px 18px rgb(0 0 0 / 0.22), 0 2px 4px rgb(0 0 0 / 0.12);
  --shadow-panel: 0 20px 50px rgb(0 0 0 / 0.2), 0 4px 12px rgb(0 0 0 / 0.1);
  --font-sans:
    ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-mono:
    ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  --ease-out-soft: cubic-bezier(0.2, 0.8, 0.2, 1);
}
[data-theme="dark"] {
  --color-ink: #fafaf9;
  --color-muted: #a8a29e;
  --color-surface: #1c1917;
  --color-surface-2: #292524;
  --color-surface-3: #44403c;
  --color-line: #44403c;
  --color-brand-soft: #422006;
}
```

- **Spacing:** Tailwind default 4 px scale, converted to px in the extension.
- **Type scale:** 12 / 13 / 14 (base) / 16 / 18 / 20 px.
- **Focus ring:** `outline: 2px solid #1C1917; outline-offset: 2px; box-shadow: 0 0 0 4px rgb(250 204 21 / .5)` (dark mode: outline `#FAFAF9`).
- **Z-index:** the host element is `2147483647` (max). Inside the shadow root, use these local layers: anchor icons 10, button 20, ring 30, overlay/panels 40, toasts 50, menus/tooltips 60.
- **Motion:** 120 ms for hover, 160 to 200 ms for enter, `--ease-out-soft`. Under `prefers-reduced-motion: reduce`, use opacity transitions only.

### 10.2 Floating button

- **Shape:** a 48x48 circle filled `--color-brand`. A lucide `StickyNote` icon at 24 px, stroke 2, colour `--color-on-brand`. `--shadow-fab`, `cursor: pointer`.
- **Accessibility:** `role="button"`, `aria-label="Website Notes (N notes on this page)"`, `tabindex=0`.
- **States:**

  | State                    | Look                                                                       |
  | ------------------------ | -------------------------------------------------------------------------- |
  | Hover                    | `--color-brand-hover`, `scale(1.05)`, `--shadow-fab-hover`                 |
  | Active (pressed)         | `--color-brand-active`, `scale(.95)`                                       |
  | Dragging                 | `scale(1.08)`, `--shadow-panel`, `cursor: grabbing`, transition off        |
  | Focus-visible            | focus ring                                                                 |
  | Idle (if `fadeWhenIdle`) | `opacity .65` after 3 s without hover; back to 1 on hover or focus, 200 ms |

- **Badge:** when the page has 1 or more matching notes, a badge at top-right (offset -2 px): 18 px min-width, radius full, `#1C1917` background, white 11 px semibold text, a 2 px white border, showing the count ("9+" above 9). Show a small amber 6 px dot at bottom-right if any anchor on the page is orphaned.
- **Position:** `position: fixed`, inset 16 px from the snapped edge, `top = 16 + yRatio * (innerHeight - 48 - 32)`. Recompute on `resize`.
- **Drag:**
  - `pointerdown` (primary button): record the start point, call `setPointerCapture` and `preventDefault()` (to keep the page selection).
  - Movement of 5 px or more starts a drag: close the ring, and the button follows the pointer (centered under it, clamped to the viewport).
  - `pointerup` while dragging: snap to the nearest edge (left if `centerX < innerWidth/2`), clamp `top` to `[16, innerHeight - 64]`, animate 200 ms with `--ease-out-soft`, and persist `{edge, yRatio}` to `wn.buttonPositions[host]` (or to `globalButtonPosition` if `positionScope === "global"`).
  - `pointerup` without a drag, released before the long-press time: a click (open the overlay, section 10.4).
  - "Reset position" in settings removes the per-site entry.

### 10.3 Ring (donut menu)

- **Opening:**
  - Mouse: pointer hovers over the button for 200 ms.
  - Touch or pen: long-press of 450 ms without exceeding the 5 px drag threshold. Releasing after a long-press does not count as a click.
  - Keyboard: ArrowLeft, ArrowRight, ArrowUp or ArrowDown while the button is focused.
  - Never while dragging or while the overlay is open.
- **Closing:**
  - the pointer leaves the union of button and ring for 300 ms;
  - Esc;
  - a click outside;
  - activating a segment.
- **Geometry** (`ring-geometry.ts`, pure and tested):
  - Center = button center. Inner radius `r0 = 32`, outer radius `r1 = 80`. Icon radius `ri = 56`.
  - 3 segments, 52 degrees each, with 4-degree gaps. Total arc = 164 degrees.
  - Facing angle (SVG degrees, 0 = right, 90 = down): 180 when the button is on the right edge, 0 on the left edge.
  - Near the top (center y < r1 + 16): facing = 135 (right edge) or 45 (left edge).
  - Near the bottom (center y > innerHeight - r1 - 16): facing = 225 (right) or 315 (left).
  - `start = facing - 82`. Segment i spans `[start + i*56, start + i*56 + 52]`.
  - Label assignment: sort the three segments by `sin(centerAngle)` ascending (top-most first) and assign, in order:
    1. **Site note**: lucide `Globe`, tooltip "New site-wide note (example.com)", creates a note with mode `domain` and key `n.host`.
    2. **All notes**: lucide `NotebookText`, tooltip "All notes", opens AllNotesPanel.
    3. **Settings**: lucide `Settings`, tooltip "Settings", opens SettingsPanel.
  - Annular sector path:

    ```
    p(r,a) = [cx + r*cos(a*PI/180), cy + r*sin(a*PI/180)]
    d = M p(r1,a0) A r1 r1 0 0 1 p(r1,a1) L p(r0,a1) A r0 r0 0 0 0 p(r0,a0) Z
    ```
  - The SVG is 176x176, centered on the button, with `pointer-events: none` on the SVG and `pointer-events: auto` on the paths.
- **Segment style:**
  - Rest: fill `--color-surface`, 1 px stroke `--color-line`, `drop-shadow(0 4px 10px rgb(0 0 0 / .15))`, icon 20 px in `--color-ink`.
  - Hover or keyboard focus: fill `--color-brand`, icon `--color-on-brand`.
  - Active: fill `--color-brand-active`.
- **Tooltip:** a pill (`--color-ink` background, `--color-surface` text, 12 px, padding 4x8, radius full) at polar `(r1 + 10, centerAngle)`, aligned to whichever side faces away from the ring.
- **Animation:** the ring scales from .7 to 1 with opacity 0 to 1 over 160 ms (transform-origin = button center). Segments are staggered by 30 ms.
- **Keyboard:** the arrow keys cycle focus across the segments in top-to-bottom order. Enter or Space activates.

### 10.4 Note overlay

- **Behaviour on button click:**
  - If there is a stored selection, open a new note anchored to it.
  - Otherwise, if the page has matching notes, open the most specific one.
  - Otherwise, open a new note (mode `defaultMatchMode`).
- **Container:** a docked panel on the side of the button's edge. The button is hidden while the overlay is open.
  - `top: 12px; bottom: 12px; width: min(420px, 100vw - 24px)`, 12 px from the edge, radius `--radius-lg`, background `--color-surface`, 1 px border `--color-line`, `--shadow-panel`.
  - Enter animation: slide 16 px plus fade, 180 ms.
  - Non-modal: the page stays interactive.
- **Layout, top to bottom:**
  1. **Header** (padding 12 16, bottom border):
     - Row 1: a 10 px yellow dot, the title "Note" or the derived title (semibold 15 px, truncated), the page-notes switcher (a ghost button "2 on this page" with a chevron, opening a menu that lists matching notes with mode chip, title and amber dot if orphaned, plus "+ New note"), and a close `X` IconButton.
     - Row 2: the match mode `Select` (labels: "This exact URL" = exact, "URL without query" = ignoreQuery, "Path and below" = pathPrefix, "Whole site" = domain, "Custom pattern" = wildcard), then the key `input` (monospace 12 px, flex 1).
       - Changing the mode regenerates the key from the current URL with `buildKey`.
       - Editing the key runs `normalizeKeyInput` on blur.
       - Below the input a status line in 12 px: green "Matches this page" or amber "Does not match this page (note will be hidden here)" from `matches()`, or a red validation error.
  2. **AnchorQuote** (only if anchored): a left 3 px yellow border, `--color-surface-2` background, the quote in italic 13 px clamped to 3 lines, a status chip ("Attached" green / "Searching..." muted / "Text not found" amber), and actions "Jump to text", "Re-attach to selection", "Remove anchor" (small ghost buttons).
  3. **Toolbar** (height 36, `--color-surface-2`, bottom border): IconButtons 28 px for Bold (`Bold`), Italic (`Italic`), Heading (`Heading2`), Bulleted list (`List`), Checklist (`ListChecks`), Link (`Link`), Code (`Code`), Quote (`Quote`). Then a spacer and a segmented control "Write | Preview". Every button has a tooltip with its shortcut.
  4. **Editor area** (flex 1, scrolls):
     - Write mode: a textarea filling the area, 14 px, line-height 1.6, padding 16, placeholder "Write a note... Markdown supported", sans font.
     - Preview mode: `MarkdownView` with `.wn-prose`. Clicking a task checkbox toggles the n-th `- [ ]` / `- [x]` in the source and saves.
  5. **Tags row:** chips with an inline input ("Add tag", Enter or comma to add, Backspace on empty removes the last).
  6. **Footer** (padding 12 16, top border, `--color-surface-2`):
     - Row A:
       - Toggle "To-do", and when it is on, a checkbox "Done".
       - Reminder button (lucide `Bell`; shows the date when set). It opens a popover with presets "In 1 hour", "This evening 18:00", "Tomorrow 09:00", "Next Monday 09:00", a `datetime-local` input, and "Clear".
       - Expiry select (lucide `Timer`): "Never", "1 day", "1 week", "1 month", "3 months", "Custom date..." (date input; expires at local 23:59). When expired, a red chip "Expired - will be removed in N days".
     - Row B:
       - Delete (ghost, danger text; click turns into an inline confirm "Delete note? Yes / Cancel").
       - The save status in muted 12 px ("Saving...", "Saved just now", "Offline - will sync later", "Sync error").
       - Primary "Done" button (yellow `--color-brand`, `--color-on-brand` text, radius md, height 32, hover and active colours as for the button).
- **Saving:**
  - Autosave 800 ms after the last change, once the body is non-empty or the note already exists.
  - "Done" or Ctrl/Cmd+Enter flushes the save and closes the overlay.
  - A new empty note is discarded on close.
  - Draft safety: while unsaved changes are pending, the close and Esc actions flush the save first.

**Toolbar transforms** (`packages/shared/src/editor.ts`, used by the extension and the reader). Each transform is pure: `(text, selStart, selEnd) => {text, selStart, selEnd}`.

| Action               | Behaviour                                                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| bold                 | Wrap with `**`. Toggle off if already wrapped. With an empty selection, insert `**bold text**` and select the placeholder.             |
| italic               | Same rules with `_` (placeholder "italic text").                                                                                       |
| heading              | On the current line cycle: no prefix, then `## `, then `### `, then no prefix.                                                         |
| list                 | Toggle `- ` on every selected line.                                                                                                    |
| checklist            | Toggle `- [ ] ` on every selected line (also converts `- ` lines).                                                                     |
| link                 | If the selection looks like a URL: `[link text](sel)` with "link text" selected. Otherwise `[sel](https://)` with `https://` selected. |
| code                 | Multi-line selection: a fenced block with three backticks before and after. Otherwise wrap in single backticks.                        |
| quote                | Toggle `> ` on every selected line.                                                                                                    |
| Enter on a list line | Continue the marker (`- `, `- [ ] `, `n. ` incremented). Enter on an empty item removes the marker.                                    |

Apply the result with `document.execCommand("insertText")` over the affected range, which keeps the native undo stack. Fall back to `setRangeText` plus an `input` event.

### 10.5 All notes panel

- **Container:** a centered modal, `width: min(920px, 100vw - 32px)`, `height: min(80vh, 760px)`, radius lg, `--shadow-panel`, with a backdrop of `rgb(0 0 0 / .25)`. Click on the backdrop or Esc closes it.
- **Header:** title "All notes", a search input (autofocus), a "This site" toggle that sets `domain = current host` and `includeSubdomains`, and a close button.
- **Body:** two columns.
  - Left, 220 px: `NoteFilters`, the same controls as the reader sidebar, compact. Data comes from `notes.domains` and `notes.tags`.
  - Right: the result list (`NoteListItem`: title, domain, mode chip, snippet, badges, time) with "Load more" (page size 50).
- **Item click:** open the note in the overlay on this page (editable even if it does not match; the match status line explains it). An "Open page" icon calls `ui.openUrl` (opens `note.url` in a new tab with pendingOpen).
- **Footer:** "N notes - Last synced 3 min ago" and a "Sync now" link.

### 10.6 Settings (in-page panel, 520 px modal, and the options page)

`SettingsForm` sections:

1. **Account:**
   - "Your user ID", a monospace read-only field (masked until "Show" is clicked), with Copy and Show buttons.
   - Helper text: "Use this ID in other browsers and in the reader. There is no recovery: keep it safe."
   - "Use a different ID..." expands into: a GUID input, a "Generate new ID" button, radio options "Merge my local notes into this ID" (default) and "Discard local notes on this device", and a confirm button. This calls `account.switch`.
2. **Sync:**
   - Server URL input (placeholder `http://notes.vpn:5080`, validated as http(s)) with a "Test connection" button. The result line reads "Connected - 23 ms - server 0.2.0 - ID known" (or "ID new on server"), or a red error.
   - Toggle "Sync enabled".
   - Interval select: 1 / 5 / 15 / 30 / 60 minutes.
   - "Sync now" button.
   - Status line: "Last synced 2 min ago - 3 pending - 0 rejected", or the error in red.
3. **Button:** "Remember position per site" (perSite) or "Same position everywhere" (global); "Reset position on this site"; "Hide button on this site" (in-page only, edits `disabledHosts`; the action click still opens the overlay there); "Fade when idle".
4. **Notes:** "Default match for new notes" (select); "Auto-remove expired notes after 7 days"; "Show reminder notifications on this device".
5. **Data:** "Export notes (JSON)" (downloads `website-notes-YYYY-MM-DD.json` via a blob link from the options page; the in-page panel links to the options page); "Import notes (JSON)"; danger zone "Delete all local notes" (confirm by typing DELETE; this creates tombstones for every note, which then sync).
6. **About:** version, keyboard shortcuts list, and a "Change shortcuts" button that opens `chrome://extensions/shortcuts` via `chrome.tabs.create` from the options page.

**Onboarding** (options page with `?onboarding=1`): a banner "Welcome! Your notes work offline right away. To sync, enter your server URL." with the Sync section focused.

### 10.7 Keyboard shortcuts

| Shortcut                 | Scope           | Action                                                         |
| ------------------------ | --------------- | -------------------------------------------------------------- |
| Alt+N                    | browser command | New note (anchored if text is selected)                        |
| Alt+Shift+N              | browser command | All notes panel                                                |
| Esc                      | in-page         | Close the top-most layer (menu, popover, ring, panel, overlay) |
| Ctrl/Cmd+Enter           | overlay         | Save and close                                                 |
| Ctrl/Cmd+B / I / K       | editor          | Bold / italic / link                                           |
| Ctrl/Cmd+Shift+7 / 8 / 9 | editor          | Bulleted list / checklist / quote                              |
| Ctrl/Cmd+E               | editor          | Inline code                                                    |
| Alt+P                    | overlay         | Toggle Write/Preview                                           |
| Arrow keys, Enter        | focused button  | Open the ring, move through segments, activate                 |

---

## 11. Docker

### 11.1 docker-compose.yml (complete)

```yaml
name: website-notes

services:
  postgres:
    image: postgres:18-alpine
    environment:
      POSTGRES_DB: ${POSTGRES_DB:-website_notes}
      POSTGRES_USER: ${POSTGRES_USER:-notes}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}
    volumes:
      - pgdata:/var/lib/postgresql # PG18 image layout (PGDATA=/var/lib/postgresql/18/docker)
    ports:
      - "${POSTGRES_BIND:-127.0.0.1}:${POSTGRES_PORT:-5432}:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 20
    restart: unless-stopped

  migrator:
    build:
      context: ./apps/api
      dockerfile: Dockerfile
      target: migrator
    environment:
      ConnectionStrings__Notes: "Host=postgres;Port=5432;Database=${POSTGRES_DB:-website_notes};Username=${POSTGRES_USER:-notes};Password=${POSTGRES_PASSWORD}"
    depends_on:
      postgres:
        condition: service_healthy
    restart: "no"

  api:
    build:
      context: ./apps/api
      dockerfile: Dockerfile
      target: api
    environment:
      ASPNETCORE_ENVIRONMENT: Production
      ConnectionStrings__Notes: "Host=postgres;Port=5432;Database=${POSTGRES_DB:-website_notes};Username=${POSTGRES_USER:-notes};Password=${POSTGRES_PASSWORD}"
      Api__EnableSwagger: ${ENABLE_SWAGGER:-false}
      Cors__AllowedOrigins: ${CORS_ALLOWED_ORIGINS:-}
      Cleanup__IntervalMinutes: ${CLEANUP_INTERVAL_MINUTES:-60}
      Cleanup__ExpiryGraceDays: ${EXPIRY_GRACE_DAYS:-7}
      Cleanup__TombstoneRetentionDays: ${TOMBSTONE_RETENTION_DAYS:-90}
    depends_on:
      postgres:
        condition: service_healthy
      migrator:
        condition: service_completed_successfully
    ports:
      - "${API_PORT:-5080}:8080"
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:8080/api/health >/dev/null || exit 1"]
      interval: 10s
      timeout: 3s
      retries: 10
      start_period: 10s
    restart: unless-stopped

  reader:
    build:
      context: .
      dockerfile: apps/reader/Dockerfile
    environment:
      API_UPSTREAM: http://api:8080
    depends_on:
      api:
        condition: service_healthy
    ports:
      - "${READER_PORT:-5081}:8080"
    restart: unless-stopped

  extension:
    build:
      context: .
      dockerfile: apps/extension/Dockerfile
      target: artifact
      args:
        TARGET: chrome
    volumes:
      - ./dist/extension:/out
    restart: "no"

  extension-watch:
    profiles: ["dev"]
    build:
      context: .
      dockerfile: apps/extension/Dockerfile
      target: deps
    working_dir: /repo/apps/extension
    command: ["bun", "run", "build:watch"]
    environment:
      OUT_DIR: /out
      VITE_WATCH_POLL: "1"
      TARGET: chrome
    volumes:
      - ./:/repo
      - /repo/node_modules
      - ./dist/extension:/out

volumes:
  pgdata:
```

Usage:

- `docker compose up -d --build`: starts everything and drops the extension into `./dist/extension`.
- `docker compose run --rm extension`: rebuilds only the extension.
- `docker compose --profile dev up extension-watch`: rebuilds the extension on change. Then reload it in `chrome://extensions`.

### 11.2 apps/api/Dockerfile

```dockerfile
# syntax=docker/dockerfile:1.7
FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /src
COPY Directory.Build.props Directory.Packages.props WebsiteNotes.slnx ./
COPY src/WebsiteNotes.Api/WebsiteNotes.Api.csproj src/WebsiteNotes.Api/
COPY src/WebsiteNotes.Migrations/WebsiteNotes.Migrations.csproj src/WebsiteNotes.Migrations/
RUN dotnet restore src/WebsiteNotes.Api/WebsiteNotes.Api.csproj \
 && dotnet restore src/WebsiteNotes.Migrations/WebsiteNotes.Migrations.csproj
COPY src ./src
RUN dotnet publish src/WebsiteNotes.Api -c Release -o /out/api --no-restore /p:UseAppHost=false \
 && dotnet publish src/WebsiteNotes.Migrations -c Release -o /out/migrator --no-restore /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/runtime:11.0-alpine AS migrator
WORKDIR /app
COPY --from=build /out/migrator .
USER $APP_UID
ENTRYPOINT ["dotnet", "WebsiteNotes.Migrations.dll"]

FROM mcr.microsoft.com/dotnet/aspnet:11.0-alpine AS api
WORKDIR /app
COPY --from=build /out/api .
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "WebsiteNotes.Api.dll"]
```
`apps/api/.dockerignore`: `**/bin`, `**/obj`, `tests`.

### 11.3 apps/extension/Dockerfile (context = repo root)

```dockerfile
FROM oven/bun:1.4 AS deps
WORKDIR /repo
COPY package.json bun.lock bunfig.toml tsconfig.base.json biome.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/extension/package.json apps/extension/
COPY apps/reader/package.json apps/reader/
RUN bun install --frozen-lockfile

FROM deps AS build
ARG TARGET=chrome
ENV TARGET=$TARGET
COPY packages/shared packages/shared
COPY apps/extension apps/extension
WORKDIR /repo/apps/extension
RUN bun run typecheck && bun run build      # outputs /repo/apps/extension/dist

FROM busybox:1.37 AS artifact
COPY --from=build /repo/apps/extension/dist /dist
CMD ["sh", "-c", "rm -rf /out/* /out/.[!.]* 2>/dev/null; cp -r /dist/. /out/ && echo 'Extension written to ./dist/extension'"]
```
Extension `package.json` scripts:

```json
{
  "dev": "bun --bun vite build --watch --mode development",
  "build": "bun --bun vite build",
  "build:watch": "bun --bun vite build --watch --mode development",
  "build:firefox": "TARGET=firefox bun --bun vite build",
  "typecheck": "tsc -p tsconfig.json",
  "test": "bun test"
}
```
`vite.config.ts`:

- `build.outDir = process.env.OUT_DIR ?? "dist"` (`dist-firefox` when `TARGET=firefox`), `emptyOutDir: true`, `sourcemap: mode === "development"`, `target: "chrome120"`.
- When `VITE_WATCH_POLL=1`: `build.watch = { chokidar: { usePolling: true, interval: 300 } }`. Verify that the Vite 8 / Rolldown watcher honours this option. If not, document "run `bun run build:watch` on the host" as the dev path, because Windows bind mounts do not deliver inotify events.

### 11.4 apps/reader/Dockerfile (context = repo root)

```dockerfile
FROM oven/bun:1.4 AS deps
WORKDIR /repo
COPY package.json bun.lock bunfig.toml tsconfig.base.json biome.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/extension/package.json apps/extension/
COPY apps/reader/package.json apps/reader/
RUN bun install --frozen-lockfile

FROM deps AS build
COPY packages/shared packages/shared
COPY apps/reader apps/reader
WORKDIR /repo/apps/reader
RUN bun run typecheck && bun run build

FROM nginxinc/nginx-unprivileged:stable-alpine AS runtime
COPY apps/reader/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /repo/apps/reader/dist /usr/share/nginx/html
EXPOSE 8080
```
`apps/reader/nginx/default.conf.template`:

```nginx
server {
  listen 8080;
  server_name _;
  root /usr/share/nginx/html;
  client_max_body_size 10m;

  location /api/ {
    proxy_pass ${API_UPSTREAM};
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 30s;
  }
  location /assets/ { expires 1y; add_header Cache-Control "public, immutable"; try_files $uri =404; }
  location / { add_header Cache-Control "no-cache"; try_files $uri /index.html; }
}
```
Note: `proxy_pass ${API_UPSTREAM};` has no trailing path, so `/api/...` is forwarded unchanged.

Root `.dockerignore`: `**/node_modules`, `**/dist`, `dist`, `.git`, `apps/api/**/bin`, `apps/api/**/obj`, `.env`.

### 11.5 .env.example

```
POSTGRES_DB=website_notes
POSTGRES_USER=notes
POSTGRES_PASSWORD=change-me
# 127.0.0.1 keeps Postgres local to the docker host; set 0.0.0.0 to reach it over the VPN
POSTGRES_BIND=127.0.0.1
POSTGRES_PORT=5432
API_PORT=5080
READER_PORT=5081
# extra allowed browser origins (comma separated); extension origins are always allowed; "*" allows all
CORS_ALLOWED_ORIGINS=
ENABLE_SWAGGER=false
CLEANUP_INTERVAL_MINUTES=60
EXPIRY_GRACE_DAYS=7
TOMBSTONE_RETENTION_DAYS=90
```

### 11.6 Ports summary

| Service           | Port mapping                | Purpose                                                              |
| ----------------- | --------------------------- | -------------------------------------------------------------------- |
| api               | host 5080 to container 8080 | Extension sync target, Swagger in dev                                |
| reader            | host 5081 to container 8080 | Reader app; also proxies `/api`, so the extension may use 5081 too   |
| postgres          | 127.0.0.1:5432              | For psql recovery of user IDs: `SELECT id, last_seen_at FROM users;` |
| reader dev server | 5173 (local `bun run dev`)  | Proxies to localhost:5080                                            |

---

## 12. Versions and risks

Pin exact versions in `package.json` and `Directory.Packages.props`. Before the first commit, run `bun info <pkg> version` and check nuget.org, then record the results in `docs/DECISIONS.md`.

| Component               | Pin                                                                                                                 | Verify / fallback                                                                                                                                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bun                     | 1.4.x (`oven/bun:1.4`, host 1.4.4)                                                                                  |                                                                                                                                                                                                                                                                                     |
| TypeScript              | `typescript@7.0.2` (`tsc` is the native compiler)                                                                   | Fallback 1: `@typescript/native-preview` (bin `tsgo`). Fallback 2: `typescript@5.9`. Vite transpiles with Oxc, so TS is typecheck-only and switching is risk-free. TS 7 does not support `baseUrl`, `moduleResolution: node10` or ES5 targets; the base config already avoids them. |
| Vite                    | 8.4.2 (Rolldown)                                                                                                    |                                                                                                                                                                                                                                                                                     |
| @vitejs/plugin-react    | 6.3.1                                                                                                               | Its peers include optional `@rolldown/plugin-babel` and `babel-plugin-react-compiler`. Do not enable React Compiler in v1.                                                                                                                                                          |
| Tailwind                | `tailwindcss` 4.3.5, `@tailwindcss/vite` 4.3.5 (reader), `@tailwindcss/postcss` 4.3.5 + `postcss` 8.5.x (extension) |                                                                                                                                                                                                                                                                                     |
| React                   | 19.3.1 + `react-dom` 19.3.1, `@types/react` 19.x                                                                    |                                                                                                                                                                                                                                                                                     |
| Biome                   | 2.6.10                                                                                                              |                                                                                                                                                                                                                                                                                     |
| @crxjs/vite-plugin      | 3.0.0                                                                                                               | Fallback if it breaks with Vite 8: drop CRXJS. Write `manifest.json` by hand in `public/`. Use one Vite build for background + options + offscreen (ES modules), and a second Vite build for the content script in library mode `formats: ["iife"]`, `inlineDynamicImports: true`.  |
| @sqlite.org/sqlite-wasm | 3.55.0-build1                                                                                                       | Check that `installOpfsSAHPoolVfs` works in the offscreen worker (it should: dedicated worker, no SharedArrayBuffer needed). Fallback: `wa-sqlite` with `OPFSCoopSyncVFS`. Last resort: in-memory SQLite exported to IndexedDB on every write.                                      |
| marked / dompurify      | 18.4.1 / 3.5.1                                                                                                      |                                                                                                                                                                                                                                                                                     |
| approx-string-match     | 2.0.3                                                                                                               |                                                                                                                                                                                                                                                                                     |
| zustand                 | 5.x (latest)                                                                                                        |                                                                                                                                                                                                                                                                                     |
| @tanstack/react-query   | 5.108.7                                                                                                             |                                                                                                                                                                                                                                                                                     |
| lucide-react            | 1.90.0                                                                                                              | Check that the icon names used exist (`StickyNote`, `Globe`, `NotebookText`, `Settings`, `Bold`, `Italic`, `Heading2`, `List`, `ListChecks`, `Link`, `Code`, `Quote`, `Bell`, `Timer`). Substitute close equivalents if not.                                                        |
| @types/chrome           | latest (registry shows 0.3.x)                                                                                       |                                                                                                                                                                                                                                                                                     |
| happy-dom registrator   | 21.0.4 (tests)                                                                                                      |                                                                                                                                                                                                                                                                                     |
| @resvg/resvg-js         | latest (dev, icon generation only)                                                                                  |                                                                                                                                                                                                                                                                                     |
| .NET                    | SDK 11.0.100, images `sdk:11.0`, `aspnet:11.0-alpine`, `runtime:11.0-alpine`                                        |                                                                                                                                                                                                                                                                                     |
| FastEndpoints           | 9.0.0                                                                                                               | The Send API is `await Send.OkAsync(...)` / `Send.ResponseAsync(obj, 410)` in recent versions. Check the 9.x docs and the `[FromHeader]` binding.                                                                                                                                   |
| Npgsql                  | 11.0.0                                                                                                              |                                                                                                                                                                                                                                                                                     |
| Dapper                  | registry showed 2.1.100                                                                                             | The number looks unusual; confirm on nuget.org. Any 2.1.x stable works.                                                                                                                                                                                                             |
| dbup-postgresql         | 7.0.1                                                                                                               |                                                                                                                                                                                                                                                                                     |
| Postgres                | `postgres:18-alpine`                                                                                                | The volume mount is `/var/lib/postgresql` (PG18 change).                                                                                                                                                                                                                            |
| nginx                   | `nginxinc/nginx-unprivileged:stable-alpine`                                                                         |                                                                                                                                                                                                                                                                                     |

Known risks:

1. **Tailwind v4 inside a shadow root.** `@property` rules are ignored inside a shadow root, which breaks shadows, rings and transforms. Mitigation: inject them into the document (section 6.9). Page rem sizing is handled by the px conversion.
2. **Offscreen document lifetime.** Chrome can close it. Every DB call goes through `ensureOffscreen()`, and the worker reopens the DB on start. Only one worker instance may hold the sahpool; never create the worker from two contexts.
3. **SW termination mid-sync.** It is safe: each batch is idempotent, and the cursor is advanced in the same DB transaction as the applied rows.
4. **Local Network Access** (Chrome 142+ restrictions on requests to private IPs). Requests come from the extension service worker, which has `host_permissions <all_urls>`, and are expected to be allowed. Verify against a VPN IP. If they are blocked, the documented workaround is serving the API under a hostname, or granting the permission prompt. The reader is same-origin, so it is not affected.
5. **Clock skew affects LWW.** Mitigations: server clamping (5 min into the future), version and deviceId tie-breaks, and a monotonic local `updatedAt`.
6. **Pages with strict CSP.** Content scripts and adopted stylesheets are not subject to the page's CSP, but `<style>` injection into the document (for the highlight style) can be blocked by `style-src`. Fallback: add the `::highlight` rules to the document via `adoptedStyleSheets` (preferred, and not subject to CSP). Use `adoptedStyleSheets` first.
7. **Firefox:** no offscreen API (handled by the DbHost), no notification buttons, Custom Highlight API since 140. Firefox ships in milestone B6, not v1-critical.
8. **Windows bind-mount file watching:** see section 11.3.

---

## 13. Implementation milestones (parallel workstreams)

**Shared contracts (the source of truth):** sections 3.1, 4, 7 and 8.4 of this document. They are implemented in `packages/shared/src/{types,api,match,constants,markdown}.ts` and mirrored by `NoteDto` in C#. Any contract change must update this document first and land as a separate commit.

### S0 - Foundation (do first; one person, about half a day)

1. Root files: `package.json` (workspaces), `bunfig.toml`, `tsconfig.base.json`, `biome.json`, `.gitignore`, `.gitattributes`, `.dockerignore`, `.env.example`, `README.md`, and `docker-compose.yml` exactly as in section 11.1.
2. `packages/shared`: types, constants, `match.ts` with all section 4.4 tests passing, `markdown.ts` (`renderMarkdown` with marked `{gfm: true, breaks: true}` and DOMPurify, adding `target=_blank rel="noopener noreferrer"` to links via a DOMPurify `afterSanitizeAttributes` hook; `deriveTitle`; `toPlainSnippet`) with tests, `tokens.css`, `markdown.css`, `api.ts` (routes plus DTO and response types for push, pull, list, me, domains, tags, health).
3. Done when `bun test` and `bun run typecheck` pass.

### A - Backend (parallel after S0, or immediately, since it depends only on this document)

1. Solution scaffold, central packages, Dockerfile (both targets).
2. Migrator plus the four SQL scripts. `docker compose up postgres migrator` exits 0.
3. Api skeleton: Program.cs, CORS, problem details, `/api/health`. Compose `api` becomes healthy.
4. `NoteRepository` plus push and pull, with LWW and advisory lock. Tests: round-trip, LWW, rejected, cursor.
5. `/api/me`, `/api/notes` (all filters), `/api/notes/{id}`, `/api/domains`, `/api/tags`. Tests per filter.
6. `CleanupService` plus the 410 cursor-expired path. Tests.
7. Swagger in dev. Done when `docker compose up` is green end to end and curl smoke tests in the README work.

### B - Extension (parallel; it needs S0)

1. Vite + CRXJS + manifest skeleton, icons, Docker artifact build into `./dist/extension`, and load unpacked successfully.
2. DB layer: offscreen + worker + sqlite-wasm sahpool + migrations + repo methods. Verify with a debug message from the options page (create/list).
3. Background: settings defaults, onInstalled flow, the router with the `notes.*` messages, broadcast, badge.
4. Content shell: host, shadow root, style injection (with the `@property` split and rem to px), FloatingButton with drag, snap, persistence and badge; Ring with geometry tests.
5. Overlay: header (mode and key editor with the live match line), editor + toolbar (format.ts tests), preview, footer (todo, reminder, expiry, tags), autosave, delete, page-notes switcher.
6. Anchoring: text index, capture, resolve (tests), highlights, AnchorLayer, orphan UI, MutationObserver, SPA url-watch.
7. All notes panel + local search (FTS) + filters.
8. Settings form (in-page + options page), test connection, account switch, import/export.
9. Sync engine (section 7.4) against a running backend, alarms, "sync now", status UI. Then reminders and notifications, context menus, commands, maintenance alarm.
10. (B6 stretch) Firefox target build and DbHost worker path.

### C - Reader (parallel; it needs S0 types and can mock the API until A5 lands)

1. Vite + Tailwind + react-query scaffold, dev proxy, Dockerfile + nginx template, compose service.
2. GuidGate + user storage + `/api/me` handling.
3. NotesPage layout, FilterSidebar with `filters.ts` (URL sync, tests), NoteList and NoteCard, Pagination.
4. NoteDetail with markdown rendering, responsive drawer/sheet, theme toggle, empty and error states.

### Acceptance checklist (end-to-end, manual)

1. `docker compose up -d --build`. The API health check passes, the reader opens at `:5081`, and `./dist/extension` contains `manifest.json`.
2. Load unpacked. The options page opens with a GUID shown. Set the server URL; "Test connection" reports "ID new on server".
3. On a site: the yellow button appears; drag it to the left edge and reload. It stays on the left on that site only.
4. Hover shows the 3-segment ring; "Site note" creates a domain note visible on all pages of the site.
5. Select text, click the button, write a note. The highlight and icon appear. Reload: the note re-attaches. Change the page text so the quote no longer exists: the note shows "Text not found".
6. In an SPA (for example a GitHub repo), navigate between routes. The notes and the badge update without a reload.
7. Set a reminder 2 minutes ahead. A notification appears, and "Open page" opens the page with the note.
8. "Sync now". In the reader, enter the GUID, filter by domain, by full text and by todo, and the note appears with rendered markdown.
9. In a second Chrome profile, enter the same GUID and server. The notes appear. Edit the note in both profiles while offline, then sync: the later edit wins everywhere.
10. Set an expiry in the past, minus 8 days (devtools clock or direct DB edit), and run maintenance. The note is tombstoned locally and on the server.

### Critical files for implementation

- E:\development\website-notes\packages\shared\src\match.ts (key normalization and matching, shared by all apps)
- E:\development\website-notes\apps\extension\src\background\sync.ts (client sync algorithm)
- E:\development\website-notes\apps\api\src\WebsiteNotes.Api\Data\NoteRepository.cs (LWW upsert, pull, list SQL)
- E:\development\website-notes\apps\extension\src\content\anchoring\resolve.ts (re-anchoring algorithm)
- E:\development\website-notes\docker-compose.yml (service wiring, migrator ordering, extension bind mount)
