# Analytics

omote's Google Analytics 4 events, and when each one is sent, are described in
"Analytics (omote)" in `CLAUDE.md`. This document holds the rules to follow when
adding or changing a measurement.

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

- Leave to enhanced measurement what it already does right: outbound clicks
  (`click` with `outbound: true`). Keep that setting on.
- Turn off enhanced measurement that overlaps omote's events: "Page changes
  based on browser history events" and "Video engagement" would count the
  same transitions and plays twice, and "Scrolls" would mix its `scroll`
  events with omote's of the same name. The steps for production are in #120.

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
- A pull request that adds parameters lists the ones to register as custom
  definitions in GA (dimensions and metrics), and adds them to #120. What only
  production can show (DebugView, reports, enhanced measurement) is listed
  there as a human check too.
