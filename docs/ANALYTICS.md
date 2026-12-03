# Analytics

omote's Google Analytics 4 events, and when each one is sent, are described in
"Analytics (omote)" in `CLAUDE.md`. This document holds the rules to follow when
adding or changing a measurement. They were agreed while building the
measurements in #96, and the existing events follow them.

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
- **This repository's words until `Analytics.ts`.** Code outside
  `Analytics.ts` speaks of moments, paths and titles (`viewMomentList`,
  `selectMoment`, `viewMoment`, `MomentItem`, `sentPaths`), and only
  `Analytics.ts` turns them into GA's words (`itemOf` makes `item_id` and
  `item_name`). Where this repository has no word, use GA's generic one: an
  entry of a list on a page is an "item" (`data-item-list-id`,
  `ItemListTracker`, `nav_via: item_list`), because a list may later hold
  series as well as moments. How `MomentItem` and the lists generalize to
  series is decided when the series pages are made.

## Units

- **Showing, engagement, visit.** A showing is the time a layer is the top of
  the stack, from its `page_view` until it is left; back/forward makes a new
  showing of the same layer. An engagement is the part of a showing while the
  tab is in the foreground, as GA4's `user_engagement` counts. A visit to the
  gear is one showing of the gear.
- **Summaries per engagement.** Summary events (`gear_leave`, `page_leave`)
  are sent once per engagement, with values that add up across engagements
  (`page_ms`, `gear_ms`, rotation), so that sums in GA are right.
- **Each fact once.** Send an event once per showing (or per visit on the
  gear) for each thing it is about: a moment's impression, a medium's start,
  a scroll threshold. Do not repeat in a summary what GA can count from other
  events; there is no count of `media_start` in `page_leave`.
- **Impressions.** A moment makes an impression once it stayed viewable for 1
  continuous second while the tab was in the foreground: at least half of its
  area in a list, its disc's centre on the gear. A moment that is opened
  always makes one, so that its click-through rate cannot exceed 1. An item
  list is one view per showing, as e-commerce platforms count one
  `view_item_list` per page view of a list.
- **No page type.** An event belongs to the page whose `page_location` was set
  after its `page_view`. If pages need grouping, use GA's `content_group`.

## Order

- A page's events come after its `page_view`, and the events of the page that
  is left (its `page_leave` or `gear_leave`) come before the next page's
  `page_view`. A page left before its `page_view` sends no `page_leave`, `scroll` or `view_item`.
- Within a transition, send what summarizes before what it leads to when the
  same code sends both (the gear: `view_item_list` → `gear_leave` →
  `select_item`). GA does not depend on the order; keep it only where it costs
  nothing (lists on pages send `select_item` before `page_leave`, so that a
  click that opens a new tab is still counted).

## What GA does instead

- Leave to enhanced measurement what it already does right: outbound clicks
  (`click` with `outbound: true`). Keep that setting on.
- Turn off enhanced measurement that would count the same thing twice:
  "Page changes based on browser history events", "Scrolls" and "Video
  engagement". The steps for production are in #120.

## Checking

- `tools/preview/analytics.mjs` checks every event in Chromium against the
  built bundle. Each change adds the scenarios for its events, and is then
  checked by breaking the source in the ways the change guards against: each
  break must make the script fail. A break that cannot fail (the code behaves
  the same) is named as such in the pull request.
- The script fails on any `console.warn` from omote, so a page body without a
  `.title` or an unknown `data-nav-via` is caught.
- What only production can show (DebugView, reports, enhanced measurement) is
  listed as a human check in the pull request and in #120.
