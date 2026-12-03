# Analytics

This document describes omote's Google Analytics 4 events and when each one is
sent ("Events"), then the rules to follow when adding or changing a
measurement: names, units, order, what is left to GA, and how it is checked.

## Events

omote sends Google Analytics 4 events through `client/src/omote/Analytics.ts`, which only calls `gtag()`. Every omote page is served as the same shell, `_assets/templates/omote/index.hbs`, rendered only through `OmoteTemplate` (`server/src/controller/omote/lib/OmoteTemplate.ts`; a spec fails if anything else reads the template), whose data is the page's `PageMeta` plus the measurement ID; the shell's content does not depend on who requests it. It always defines `window.dataLayer` and `gtag()`, and loads gtag.js, with `send_page_view: false`, only when the environment variable `GA_MEASUREMENT_ID` (`Config.gaMeasurementID`, a `G-…` ID; any other value stops the server at startup) is set. The development environment does not set it, so events only pile up in `window.dataLayer`.

- `page_view` is sent by the client for every layer that becomes the top of the stack, once its title is known. Every transition ends in `World.showTop_`, and a body that arrives while its layer is still the top goes through the same `World.applyTop_`, which sets `<head>` from the top layer and sends the pending `page_view`; a layer left before its body arrives sends none. A page's title comes from the `.title` element of its body, so every omote page body has one (styled as the page heading; a body without one keeps the site title and `Page` logs a `console.warn`), except for the page opened first (`landing`, `World.openLandingLayer`): its layer is given the server-rendered `<title>` and the URL as opened, so its `page_view` is sent at once, and only that first `page_view` carries the query (UTM). The body's title is followed by ` :: the gear of seasons` (`pageTitle` in `lib/protocol.ts`, which the server uses for the SSR `<title>` too). `nav_via` says how the page was reached (`NavVia` in `Analytics.ts`) and `page_referrer` is the previous page. Links inside the site are turned into SPA transitions in one place: `World` listens for clicks on the document and opens a link (with `openTop` for `/`, so the gear is reused) when `routeOf` in `client/src/omote/Route.ts` knows its path, which must match the routes the server serves the shell for. Like the server, `routeOf` decodes `%XX` in each segment before matching (`/2020/01/01/00%3A00%3A00/` is a moment), and a layer's path is the decoded form, so the URL is rewritten to it. It leaves to the browser links clicked with a modifier key or a button other than the left one, links with a `target` other than `_self` or with `download`, links to other origins or with a query or `#`, and paths `routeOf` does not know (`/entity/…`). A link's `nav_via` is the `data-nav-via` attribute of the link or of an element around it (the gear's header has `header`; `MomentRenderer` writes the footer's), or `link` without one; an unknown value becomes `link` with a `console.warn`. `landing` therefore means only opening the URL from outside or reloading. Every transition passes its `via` to the `onDetached` of the layer it leaves, which ends that layer's engagement with it. After each `page_view`, `gtag('set')` sets that page's `page_location` (without the query) and `page_title`, so every event up to the next `page_view` belongs to that page; otherwise gtag would use the current URL, which on back/forward has already changed when the page that was left sends its `page_leave` or `gear_leave`. Then `World` calls the layer's `onPageViewSent`, where events that follow the `page_view` (`view_item`) are sent.
- The operators' own browsing is marked, not dropped (`server/src/lib/InternalTraffic.ts`). Every ura response sets the cookie `gear_internal=1` on the omote domain (only when `URA_HOST` is a subdomain of `OMOTE_HOST`, as `ura.hexe.net` is of `hexe.net`; it lasts a year, is renewed on each ura visit, and is not `HttpOnly` because the browser reads it), since only the operators get through to ura. The shell's inline script reads it and, before any other command, calls `gtag('set', { traffic_type: 'internal' })`; it passes `debug_mode: true` in `gtag('config')` instead, since gtag.js does not send a `debug_mode` given to `gtag('set')`. GA's developer traffic data filter (on `debug_mode`) keeps these out of the reports, and DebugView still shows them. No data filter uses `traffic_type`: an active internal traffic filter drops the matching events from DebugView too, so the property's internal traffic filter is inactive (#120). A browser that has never opened ura is not marked.
- `exception`: `webgl_unsupported` (fatal), `moments_load_failed`, `page_load_failed: <path>` (a network error or an HTTP error status; the page then shows the error instead of the body).
- `gear_ready`: the first frame in which the gear draws a moment, with `load_ms` since the gear layer was created. It is not sent if another page is opened over the gear before that.
- The gear reports what it showed and how it was used, per engagement. A visit to the gear runs from the gear becoming the top layer until it leaves (opening a moment, a header link, back/forward), so it matches one `page_view` of the gear; this is the unit item lists are counted in, as e-commerce platforms count one `view_item_list` per list page view. A visit is not split by GA sessions: after 30 minutes without events the GA session ends, and a moment opened after that is sent as a `select_item` in the new session without a `view_item_list` there. An engagement is the time within a visit while the tab is in the foreground, as GA4 measures with `user_engagement`: hiding the tab ends the current engagement, and showing it again starts the next one in the same visit. `Index` makes a `GearEngagement` when an engagement starts and drops it after it ends; it holds that engagement's `MomentsTracker` (moments with an impression and hovered moments) and `RotationTracker` (rotation by input). Only the set of moments already sent in the visit outlives an engagement.
  - `view_item_list` (`item_list_id: 'the-gear-of-seasons'`, `item_list_name: '季節の歯車'`, recommended ecommerce event; `item_id` is the moment's path, `item_name` its title): moments whose disc center stayed inside the viewport for 1 continuous second, plus any moment hovered or opened whatever the time. Sent at the end of each engagement, in events of at most 200 items (GA4's limit per event); a moment is sent once per visit (across its engagements), and coming back to the gear counts again.
  - `select_item` (`item_list_id: 'the-gear-of-seasons'`): a moment opened from the gear, with `input` (`mouse` / `touch` / `pen`). The order is `view_item_list` → `gear_leave` → `select_item` → the moment's `page_view`.
  - `gear_leave`: one summary per engagement, sent after that engagement's `view_item_list`: `leave_method` (`select` / `header` / `history` / `link` / `hidden`; not called exit, which in GA4 means the last page of a session), `gear_ms` (time on the gear, excluding hidden time), `rotate_mouse_deg` / `rotate_touch_deg` / `rotate_pen_deg` / `rotate_wheel_deg` (rotation by input, counted where the input is handled, so the turn on an orientation change is not counted; inertia after a drag counts for that drag's input), `hover_count` / `hover_ms` (hovers of at least 0.5 s, including the one opened) and `impression_count` (moments sent in that engagement's `view_item_list`).
  - `moment_hover`: a moment hovered with the mouse for at least 0.5 s and left without opening it, with `moment` (its path) and `hover_ms`. Touch shows no tooltip, so it has none.
- Every page over the gear is a `Page` (abstract): `MomentPage` for a moment, `StaticPage` for about-us, pickup and shop. Their events carry no page type; which page they belong to is the `page_location` set by the preceding `page_view`. A page reports how it was read, per engagement as on the gear: an engagement is the time after the page's `page_view` while the page is the top layer with the tab in the foreground, so a page left before its `page_view` sends no `page_leave`, `scroll` or `view_item` (they would carry the page below's `page_location`). `Page` makes a `PageEngagement` when an engagement starts and drops it after it ends. A showing (back/forward reuses the layer, and every showing counts again) is viewed once its `page_view` has been sent and its body is shown, whichever comes last: `Page` then calls `onViewed` (where `MomentPage` sends `view_item`) and makes a new `ScrollDepthTracker`, `MediaPlaybackTracker` and `ItemListTracker`; a body that fails to load is never viewed. A page shown again by back/forward keeps its scroll position: leaving the document resets the scroll of `.content`, so `Page` saves it in `onDetached` and restores it in `onAttached`. The depth of the new showing is then measured from the restored position, so its `scroll` events up to that point come right after its `page_view`. When back/forward or `openTop` takes several layers off the stack at once (`World.popLayersTo_`), only the layer left on top is attached again: the layers in between never become the top, so they send no `page_leave`, `gear_leave` or `scroll`.
  - `view_item` (recommended ecommerce event, moments only): the moment shown, as `items: [{item_id: path, item_name: title}]`, with `nav_via`. Sent right after the moment's `page_view`; for the landing moment, whose `page_view` does not wait for the body, when the body arrives. A moment left before its body arrives, or whose body fails to load, sends none.
  - `scroll` (`percent_scrolled`): sent once per showing for each of 25 / 50 / 75 / 100 % of the body's scroll height reached. It uses the same name and parameter as enhanced measurement's scrolls, which watches the window, and the window never scrolls here (the body scrolls in `.content`). A body too short to scroll counts as 100 % at once, and within 1 px of the bottom counts as 100 % (`scrollTop` can be fractional while `scrollHeight` and `clientHeight` are rounded). The depth is measured only after every `<img>` in the body has loaded or failed: before that the images have no height (CSS sets `width`/`height: auto`), and a long body would look short.
  - `page_leave`: one summary per engagement: `leave_method` (the `NavVia` of the transition away: `close_button` / `backdrop` / `footer_gear` / `footer_prev` / `footer_next` / `footer_link` / `item_list` / `link` / `history`, or `hidden`), `page_ms` (time on the page from its `page_view`, excluding hidden time), `max_percent_scrolled` (the deepest point reached in this showing by the end of the engagement) and `media_start_count` (the `media_start` events sent in the engagement, for the body's media and YouTube alike; a start while the tab is hidden counts in none). For a transition started on the page, it is sent before the next page's `page_view`.
  - `view_item_list` / `select_item` for lists of moments in a body (`ItemListTracker`), with the same items as the gear's (`item_id` is the moment's path, `item_name` its title). A list is any element with `data-item-list-id` and `data-item-list-name` (sent as `item_list_id` / `item_list_name`, recommended ecommerce parameters, so a new list needs neither code nor GA admin changes); its moments are the links (`<a>`) inside with `data-item-id` and `data-item-name` on the link itself, since opening is counted from a click on that link. Pickup's list (`pickup.hbs`) is the only one now; give a new list page the same attributes and `data-nav-via="item_list"`. A moment makes an impression once at least half of it stayed in the viewport for 1 continuous second while the tab was in the foreground (`IntersectionObserver`; hiding the tab stops the count, and bringing it back starts it over for the moments in the viewport), or when it is opened. The gear waits the same second but looks at each disc's centre instead of its area. Moments with an impression are sent in `view_item_list` at the end of each engagement, once per showing. A click on a moment of a list (also a middle click, `auxclick`, and a click with a modifier key, which open a new tab) sends the moments with an impression not yet sent (with the opened one) and then `select_item` with `input`: the click's `pointerType`, or that of the preceding `pointerdown` where `click` is not a `PointerEvent` (Safari before 18.2), and `mouse` when neither has one (the keyboard, `element.click()`). `Page` gets the click before `World` takes the link, so the order is `view_item_list` → `select_item` → `page_leave` → the moment's `page_view` (`nav_via: item_list`), unlike the gear's.
  - `media_start` / `media_progress` / `media_complete` (`entity`, `media_type` (`video` / `audio`), `platform` (`internal` for the body's `<video>` and `<audio>`, `youtube` for a YouTube embed)): sent once per showing for each medium (keyed by entity, so the same entity twice in a body counts once), across the showing's engagements. `media_start` is the first `playing`; `media_progress` (`media_percent`: 25 / 50 / 75, named after enhanced measurement's `video_progress` / `video_percent`) the first `timeupdate` at or past that point; `media_complete` the first `ended`, or for a `loop` video, which never ends, the first `timeupdate` within 0.5 s of playback from the end (scaled by `playbackRate` when faster, since `timeupdate` comes about every 0.25 s; a video shorter than that completes at its first `timeupdate`). Progress and completion count only after the start, and not while the medium is paused (moving the position of a paused medium is not playing it); thresholds passed at once (seeking while playing) are sent together. They are sent while the tab is hidden too (audio keeps playing). `MediaPlaybackTracker` does not know where a playback comes from: `Page` feeds it the media events, caught on `.content` since they do not bubble.
    - YouTube embeds go through the IFrame API (`YouTubePlaybackSource`, made by `Page` with each showing's `MediaPlaybackTracker` and ended when the page is left; types from `@types/youtube`). `https://www.youtube.com/iframe_api` is loaded once, and only when a body that has a YouTube embed is viewed; if it fails to load (an ad blocker, for example), YouTube plays are not counted. If other code has already loaded it, that copy is used. The API is awaited with `YT.ready`, not `window.onYouTubeIframeAPIReady`: that callback is called once, so it never comes for a later loader (a second `iframe_api` does nothing) or once other code replaces it. `PLAYING` is the start, `ENDED` the completion, and while playing the position is read every second (the API has no event for it; while the tab is hidden the browser throttles the timer, so progress can come late); paused or buffering, nothing is read. A player cannot reconnect to an iframe that left the DOM and reloaded, and a new player on that same iframe does not work either, so every showing replaces each YouTube iframe with a clone before the API is awaited, while the iframe has only just started loading, and attaches a new player to the clone. The old player's state changes are dropped. Never call `player.destroy()`: it removes the iframe.

`tools/preview/analytics.mjs` checks these events in Chromium against the built bundle (see `tools/preview/README.md`).

## Names

- **GA's names first.** Use a GA4 recommended event and its parameters when one
  fits (`view_item_list`, `select_item`, `view_item`, `item_list_id`, `items`):
  GA reads them without custom definitions. Otherwise, take the name GA's
  enhanced measurement or the industry uses for the same thing:
  - `scroll` and `percent_scrolled`, as enhanced measurement's scrolls.
  - `media_progress` and `media_percent`, after `video_progress` and
    `video_percent` (`media_`, since audio counts too).
  - "impression" and "viewable", as in the IAB's viewability.
  - `leave_method`, not "exit": in GA4 an exit is the last page of a session.
- **Not GA's own parameters.** Do not send a parameter GA computes itself:
  time on a page is `page_ms`, not `engagement_time_msec`, which GA uses for
  its own engagement time.
- **This repository's words until `Analytics.ts`.** Code outside
  `Analytics.ts` speaks of moments, paths and titles (`viewMomentList`,
  `selectMoment`, `viewMoment`, `MomentItem`, `sentPaths`), and only
  `Analytics.ts` turns them into GA's words (`itemOf` makes `item_id` and
  `item_name`). A parameter that has a word in this repository takes it, even
  where GA has another: a medium's `platform` is the `platform` of its
  `external_ref`, not GA's `video_provider`. Where this repository has no
  word, use GA's generic one: an entry of a list on a page is an "item"
  (`data-item-list-id`, `ItemListTracker`, `nav_via: item_list`), since what a
  list holds is not limited to moments.

## Units

- **Showing, engagement, visit.** A showing is the time a layer is the top of
  the stack, until it is left; back/forward makes a new showing of the same
  layer. A page measures from its `page_view` (the gear sends its `page_view`
  as soon as it is on top, and measures from then). An engagement is the part
  of a showing while the tab is in the foreground, as GA4's `user_engagement`
  counts. A visit to the gear is one showing of the gear; it is not split by
  GA sessions.
- **Summaries per engagement.** Summary events (`gear_leave`, `page_leave`)
  are sent once per engagement. Their times and counts cover that engagement
  only (`page_ms`, `gear_ms`, rotation, `hover_count`, `impression_count`,
  `media_start_count`), so they
  add up across engagements; a value about the showing so far, such as
  `max_percent_scrolled`, is a maximum and does not.
- **Firsts once.** An event that marks a first time is sent once per showing
  (per visit on the gear) for each thing it is about: a moment's impression,
  a medium's start, progress thresholds and completion, a scroll threshold.
  Events about each occurrence, such as `moment_hover`, are sent every time.
- **Only what is needed.** Add a parameter when an analysis needs it, not
  ahead of time. A summary may also carry a count that GA can total from
  other events, when the count is compared engagement by engagement with the
  summary's other values: GA's reports cannot attribute events to an
  engagement, which would take rebuilding the event sequence in BigQuery. So
  `gear_leave` has `impression_count` (the moments in that engagement's
  `view_item_list`) and `page_leave` has `media_start_count`.
- **Impressions.** A moment makes an impression once it stayed viewable for 1
  continuous second while the tab was in the foreground: at least half of its
  area in a list on a page, its disc's centre in the viewport on the gear. A
  moment that is opened always makes one, so that its click-through rate
  cannot exceed 1, and on the gear so does a moment hovered with the mouse.
  Impressions are sent in `view_item_list` at the end of each engagement and
  when a moment is opened, at most 200 items per event. The unit is the
  showing (the visit on the gear): a moment is sent at most once per showing,
  as e-commerce platforms count an item list's views per page view of the
  list.
- **No page type.** An event belongs to the page whose `page_location` was set
  after its `page_view`. If pages need grouping, use GA's `content_group`.

## Order

- A page's measurements (`view_item`, `scroll`, `media_*`, `view_item_list`,
  `select_item`, `page_leave`) come after its `page_view`, and those of the
  page that is left come before the next page's `page_view`. A page left
  before its `page_view` sends none of them. An `exception` is sent when it
  happens, even before the `page_view`.
- Within a transition, send what summarizes before what it leads to when the
  same code sends both (the gear: `view_item_list` → `gear_leave` →
  `select_item`). GA does not depend on the order, so keep it only where it
  costs nothing: lists on pages send `select_item` before `page_leave`, so that
  a click that opens a new tab is still counted.

## What GA does instead

- Leave to enhanced measurement what it already does right: clicks on links
  to other sites are left to its "Outbound clicks" (on by default). It sends
  `click` with `link_url`, `link_domain` and `outbound: true`, also within the
  SPA since it watches clicks on the document. omote sends nothing of its own
  for them, so keep that setting on.
- Turn off in the GA admin the enhanced measurement that overlaps omote's
  events (`kEnhancedMeasurement` in `tools/ga4-admin/definitions.mjs`).
  - "Page changes based on browser history events": with it on, every SPA
    transition is counted twice.
  - "Video engagement": it picks up the YouTube embeds (they have
    `enablejsapi=1`) and sends its own `video_*` events, counting YouTube
    plays twice beside `media_*`.
  - "Scrolls": the window never scrolls here, so it sends nothing now, but its
    `scroll` events would mix with omote's events of the same name.

## Code

- State for an engagement or a showing lives in an object made for that
  lifetime and dropped at its end, not reset: `GearEngagement`,
  `PageEngagement`, `ScrollDepthTracker`, `MediaPlaybackTracker`,
  `ItemListTracker`. It is not kept in `World`.
- Some state lives elsewhere, for example the moments already sent in a visit to
  the gear (`Index.impressedMomentPaths_`, emptied when the gear becomes the
  top again) and the previous page's URL for `page_referrer` (`lastLocation`
  in `Analytics.ts`).

## Checking and rollout

- `tools/preview/analytics.mjs` checks every event in Chromium against the
  built bundle. Each change adds the scenarios for its events, and is then
  checked by breaking the source in the ways the change guards against: each
  break must make the script fail. A break that cannot fail (the code behaves
  the same) is named as such in the pull request.
- The script fails on any `console.warn` from omote, so a page body without a
  `.title` or an unknown `data-nav-via` is caught.
- The custom definitions to register in GA (dimensions and metrics) are listed
  in `tools/ga4-admin/definitions.mjs`. A pull request that adds or renames
  parameters changes that list. `tools/ga4-admin/run.sh` compares the list and
  enhanced measurement with the GA property through the Admin API and, with
  `--apply`, registers what is missing (see `tools/ga4-admin/README.md`). Data
  filters are not in the Admin API and are set in the GA admin.
- After a change reaches production, `tools/preview/analytics-prod.mjs` opens
  hexe.net with the operators' cookie and checks that what gtag.js sends to GA
  (`/g/collect`) matches what omote pushed, event by event; any other event
  except outbound clicks and `user_engagement` fails it. It sends real events,
  marked as the operators'; see `tools/preview/README.md`. The enhanced
  measurement settings themselves are checked by `tools/ga4-admin`.
- What only production can show (DebugView, reports) is listed in #120 as a
  human check.
