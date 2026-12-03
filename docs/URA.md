# ura

## ura moment list

`/moments/` (`MomentListController`) embeds a summary of every moment, including drafts, as JSON in the page. `Shelf.findMomentListItems` provides the curation fields, the total number of `[image]`/`[video]`/`[audio]` entities, counts per media type, the sets of methods and palettes from media annotations, and counts of unentered or unverified entities using `annotationState`.

`client/src/ura/moments/` filters this data in the browser:

- The メディア buttons toggle independently. A moment must contain every selected type; the URL query represents this as, for example, `media=video,audio`.
- The 制作方法 buttons toggle independently. A moment must contain every selected method across its media annotations. The methods can come from the same entity or different entities, including unverified annotations. The URL query represents this as, for example, `methods=draw,capture`.
- The パレット buttons toggle independently. Each selected palette must occur in a media annotation in the moment, including unverified annotations. The URL query represents this as, for example, `palette=color,monochrome`.
- Search matches the title and body text (text blocks and `[link]` text), not the fml markup.
- Filters are kept in the URL query and localStorage. A URL query takes precedence, so links such as the sidebar's 確認待ち (`?annotation=unverified`) select their own filter.
- A page opened with a query writes localStorage only after its filter is changed there. Returning to `/moments/` therefore restores the previously chosen filter.

## ura editor and saving

The moment SAVE (`Shelf.updateMoment`) writes every moment column, including the curation fields and `intent`. `import-curation` uses this same save path. Annotations are saved separately from the moment.

`intent` is entered in 意図 below the body, a `<details>` that starts closed; its textarea can be resized vertically. An empty field is saved as NULL. `Moment.Save.Request` requires `intent` (`null` when empty), so a request from a page that does not send it fails instead of clearing the value.

Clicking or tabbing to the date field opens the 題材の月日 popover below it. The field accepts a month and day such as `8/15`, including February 29. Clearing it restores automatic gear placement. Esc or moving outside the popover and date field closes it while retaining the input. SAVE requires `subjectMonthDay`, in `MM-DD` form or `null` when empty. Body previews use their own request without the gear date.

The ⬆ button opens a submenu (built by `client/src/ura/editor/Uploader.ts`) with ファイル, which uploads files through `POST /upload` as dragging and dropping does, and a URL field. Enter in the URL field sends `POST /embed` with JSON `{url}`; the server makes the external video entity (see [External videos](MEDIA.md#external-videos)) and, like `/upload`, returns the fml to insert (`[video entity="…"]`) as text/plain. Unsupported URLs and failed fetches return `{statusCode, error, message}` (400, 502, or 503 without an API key), shown as a toast. The submenu closes on a click outside it, on Esc, when focus moves to an element outside it and the ⬆ button, and when the window loses focus (which is also how a click inside the preview's YouTube iframe closes it).

Each medium in the editor preview (`<img>`/`<video>`/`<audio>`, or the `<iframe>` of an external video, with `data-entity` and `data-type`) has a mark showing its `annotationState`: unentered, unverified or verified. The states, selectable values and fields available for each entity type are defined in `lib/protocol.ts`, shared with the client.

Clicking a mark or an image opens a drawer over the text column (`client/src/ura/editor/AnnotationDrawer.ts`). It reads annotations with `GET /annotations?ids=<id>,…` and saves one entity with `POST /annotation` (`Shelf.saveEntityAnnotation`). All fields sit in one box, outlined while `human_verified` is unchecked, in the order of `kAnnotationFields` with `human_verified` last. `methods` is a row of checkboxes (none checked is NULL). The server rejects `materials` unless `methods` includes `draw` (`validateEntityAnnotation`, used by both this save and `import-curation`); the drawer disables an empty `materials` field while `draw` is unchecked, and keeps a filled one editable with a warning so that it can be cleared. Under the `materials` field the drawer shows buttons for the common materials (`kMaterialSuggestions` in `lib/protocol.ts`) that add the value to the field or remove it; values not among them can be typed in. The drawer rereads the annotation each time it opens and saves every field. A value changed elsewhere (another tab or `import-curation`) while the drawer is open can therefore be overwritten when it saves.

The editor attaches `beforeunload` only while the moment or annotation has unsaved input, or a SAVE, annotation save, annotation draft generation or DELETE is in flight. The moment is compared with its initial or last successfully saved raw input values; annotations compare touched field values with the loaded or saved annotation. Initial inputs are clean; failed saves and input added during a save remain protected. Each save clears only its own saved values. DELETE confirms discarding unsaved input before deleting the moment at its saved timestamp, then redirects without another leave confirmation. The browser regression scenarios are in `tools/preview/editor-unsaved.mjs`.

The annotation drawer offers 下書きを生成 for unverified local images and videos when `OLLAMA_URL` is set. Its ura-only `POST /annotation-draft` starts one in-memory job and `GET /annotation-draft/:jobID` reports its state. The server sends a reduced image or up to 12 ordered frames from a video or animated GIF to Ollama. The client fills empty generated fields and tracks those changes as unsaved input. Saving the fields uses the existing annotation endpoint. See "Ollama annotation drafts" below for configuration.

## Ollama annotation drafts

Set `OLLAMA_URL` to the HTTP(S) origin of an Ollama instance reachable from the application container. Set `OLLAMA_MODEL` to an installed vision model if you want to override the default, `qwen3.6:latest`. An empty URL hides the draft controls. The production stack in `7io-org/compose` can pass the same variables to its application service.

In ura, open the annotation drawer for an unverified image or video stored on this server. At the bottom, choose drawing or camera, then select 下書きを生成. The server sends the image or video frames and editor context to the configured Ollama instance. The result fills missing annotation fields in the drawer. Check the result and select 注釈を保存 to persist it.

The server runs one generation at a time. Generation waits up to 10 minutes. A restart clears pending jobs and results, and you can start again from the drawer. Videos and animated GIFs use up to twelve frames in time order. Other image formats use the first frame. Audio and externally hosted videos are outside the draft feature.
