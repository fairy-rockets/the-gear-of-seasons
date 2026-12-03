# Operations

## How to migrate the database

The schema is managed by Flyway (`db/flyway_data/sql/V*__*.sql`).
The `flyway` service in `compose.yml` belongs to the `tool` profile, so `make up` (`docker compose up`) does not run it.
Run the steps below by hand, in the directory holding the `compose.yml` that runs the production stack.

Production's `flyway` service reads the migrations from the checkout of this repository that `7io-org/compose` pulls in as a submodule (`src/the-gear-of-seasons/db/flyway_data/sql`).
So first merge the `7io-org/compose` PR that moves the submodule to a commit containing the new migration, and update the submodule in production; until then, `flyway migrate` finds nothing new to apply.
Do not restart the application yet (see step 3).

1. Back up the database. The user and database name are the `postgres` service's own `POSTGRES_USER` / `POSTGRES_DB`, read inside the container:

   ```sh
   docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > "backup-$(date +%Y%m%d-%H%M%S).sql"
   ```

2. Apply the migrations. `FLYWAY_CONFIG_FILES` selects `flyway.conf`, which points at the `postgres` service:

   ```sh
   docker compose run --rm -e FLYWAY_CONFIG_FILES=/flyway/conf/flyway.conf flyway migrate
   ```

3. Deploy the new application only after the migrations have been applied.
   The application reads the columns the migrations add, so starting it on an older schema breaks every page that reads moments.
   A migration that drops a column the running application still reads is the exception: deploy the application that no longer reads it first, then apply the migration.

## Maintenance commands

Maintenance commands in `server/src/cmd/`: `gc.ts` (ask one by one whether to delete each entity that no moment, including drafts, refers to; for an external video it deletes only the icon; it does not look for storage files that no entity refers to), `sanity-check.ts` (checks only the icon of external videos), `regenerate-cache.ts` (re-probe originals and rebuild medium/icon for every entity, or only for the entity IDs given as arguments; for an external video it asks its platform (now only YouTube) again and replaces only the icon, width/height and duration, keeping the id and timestamp; an entity that fails (a missing original, or an external video that cannot be fetched again: no API key, or deleted or private on YouTube) is reported with its id and reason on stderr and the rest continue, then it prints the number of failures and exits with 1 if any failed; the running server keeps entities cached without expiry, so restart the app container afterwards; the medium/icon files it replaces stay in storage and show up in `list-missing`'s `orphan-*.txt`), `list-missing.ts` (list lost media; external videos have no original and are left out of the original lists; see `tools/README.md`) — run as `node server/dist/cmd/<name>.js` inside the production app container (from `7io-org/compose`'s `the-gear-of-seasons/`, `make gc` / `make sanity-check` wrap the first two).

## Curation export

`export-curation.ts` writes the export studio reads (#49) as a tar to stdout, and nothing else to stdout (messages go to stderr): for every published moment, `<YYYYMMDD-HHMMSS>/hexe.yaml` (the moment's metadata, curation fields, `intent` and, per `[image]`/`[video]`/`[audio]` entity, its type, size and annotation; the `[markdown]` URLs, split into `repo`/`ref`/`path` when they are `https://raw.githubusercontent.com/` URLs or `https://code.ledyba.org/` `/raw/branch/`, `/raw/tag/` or `/raw/commit/` URLs, without a query or `#`) and `<YYYYMMDD-HHMMSS>/hexe.fml` (the body as stored), plus a top-level `index.yaml` listing each moment's `moment` and `title`.

Times are written in JST whatever the server's time zone, and the same database gives the same bytes (fixed key order, sorted entries, fixed tar header times/owners/modes, no generation time, no network access).

Run it in production with `-T`, since a TTY would turn `\n` into `\r\n` and break the tar: `docker compose exec -T the-gear-of-seasons node server/dist/cmd/export-curation.js > export.tar`. The keys, value checks and `moment` format it shares with `import-curation.ts` live in `server/src/shelf/CurationFormat.ts`.

## Curation import

`import-curation.ts` loads studio's curation file (the moment- and entity-level fields of #2 and #80; format in #43) into the database. The database is the source of truth, so it is not part of the regular flow; it is for rewriting many values at once, and nothing else depends on it.

By default it only prints the plan (changes, conflicts, counts) and writes nothing; `--apply` writes it in one transaction. It writes moments through the ura SAVE path, so for each moment it writes, the plan also lists `icon_id` when recomputing it from the body changes it.

Values already in the database that differ from the file are reported as conflicts and left alone unless `--overwrite` is given; database values equal to the defaults (`tier = normal`, `series = []` and `human_verified = false`) count as not entered, so the file's value is written without a conflict.

Pass `-` to read the file from stdin, so it need not be copied into the container: `docker compose exec -T the-gear-of-seasons node server/dist/cmd/import-curation.js - [--apply] [--overwrite] < curation.yaml`.

The plan reads without locking. When applying it, the import locks each moment row it writes while reading and preserving the current `subject_month_day`. Edits in ura can still conflict with the planned curation changes, so avoid editing in ura during an import. For the same reason a plan printed without `--apply` is not guaranteed to match what a later `--apply` writes; check what was written in the `--apply` run's own output. Every SAVE also writes the curation fields as the editor shows them, so saving from a tab opened before the import puts back the `tier`, `series` and `intent` the import changed.

## Tools

`tools/` holds the tooling for finding and restoring lost media, described in `tools/README.md`, plus the screenshot tooling in `tools/preview/` (see [Screenshots](DEVELOPMENT.md#screenshots)), `tools/ga4-admin/` (checks and applies GA4's custom definitions and enhanced measurement through the Admin API; see [Checking and rollout](ANALYTICS.md#checking-and-rollout)) and `tools/sync-from-prod.sh` (see [Development environment](DEVELOPMENT.md#development-environment)). Among the former, `tools/restore.rs/` is a standalone Rust utility for restoring/deduplicating media from backups; it is not part of the build.
