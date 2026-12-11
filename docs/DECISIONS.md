# Decisions and verification log

## S0 - Foundation (2026-12-11)

### Versions verified

Verified from the registries on 2026-12-11 (see scratchpad `versions.md`); pinned exactly:
bun 1.4.4 (host), typescript 7.0.2, @biomejs/biome 2.6.10, marked 18.4.1, dompurify 3.5.1,
@happy-dom/global-registrator 21.0.4 (shared devDependency), @types/bun 1.4.5 (shared devDependency, `bun info` latest).
Docker images: postgres:18-alpine, oven/bun:1.4, nginx 1.29-alpine verified available; `caddy:2-alpine` is not
(irrelevant here, the reader uses nginx-unprivileged).

### Deviations

- `bunfig.toml` has an extra `[test] preload = ["./packages/shared/test-setup.ts"]` that registers happy-dom
  globals, because DOMPurify needs a `window` when it is imported (markdown tests run under `bun test`).
  Extension anchoring tests (happy-dom) will therefore have `window`/`document` globals as well.
- `.editorconfig` added (listed in section 2 layout, not in the S0 list).
- `biome.json` sets `css.parser.tailwindDirectives = true` so `@theme` parses. `nursery.useSortedClasses` was not enabled (see below).
- `packages/shared/src/styles/tokens.css` follows DESIGN.md section 10.1 with a `TODO: sync with docs/UI.md` comment
  because docs/UI.md did not exist yet.
- `api.ts` additionally exports header names, limits, `MATCH_MODES`, `ProblemDetails`; `NoteDto` is an alias of `Note`.
- `format.ts` (spec only says "relative time, date presets") provides: `formatRelativeTime`, `formatDate`, `formatDateTime`,
  `reminderPresets` (section 10.4 presets), `expiryPresets`, `dateRangePreset`, datetime-local converters, `isExpired`.
- `bun.lock`: the root `workspaces` lists `apps/extension` and `apps/reader`, which other workstreams create.
  `bun install` fails until those folders (with a package.json) exist.

## Backend

- Versions (verified on NuGet 2026-12-11): FastEndpoints / .Swagger / .Testing 9.0.0 (stable; 9.1.0-beta.8 exists), Dapper 2.1.100, Npgsql 11.0.0,
  dbup-postgresql 7.0.1, xunit.v3 4.0.4, Testcontainers.PostgreSql 4.17.0, Microsoft.AspNetCore.Mvc.Testing 11.0.1.
- `Npgsql.DependencyInjection` has no 11.x release (latest 10.0.4), so it is not used; Program.cs registers `NpgsqlDataSource.Create(...)` as a singleton.
- `apps/api/global.json` opts `dotnet test` into Microsoft.Testing.Platform (required by xunit.v3 on the .NET 10+ SDK); run `dotnet test --solution WebsiteNotes.slnx`.
- Test project sets `NoWarn xUnit1051` (TreatWarningsAsErrors would otherwise force `TestContext.Current.CancellationToken` everywhere).
- `Migrator` is a public static class inside `WebsiteNotes.Migrations/Program.cs` so tests run the exact migration logic in-process.
- `CleanupOptions.InitialDelaySeconds` (default 60 = the spec's "1 minute") added so tests can keep the hosted loop idle; `CleanupService.RunOnceAsync` is public for tests.
- Cursor-expired 410 body is written directly (`application/problem+json`: type, title "cursor_expired", status, purgedThroughSeq).
- Push: per-note validation runs before the transaction; only valid notes are upserted (one transaction, advisory lock). Result order matches request order.
- Not-found responses (`/api/me`, `/api/notes/{id}`) use FastEndpoints problem details with an `errors` entry.
- `ListNotesRequest.From/To` bind as `DateTime?` (ISO strings); `deleted=include` adds no predicate.

### Follow-up (S0 completion)

- Markdown tests: happy-dom's NodeIterator stops after the first removed node, so DOMPurify does not sanitize correctly under it.
  `markdown.ts` exports `setMarkdownPurifier()`; `markdown.test.ts` injects DOMPurify bound to a jsdom window.
  Dev deps `jsdom` 26.1.0 + `@types/jsdom` 21.1.7 (jsdom 31 fails under Bun: undici `decompress` missing).
  Therefore the `[test] preload` in `bunfig.toml`, `test-setup.ts` and the happy-dom dev dependency from the first pass were removed.
- Root `workspaces` is `["packages/shared", "apps/*"]` (glob) so `bun install` passes before apps/extension and apps/reader exist.
  Regenerate `bun.lock` after those apps are added (Docker builds use `--frozen-lockfile`).
- `biome.json`: `linter.rules.preset = "recommended"` (the `recommended` flag is deprecated in 2.6), and `design/` is excluded (mockups).
- `tokens.css` now mirrors docs/UI.md section 2 (`@theme`, `@theme inline`, `--wn-*` light/dark). `markdown.css` uses the `--wn-*` variables.
- Spec inconsistency fixed in a test: wildcard `a.com/*/b/*` has 9 non-`*` chars (specificity 2009), not 8.
- TypeScript 7.0.2 `tsc` works; no fallback needed.

## Review fixes (backend)

- Validation rejects NUL in url/domain/matchKey/pageTitle/body/deviceId and NUL (raw or `\u0000`) in anchor JSON; null pageTitle/body are accepted and coalesced to `""` on upsert.
- Each upsert runs inside a SAVEPOINT; a `PostgresException` rolls back only that note and reports it `rejected` (batch continues).
- Pull reads `purged_through_seq` and the rows in one REPEATABLE READ transaction (410 decided inside it).
- Cleanup tombstones use `updated_at = GREATEST(now(), updated_at + 1ms)` so they always win LWW.
- Device tie-break uses `COLLATE "C"` (ordinal, matches JS comparison).
- Domain regex: `*`, bracketed IPv6 (`[::1]`), or `[a-z0-9._-]+`; ports are not part of `domain` (spec: hostname only).
- `page` capped at 100000, OFFSET computed as long. Migration 0005 adds a pg_trgm GIN index on `page_title` (extension from 0001).
- `renderMarkdown` HTML-escapes the source when DOMPurify is unsupported instead of returning unsanitized HTML.

## Reader

- Own container (nginx-unprivileged, host 5081 to container 8080) that proxies `/api` to `API_UPSTREAM` (Dockerfile defaults it to `http://api:8080`); it is not a path on the sync server. Dev: Vite on 5173 proxies `/api` to `localhost:5080`. `docker build` verified, nginx serves the SPA with fallback.
- Layout and breakpoints follow docs/UI.md (3 columns at 1100px and wider with 264/380px, 340px list + pane from 720px, single column below with a back button and a left filter drawer), not the 1024/768 values of DESIGN.md section 9. State stays in query params (`?note=<id>` instead of the `/notes/:id` path UI.md mentions for mobile, because DESIGN.md says "no router").
- Filter sidebar merges UI.md 6.2 and DESIGN.md 9: Domain (checkbox list, one domain at a time because the API takes a single `domain`, plus "Include subdomains"), Address contains, Status (To-do with Any/Open/Done, Has reminder with Any/Upcoming/Past/None), Expiry (Active/Soon/Expired/All), Tags (chips, AND), Date (field + from/to + quick range), Deleted notes.
- Reader default for `expiry` is `active` (UI.md); the API default is `all`. The URL omits `expiry` when it is `active` and writes `expiry=all` explicitly; the API query always sends `expiry` and `pageSize=50`.
- Sort options are limited to what the API supports: updated desc/asc, created desc, reminder soonest, and "Best match" (only while a search is set). UI.md also lists "Domain A to Z", which has no `sort` value in the API or `SortOrder`; omitted.
- Date quick range is an action select (resets after use) because "Custom/Any time" state is derived from the from/to inputs, not stored.
- Text inputs commit to the URL after 300 ms (DESIGN.md), not 150 ms (UI.md).
- Orphaned-anchor message from UI.md is not shown: the orphan flag is local to the extension and not part of the API note.
- Fonts: Instrument Sans is bundled with `@fontsource-variable/instrument-sans` (woff2 emitted into `dist/assets`, no runtime requests to Google).
- Tests: `bun test` covers `filters.ts`, the API client, user/GUID storage and time helpers. No component tests: no DOM test environment is installed (happy-dom was removed in S0).
- Dev mock API: `apps/reader/dev/mock-server.ts` (`bun run mock`, port 5080, sync ID `3f2b9c1e-7a4d-4e21-9b8f-5c0a1d2e3f4a`).
- API contract check: `GET /api/me`, `/api/notes` (query names, enums, `tags` repeated, paging `Paged` shape), `/api/notes/{id}`, `/api/domains`, `/api/tags` match `@wn/shared` (camelCase JSON). No mismatches found.

## Extension

- CRXJS 3.0.0 works with Vite 8.4.2 (Rolldown); no fallback build needed. `vite.config.ts` writes to `../../dist/extension` by default (`OUT_DIR` overrides; the Dockerfile sets it to the build dir). `manifest.config.ts` and the vite plugin options are cast (`as never`) because CRXJS types lag.
- `build.watch` polling: Vite 8/Rolldown ignores the chokidar option; the config uses `watch: { watcher: { usePolling, pollInterval } }` (set by `VITE_WATCH_POLL=1`). Not verified inside a Windows bind mount.
- Tests: `@happy-dom/global-registrator` 21.0.4 is registered per test file (`beforeAll`/`afterAll`) in `anchoring.test.ts`, since the root preload was removed (see S0). Repo/sync tests run the real SQL through `bun:sqlite` (FTS5 works) via `db/bun-sqlite.ts`.
- `apps/extension/biome.json` (nested, extends root) turns off a few noisy a11y/hooks lint rules and excludes `icon.svg`.
- UI.md vs DESIGN.md conflicts (UI.md wins for UI): explicit Save button, Esc discard confirm and per-note drafts in `chrome.storage.session` instead of 800 ms autosave; highlight names `wn-notes`/`wn-notes-active`; ring is a 144 degree fan (not 164); button 52px; extra settings `snapToEdges`, `showNoteCount`, `showAddOnSelection`, `readerUrl` (extension-local `ExtSettings`, shared `Settings` untouched); button position stored as `{edge,xRatio,yRatio}` per site (default) or global; tags editable in the details grid; "Done" checkbox next to To-do.
- A non-collapsed selection (or one less than 5 s old) makes the button click create an anchored note (DESIGN 10.4), before the UI.md 0/1/2+ rule.
- Commands: Alt+Shift+M new note, Alt+Shift+N all notes (UI.md section 8; DESIGN had Alt+N).
- Server URL validation accepts http and https (UI.md requires https except localhost, which would block the plain-http VPN setup of DESIGN).
- `chrome.storage.session.setAccessLevel(TRUSTED_AND_UNTRUSTED_CONTEXTS)` is called in the service worker so content scripts can read `wn.pendingOpen` and drafts.
- "Manage hidden sites" is an inline list, not a sub-view. Settings sheet shows no sent/received counts (SyncState has none). Sync interval select includes "Off" (= `syncEnabled: false`) and 30 minutes.
- Fuzzy anchoring: one-word change test uses a small edit (15% error budget).
- Firefox (B10) not done; the manifest/DbHost have the Firefox branches but they are untested.
- Verified: `docker build --target artifact` and `docker compose run --rm extension` write `./dist/extension`. The compose file needs no change.
- Not verified: loading the built extension in a browser (the built-in browser tools cannot load unpacked extensions), so OPFS sqlite startup, content script UI and sync against a live API are untested at runtime.

## Review fixes (extension/reader)

- Content CSS: all `@import`s now precede `@source` in `src/content/styles.css`; the shadow-root bundle contains `.wn-btn/.wn-cb/.wn-switch/.wn-due`.
- Host element is re-appended only when disconnected (no append loops with other scripts). Key events from our UI are stopped at a window capture listener; a non-composed copy is dispatched inside the shadow tree so our own handlers still work.
- Identity switch: `account.switch` runs inside `withSyncPaused` (waits for the in-flight sync, blocks new ones) and `applyRemote` takes `expectedIdentity`, aborting its transaction if `meta.syncIdentity` differs.
- Push batches are capped at 2 MB serialized (and 200 notes); a 413 halves the batch, a single too-large note is marked rejected locally ("Note is too large to sync"). A failed push no longer skips the pull; the push error is reported in sync status.
- Full resync is persisted in `meta.fullResync` until `deleteMissing` ran. Content refresh uses a rerun flag and discards results whose captured URL differs from the current one.
- Manual "Sync now" breaks a sync lock older than 30 s (automatic: 120 s); otherwise status `busy` is returned (new `SyncStatus` value).
- Privileged messages (`notes.export/import/deleteAll`, `account.switch`) are accepted only from extension pages. Known limit: content-script settings writes go straight to `chrome.storage` and cannot be sender-checked. `ui.openUrl`/`openNotePage` open http(s) only; import validates field types/dates and reports skipped entries; API `NoteValidation` rejects non-http(s) `url`.
- `@property`/highlight adopted sheets are re-added to `document.adoptedStyleSheets` when missing. Reader list shows an error banner when a refetch fails with stale data kept (no component-test harness, so not unit-tested).
