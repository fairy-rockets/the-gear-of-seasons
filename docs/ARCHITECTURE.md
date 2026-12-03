# Architecture

The server serves **two sites from one Fastify instance, distinguished by Host header** (`server/src/Config.ts`):

- **omote** (表, `OMOTE_HOST`, default `hexe.net`): the public site — WebGL front-end showing moments arranged on a seasonal gear.
- **ura** (裏, `URA_HOST`, default `ura.hexe.net`): the private admin/editor UI — upload, edit, preview, save, delete moments, and enter the per-media annotations from the editor's preview (see [ura editor and saving](URA.md#ura-editor-and-saving)). There is no auth in the app; access control is expected to happen upstream (reverse proxy).

`server/src/Server.ts` defines all routes and dispatches via `omote`/`ura`/`both`/`each` helpers that 404 on the wrong hostname. This omote/ura split is mirrored everywhere: `server/src/controller/{omote,ura,both}/`, `client/src/{omote,ura}/`, `_assets/{static,templates}/{omote,ura}/`, and webpack entries `omote/main` + `ura/editor` + `ura/moments`.

A moment's URL — the one users see and the one to link to — is `/<YYYY>/<MM>/<DD>/<HH:mm:ss>/` (e.g. `https://hexe.net/2016/11/25/05:58:19/`): omote shows it on the gear (`MomentController`), ura opens it in the editor. `/moment/<YYYY>/<MM>/<DD>/<HH:mm:ss>/` is not a page but the body fragment the gear fetches (`client/src/omote/World.ts`). Media is served from `/entity/<id>` (the original as uploaded; for a video kept outside the server, such as on YouTube, a 302 redirect to its page there), `/entity/<id>/medium` (images only) and `/entity/<id>/icon`; which of them each fml block displays or links to is described on its type in `server/src/lib/fml.ts`.

Server layering (entry: `server/src/cmd/main.ts`, listens on port 3000):

- **Repo** (`repo/`): PostgreSQL access via `pg` (node-postgres), with a `pg.Pool` of up to 10 connections and NodeCache. See "Database" below for tables and transaction boundaries.
- **Storage** (`storage/`): content-addressed file store under `_storage/` — three kinds (`original`, `medium`, `icon`), files sharded by md5 as `ab/cd/ef/rest-of-hash`.
- **Shelf** (`shelf/`): domain layer combining Repo + Storage; handles uploads (probes media, generates medium/icon derivatives via ffmpeg/ImageMagick), videos kept outside the server, such as on YouTube (see [External videos](MEDIA.md#external-videos)) and moment CRUD.
- **fml** (`lib/fml.ts`): custom markup language for moment bodies (text/image/video/audio/markdown blocks), rendered to HTML by `renderer/MomentRenderer.ts`.
- **protocol** (`lib/protocol.ts`): shared server↔client types; the client imports it via symlink `client/src/protocol.ts`.

## Database

`Repo.transaction` runs its callback's queries on one connection between `BEGIN` and `COMMIT`. Use the repo passed to the callback: queries made through the outer repo use other connections, outside the transaction.

The schema is defined by the Flyway migrations `db/flyway_data/sql/V*__*.sql`:

| Table | Contents |
| --- | --- |
| `moments` | Keyed by timestamp; `subject_month_day` (optional `MM-DD` for gear placement); title, author and body text; `status` (draft/published); curation fields `tier` (`favorite`: the author is pleased with it, `normal`, `rough`) and `series`; `intent` (the aim of the work, an interpretation or a look back; NULL means not entered), which only ura and the curation export/import handle and omote never shows. |
| `entities` | Media keyed by md5 hash; image/video/audio type and medium/icon derivative ids. `location` is `internal` (the original is in `_storage/original`) or `external` (kept outside the server, e.g. a video on YouTube; only videos can be external); it has no default, so every INSERT sets it. `mime_type` is the type of the original, so it is non-NULL exactly for internal entities. `external_ref` (jsonb) is non-NULL exactly for external entities and holds what that platform needs to point at it, at least `platform` (YouTube: `{"platform": "youtube", "id": "<11-character video ID>"}`); the app validates the rest per platform. For external videos `width`/`height` are the embed size, used only as the aspect ratio. |
| `entity_annotations` | One row per entity: the per-media curation fields. `methods` (how it was made: an unordered set of the ENUM `annotation_method` — `draw`, `capture`, `render`, `generate`, `compose` — kept non-empty, without duplicates and in that order), `materials` (the materials used, a free `text[]`, only when `methods` includes `draw`), `subject` (what the work is of), alt, description, tags, palette, characters, `note` (a remark) and `human_verified` (a person entered and checked every field the entity type has, whether or not it started from an automatic draft). Images and videos, including external ones, have every field; audio has all but `materials`, `palette` and `characters`. NULL means "not entered". |

## Gear selection (omote)

`GET /moments/random` takes published moments with icons and groups them into 24 equal angular sectors, using each moment's position within its own year as its angle when `subject_month_day` is NULL. A specified month and day uses its position in a fixed 366-day year and appears as a month and day in the gear tooltip. The moment's timestamp supplies its URL, detail page date and chronological order. It picks one moment per non-empty sector per round, up to six rounds (144 moments). Within a round, it prefers candidates at least half a sector away from moments already picked in that round, including across the year boundary. The optional `size` query parameter lowers the total limit.
