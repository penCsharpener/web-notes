# Website Notes

Local-first browser extension for notes attached to web pages (URL, URL pattern, domain or a text
selection). Notes sync to a self-hosted API; a read-only reader web app shows them in the browser.

- `apps/extension`: Chrome MV3 extension (React, sqlite-wasm)
- `apps/reader`: read-only reader SPA
- `apps/api`: .NET 11 API (FastEndpoints, Dapper, Postgres)
- `packages/shared`: types, URL matching, markdown, design tokens

Full specification: [docs/DESIGN.md](docs/DESIGN.md). UI spec: [docs/UI.md](docs/UI.md).
Decisions and version log: [docs/DECISIONS.md](docs/DECISIONS.md).

## Quick start

```sh
cp .env.example .env        # set POSTGRES_PASSWORD
docker compose up -d --build
```

This starts Postgres, runs migrations, starts the API (http://localhost:5080) and the reader
(http://localhost:5081), and writes the built extension to `./dist/extension`.

Check the API: `curl http://localhost:5080/api/health`

### Load the extension

1. Open `chrome://extensions`, enable Developer mode.
2. Click "Load unpacked" and select `./dist/extension`.
3. Open the extension options, set the server URL (for example `http://localhost:5080`) and use
   "Test connection". Your user ID (a GUID) is shown there; enter it in the reader to see your notes.

Rebuild only the extension: `docker compose run --rm extension`.
Watch mode: `docker compose --profile dev up extension-watch` (on Windows prefer
`bun run build:watch` in `apps/extension`), then reload the extension.

## Development

```sh
bun install
bun test             # unit tests
bun run typecheck    # tsc in every workspace
bun run check        # biome
```

Requires Bun 1.4.x. Postgres is bound to 127.0.0.1 by default (`POSTGRES_BIND`).
