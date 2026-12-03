# Development

## Pre-requirements

- node.js 26 or higher
- ffmpeg
- ImageMagick 7.0 or higher

Or use the development environment in `compose.dev.yml`, which provides all of them in a container; see "Development environment" below.

## Commands

Server and client are separate npm packages, each built independently (on the development machine, run these inside `make dev-shell`; see "Development environment" below — `app-dev` itself already serves on port 3000 there, so `npm run watch` in `server` collides with it):

```sh
(cd server && npm ci && npm run build)  # tsc → dist/
(cd server && npm test)                 # mocha, spec files: src/**/*.spec.ts
(cd server && npm run watch)            # ts-node-dev live server

(cd client && npm ci && npm run build)  # webpack → dist/
(cd client && npm run watch)
```

To run one spec file, pass it to mocha directly: `cd server && npx mocha src/repo/Repo.spec.ts` (`.mocharc.json` wires up ts-node/esm; the `src/**/*.spec.ts` glob lives only in the `test` script). To filter by suite/test title instead: `cd server && npm test -- --grep FML`. `npm test -- <file>` does not narrow the run — the file is appended to the glob, so every spec still runs.

Tests require **ffmpeg** and **ImageMagick 7+** (`magick` binary) on PATH — media probing/conversion shells out to them.

Production database migrations are applied by hand with Flyway; follow [How to migrate the database](OPERATIONS.md#how-to-migrate-the-database), which runs against the production stack. For the development `postgres-dev`, `compose.dev.yml` also defines a `flyway` service (profile `tool`), and `db/flyway_data/conf/flyway.dev.conf` points at `postgres-dev`.

## Development environment

Development happens on the development machine **rinn**, not on production. Build, test and run all happen inside containers from `compose.dev.yml`, so the host needs only Docker, `make`, `ssh` and `rsync` — no node, ffmpeg or ImageMagick. The `app-dev` container is the `tools` stage of the `Dockerfile` (the same node / ffmpeg / ImageMagick 7 as production) with this checkout bind-mounted at `/app`; it runs as the host user, so `node_modules/` and `dist/` in the checkout belong to you.

```sh
make sync-from-prod   # copy production's database and storage into dev-var/ (one way)
make dev-up           # postgres-dev + app-dev: npm ci + build client/server, then serve on 127.0.0.1:8889
make dev-log          # follow the logs
make dev-shell        # bash inside app-dev
make dev-test         # cd server && npm test, inside a fresh app-dev container (npm ci first if package-lock.json is newer)
make dev-down
```

- One development environment per machine: container names and the host ports (`127.0.0.1:5432`, `127.0.0.1:8889`) are fixed, so stop the main checkout's environment (`make dev-down`) before bringing one up in a worktree. `dev-var/` belongs to each checkout, so a fresh worktree needs its own first sync. Before that sync, copy the main checkout's storage into the worktree, so the sync fetches only the difference from production instead of the whole storage: `rsync -a "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/dev-var/storage/" dev-var/storage/`. Copy only `storage/`: `psql/` belongs to the postgres container's user, and the sync rebuilds the database from the dump anyway.
- `app-dev` gets `YOUTUBE_API_KEY` from the checkout's `.env` (not tracked); without it, importing YouTube videos fails and everything else works. A worktree needs its own copy of `.env`.
- `app-dev` sets no `GA_MEASUREMENT_ID`, so the development environment sends nothing to Google Analytics (see [Analytics](ANALYTICS.md)).
- omote is `http://localhost:8889/`, ura is `http://ura.localhost:8889/` (`OMOTE_HOST=localhost`, `URA_HOST=ura.localhost`). From another machine, forward the port first: `ssh -L 8889:127.0.0.1:8889 rinn`.
- `app-dev` builds once at startup; after changing code, `docker compose -f compose.dev.yml restart app-dev` (or rebuild inside `make dev-shell`, then restart).
- `make sync-from-prod` (`tools/sync-from-prod.sh`) reads production over `ssh $(PROD)` (default `nodoca`): it takes a `pg_dump` from the production postgres, and only once the dump is complete drops and recreates the development database from it; then it `rsync -a --delete`s the production storage into `dev-var/storage/`. Against production it only reads — nothing is stopped or written there. Running it again gives the same state.
- **Every sync overwrites the development database.** `postgres-dev` then holds production's data, including drafts, and production's migration version (`flyway_schema_history` comes with the dump); migrations or data you added in development are gone.
- A first sync into an empty `dev-var/storage/` copies the whole storage (about 12G) and takes a while; later runs only transfer the difference. On production rsync runs under `ionice -c3`; to lower the load further, `make sync-from-prod RSYNC_OPTS=--bwlimit=20000`.

## Screenshots

**omote is WebGL — unit tests show you nothing about it. If you change how it looks, take a screenshot.** `tools/preview/` holds the tooling and the traps (`tools/preview/README.md`): `shot.sh` grabs one frame at a given viewport size, `drive.mjs` is a puppeteer template for scenarios that need interaction (device rotation, dragging the gear) without a reload. Both run Chromium in a **Debian** container — alpine's chromium cannot get a WebGL context, and silently produces a screenshot with no gear in it.

Take them on the development machine against the development environment (see "Development environment" above): `make dev-up`, then `tools/preview/shot.sh http://localhost:8889/ out/portrait.png 390x844` (`out/` is gitignored).
