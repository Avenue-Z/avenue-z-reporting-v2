# Organic Social: YouTube tab (design)

Status: draft, 2026-12-14. Branch `feat/os-youtube-tab` off `dev`.
Client: A Place for Mom (`a-place-for-mom`) first. Joy of Life and UHG later, by config only.

## 1. Goal

Add a YouTube tab to Organic Social that shows what Jasmine's Dash dashboard shows, in the approved Organic Social kit
design, from November 2026 on. Every number comes from the Dash Social API through the same client, cache and locked
months as the other platform tabs.

**Source of the requirements.** Jasmine's Dash dashboard "A Place for Mom YouTube Performance Report" (shared
2026-12-14), exported as PDF and XLSX. Thomas named it the outline. The exports hold client numbers, so they live
outside this repo. Every tile in them was reproduced exactly through the API (read-only golden check, 73 of 73 checks,
every value, prior value, daily point and post row). That evidence is private too. This spec cites metric names and
code, never client numbers.

**Golden rules.** Renaissance does not change at all: config, render, requests, lock keys. No existing channel's request
changes, so no existing lock key changes (`lib/organic-social/lock-key-pin.test.ts` stays green untouched). Every
per-client behaviour is a config key whose absence keeps today's behaviour. No branch on a slug.

## 2. What the outline shows, in order

Page 1, section "All published posts" (Dash tags each tile "Activity this period"):

| Id | Tile | Dash metric | Unit |
|---|---|---|---|
| A1 | Subscribers | `SUBSCRIBERS_TOTAL` | count at the window's last day |
| A2 | Subscribers - net new | `SUBSCRIBERS_NET_NEW` | signed count |
| A3 | Avg. view duration | `AVG_VIEW_DURATION` | seconds |
| A4 | Engagements | `ENGAGEMENTS` | count |
| A5 | Watch time | `ESTIMATED_SECONDS_WATCHED` | seconds |
| A6 | Video views | `VIEWS` | count |

Pages 1 and 2, four daily graphs, each "Organic + promoted, Activity this period" except G1:

| Id | Graph | Dash metric |
|---|---|---|
| G1 | Subscribers - net new over time | `SUBSCRIBERS_NET_NEW` |
| G2 | Avg. view duration over time | `AVG_VIEW_DURATION` |
| G3 | Video views over time | `VIEWS` |
| G4 | Engagements over time | `ENGAGEMENTS` |

Pages 2 and 3, section "Posts published during reporting period (Organic + Promoted)" (tag "Posts this period"):

| Id | Tile | Dash metric | Unit |
|---|---|---|---|
| P1 | Video views | `TOTAL_VIDEO_VIEWS` | count |
| P2 | Avg. view duration | `TOTAL_AVG_VIEW_DURATION` | seconds |
| P3 | Avg. percentage viewed | `TOTAL_AVG_VIEW_PERCENTAGE` | fraction (0.25 = 25%) |
| P4 | Watch time | `TOTAL_ESTIMATED_SECONDS_WATCHED` | seconds |
| P5 | Engagements | `TOTAL_ENGAGEMENTS` | count |
| P6 | Likes | `TOTAL_LIKES` | count |
| P7 | Dislikes | `TOTAL_DISLIKES` | count, lower is better |
| P8 | Comments | `TOTAL_COMMENTS` | count |
| P9 | Shares | `TOTAL_SHARES` | count |
| P10 | Added to playlist | `TOTAL_VIDEOS_ADDED_TO_PLAYLIST` | count |

Pages 3 and 4, section "Video performance":

| Id | Block | Source |
|---|---|---|
| V1 | Top performing posts | CONTENT, ranked by `TOTAL_VIDEO_VIEWS`, highest first |
| V2 | Lowest performing posts | the same posts, lowest first |

Each post card: thumbnail, a Shorts or video icon with the length, publish date and time (New York), account avatar and
name, title and description (truncated), then Avg. view duration, Engagements, Video views.

Every tile shows the change against the comparison period. The dashboard's header (title, range, comparison range, time
zone) is our report's own chrome (month picker, served month, comparison month), not tiles.

## 3. Facts the design rests on (measured 2026-12-14)

1. **Request shapes.** Tiles: `TOTAL_GROUPED_METRIC`, `aggregate_by=BRAND`, `require_posts=true`, one channel, as every
   tab sends (`lib/organic-social/headlines.ts:31-42`). Graphs: `GRAPH`, `time_scale=DAILY`, one metric per request
   (`lib/organic-social/followers.ts:43-51`). Posts: `CONTENT` with `limit` 500 (`lib/organic-social/top-content.ts:19`).
   All 22 outline elements reproduce in these shapes.
2. **The two metric families.** Bare names count activity on any video during the window, by activity date. `TOTAL_*`
   names count videos published in the window. The outline uses both, in separate sections (A and G bare, P `TOTAL_*`).
   There is no organic-only YouTube metric in Dash's catalogue (47 YouTube metrics, all "Organic + Promoted" except
   subscribers and TSI).
3. **Windows.** The app's month window (`isoRangeTz`, fixed `T04:00:00Z`), UTC dates and New York midnight return
   identical YouTube numbers: YouTube data is daily, keyed by date. No new window code.
4. **Late days.** YouTube reports about two days late. A day not yet reported is absent from a GRAPH answer (null), and
   the tiles count it as nothing. Every day of a finished month is present a few days later.
5. **Posts-this-period numbers keep growing** after the month ends, because each video's numbers are lifetime to date.
6. **Units.** Durations are seconds (decimal allowed). `TOTAL_AVG_VIEW_PERCENTAGE` is a fraction and can exceed 1 (Shorts
   loop). Post fields: `youtube.views`, `.engagements`, `.avg_view_duration`, `.duration` (video length, seconds),
   `.is_short`, `.media_type` (`SHORTS` or `ON_DEMAND`), `.title`, `.caption` (title, a space, the description),
   `.youtube_link`. `source_created_at` is UTC, `image.sizes` holds the thumbnail, and the brand's `name` and `avatar` sit on
   `data[brandId]`.
7. **Changes.** Dash's change is `(value - prior) / prior` with the signed prior, null when the prior is 0. The kit's
   outline tiles use `outlineDelta` (`lib/organic-social/outline-delta.ts:9-15`): the same number when the prior is
   positive, the direction kept when it is negative, none when the prior is 0 or absent.

## 4. Design

### 4.1 The channel

- `YOUTUBE` joins `CHANNELS` last (`lib/organic-social/metrics.ts:22`), label "YouTube" (`:25`).
- `DEFAULT_CHANNELS` stays the four (`:37`), so a client gets YouTube only by naming `youtube` in
  `dash_social_config.channels`. Renaissance has no allowlist and so never gets it.
- The tab entry `{ id: 'organic-youtube', label: 'YouTube', channel: 'YOUTUBE' }` goes after TikTok in
  `ORGANIC_SOCIAL_SUBSECTIONS` (`lib/constants.ts:243`), offered only when the allowlist names YouTube
  (`organicSocialSubsections`, `lib/constants.ts:294`).
- A YouTube colour joins the chart colour maps, so its graphs do not borrow Instagram's.
- **YouTube is not on Overview.** Overview's tiles need an engagement rate (`OVERVIEW_KPI_KEYS`, `metrics.ts:197`), and
  Dash has none for YouTube. The outline does not touch Overview. Every Overview getter skips YouTube, so a client that
  names YouTube sees the same Overview it sees today.

### 4.2 Tiles (`PLATFORM_KPIS.YOUTUBE`)

`REPORTING_BASIS` is `byPost` (`metrics.ts:80`), so every YouTube spec gives the same metric in both basis columns. The
outline fixes the family per tile:

| Key | Label | Metric (both bases) | Format |
|---|---|---|---|
| `followers` | Subscribers | `SUBSCRIBERS_TOTAL` | number |
| `netNewFollowers` | Subscribers - Net New | `SUBSCRIBERS_NET_NEW` | number |
| `avgViewDuration` | Avg. View Duration | `AVG_VIEW_DURATION` | duration |
| `engagements` | Engagements | `ENGAGEMENTS` | number |
| `watchTime` | Watch Time | `ESTIMATED_SECONDS_WATCHED` | duration |
| `exposure` | Video Views | `VIEWS` | number |
| `postVideoViews` | Video Views | `TOTAL_VIDEO_VIEWS` | number |
| `postAvgViewDuration` | Avg. View Duration | `TOTAL_AVG_VIEW_DURATION` | duration |
| `postAvgPercentViewed` | Avg. Percentage Viewed | `TOTAL_AVG_VIEW_PERCENTAGE` | percent |
| `postWatchTime` | Watch Time | `TOTAL_ESTIMATED_SECONDS_WATCHED` | duration |
| `postEngagements` | Engagements | `TOTAL_ENGAGEMENTS` | number |
| `likes` | Likes | `TOTAL_LIKES` | number |
| `dislikes` | Dislikes | `TOTAL_DISLIKES` | number, lower is better |
| `comments` | Comments | `TOTAL_COMMENTS` | number |
| `shares` | Shares | `TOTAL_SHARES` | number |
| `playlistAdds` | Added to Playlist | `TOTAL_VIDEOS_ADDED_TO_PLAYLIST` | number |

Labels are in the title case the other tabs use. The two sections' headings (below) say which family a tile belongs to,
which is how the outline tells the two "Video views" apart.

- **`duration` is a new format** on `KpiSpec.format` (`metrics.ts:89`), seconds in, rendered as the outline does:
  under a minute `42.5s` (one decimal, none when whole), under an hour `2m:5s`, a day or more `3d:2h` (two largest units,
  whole numbers, no padding). The outline shows no value between an hour and a day and no single-digit unit, so `5h:12m`
  and the unpadded `2m:5s` follow the same pattern and are unverified against Dash. No existing tile uses it.
- **`percent` for P3** multiplies the fraction by 100, and a value above 100% is shown as is.
- **Lower is better** is a new optional flag on `KpiSpec`, set only on `dislikes`: the arrow still shows the direction,
  and its colour is inverted (a fall is green), as the outline shows. No existing spec sets it.
- One request: all 16 metrics in the tab's one tile request, as today. `SUBSCRIBERS_TOTAL` and `SUBSCRIBERS_NET_NEW` join
  the lock's account metrics (`ACCOUNT_METRICS`, `lib/organic-social/locking-client.ts:29`), so a blank subscriber tile
  never locks.

### 4.3 Layout: a YouTube composition

Every platform tab today reads one composition, `organic-social:platform`
(`components/report-sections/organic-social/index.tsx:174`), and APFM pins its kit parts there (year to date, Data
block, follower graph, engagement graph, breakdown, top content). The outline's YouTube tab has a different shape (two
tile sections, four graphs, top and lowest posts, no year to date), so YouTube gets its own composition key,
`organic-social:platform:youtube`:

- `index.tsx` picks it when the tab's channel is YouTube. Every other tab's key is unchanged.
- A code template for it lives next to the others (`components/report-sections/organic-social/template.ts:42`). A
  client may override it under the same key in `report_section_config` (labels, hidden parts), like any composition. No
  client needs a row to get the outline's layout.
- Its parts, in order:

| Order | Part | Draws | Outline |
|---|---|---|---|
| 1 | YouTube tiles, section "All published posts" | A1 to A6 | page 1 |
| 2 | Net new subscribers graph | G1 | page 1 |
| 3 | Avg. view duration graph | G2 | page 1 |
| 4 | Video views graph | G3 | page 2 |
| 5 | Engagements graph | G4 | page 2 |
| 6 | YouTube tiles, section "Posts Published This Period" | P1 to P10 | pages 2 and 3 |
| 7 | Top performing videos | V1 | page 3 |
| 8 | Lowest performing videos | V2 | page 4 |
| then | Insights and Recommendations, as on every tab | | approved design |

- Parts reuse the kit's components (`components/report-sections/organic-social/design/`: tiles, charts, frames, post
  cards) and the existing getters (`getPlatformHeadlines`, the GRAPH getter pattern in `followers.ts`, `getTopContent`).
  New code is the YouTube data maps and the YouTube parts that place the kit components. No kit component is copied.
- **Always the kit look.** The YouTube tab draws the kit on every month it shows, regardless of `designFrom`
  (`lib/organic-social/design-from.ts:25`). It has no old look that any client ever saw, so there is nothing to keep, the
  same reasoning as the Social Listening tab (2026-12-08). Every other tab keeps `kitActive` exactly.
- **Analysis boxes.** Each of the four graphs gets the analysis box the approved design puts under every chart. The box
  ids are new (`youtube:followers`, `youtube:avg-view-duration`, `youtube:video-views`, `youtube:engagements`), so the
  frozen id list in `lib/organic-social/chart-boxes.ts:30` and its tests change on purpose. YouTube gets no year to date
  boxes and no Overview KPI box (4.1). Insights and Recommendations views for the tab come from
  `lib/commentary/views.ts`, which iterates `CHANNELS`.

### 4.4 Graphs

- One GRAPH request per graph, `DAILY`, the month window, the tab's own metric.
- **A day Dash has not reported is a gap, never a zero.** The follower graph's net-new series fills a missing day with 0
  today (`followers.ts:64`, `gapFill: 'zero'`). For YouTube that would draw the last two days of an in-progress month as
  zeros. YouTube's graphs leave such days out of the line, as the outline does. The existing gap rule for every other
  channel is unchanged.
- G2 plots seconds with a duration axis. G1 can go below zero.

### 4.5 Posts

- One CONTENT request per month (`TOTAL_VIDEO_VIEWS`, limit 500, as `top-content.ts:165-166`), cached and locked like
  Top Content. Top shows the five most viewed. Lowest shows the five least viewed of the same answer, so no second request.
  With five or fewer videos both lists show all of them, in opposite orders, as the outline does. Ties keep Dash's order.
- The card follows the kit's post card with YouTube's three metrics (Avg. View Duration, Engagements, Video Views), the
  title and description from `caption`, the length badge from `duration` (`m:ss`), a Shorts icon when `is_short`, the
  date and time in New York, and the link to `youtube_link`. Avg. View Duration on the card uses the tile's duration
  format. (The outline's card prints raw seconds. One metric reads one way across the tab.)
- A month with no videos shows the kit's empty state in both blocks, not an error.
- `CONTENT_METRIC`, the post maps in `lib/organic-social/content-types.ts` and the `subObject` switch in
  `lib/organic-social/top-content.ts:78-97` get YouTube entries. YouTube has no engagement rate and no effectiveness, so
  those fields are null for it.

### 4.6 Months

- **First month: November 2026.** A new optional per-client key, `dash_social_config.channelStartMonth`, maps a channel
  to its first month (`{ "youtube": "2026-11" }`). On the YouTube tab, a month before it shows the kit's "no data"
  state with "YouTube reporting starts with November 2026." and makes no Dash request. Absent key: every month the
  client can see is shown (today's rule for every channel). Other channels never read it.
- Locked months work unchanged: the YouTube requests get their own lock keys, and the existing ones do not change. A
  YouTube month locks on the client's lock day like any tab, freezing the posts-this-period numbers (fact 5).
- **Never lock a short month.** A finished month whose last day is still missing from the net-new GRAPH answer does not
  lock. The next view or sweep tries again (fact 4). This rule applies only to YouTube requests.

### 4.7 Config writes (not part of the code PR)

APFM staging, then production, each on Thomas's go with a guarded script: append `youtube` to
`dash_social_config.channels` and set `channelStartMonth.youtube` to `2026-11`. Production waits for Jasmine's approval
on staging.

## 5. Failure handling

| Case | Behaviour |
|---|---|
| A tile request fails | The tile section shows the kit's error card, as other tabs. The rest of the tab renders. |
| One graph request fails | That graph shows its error card. The other graphs render. |
| The posts request fails | Both post blocks show the error card. |
| A Dash 4xx (bad metric) | Same as a failure, logged with the client slug, channel and metric, never the brand id. |
| The client's allowlist lacks YouTube | No YouTube tab. A direct link to it errors as any channel outside the allowlist (`resolveTargets`, `metrics.ts:55`). |
| The brand has no YouTube connected | Tiles show a dash, graphs and posts show the empty state. |
| A month before `channelStartMonth` | The "starts with" state, no request. |
| A malformed `channelStartMonth` | Logged once per render with the slug, ignored (every month shown). |
| Lock store outage | As every tab: the lock throws and the tab shows its error card. |

## 6. Edge cases

| # | Case | Expected |
|---|---|---|
| E1 | Net new negative this month | Shown with a minus sign. The change uses `outlineDelta`. |
| E2 | Net new negative last month | The arrow follows the direction (`outlineDelta`), not Dash's signed rule. |
| E3 | A prior of 0 (Comments) | No change shown, as the outline's "-". |
| E4 | Dislikes fall | Down arrow, green. |
| E5 | Percentage viewed above 100% | Shown as is (for example 120.00%). |
| E6 | The in-progress month's last two days not yet reported | Graphs stop at the last reported day. Tiles show what Dash has. |
| E7 | A finished month's last day still missing on lock day | Not locked. Retried. |
| E8 | No videos in the month | P tiles show 0 or a dash as Dash returns them (`require_posts=true` gives null), posts blocks show empty. |
| E9 | A video with 0 views | Listed (lowest first), counted in P averages as Dash does. |
| E10 | More than 500 videos in a month | The lists rank the 500 Dash returns. Logged. (APFM posts about 70.) |
| E11 | Duration under a second, or exactly 60 s | `0.4s`, `1m:0s`. |
| E12 | Two tiles named Video Views | Each sits under its own section heading. |
| E13 | Renaissance and every client without `youtube` | No change at all: tabs, requests, lock keys, rendered pages. |

## 7. Tests (written before the code)

1. `PLATFORM_KPIS.YOUTUBE` holds exactly the 16 specs above, in order, same metric both bases.
2. The tile request for a YouTube month names exactly the 16 metrics (a pinned request).
3. Duration formatter: `42.5` gives `42.5s`, `42` gives `42s`, `125.4` gives `2m:5s`, `18720` gives `5h:12m`, `266400`
   gives `3d:2h`, plus E11.
4. Percent: `0.2512` gives `25.12%` and `1.2` gives `120.00%` (two decimals, as the outline).
5. Lower is better: Dislikes falling renders a green down arrow, every other tile unchanged (snapshot of an existing tab).
6. `outlineDelta` cases E1 to E3 on YouTube tiles.
7. YouTube graphs: a null day is left out, never 0. Instagram's net-new graph still fills 0 (unchanged).
8. Posts: top and lowest from one answer, five each, opposite orders, the four-video case, empty month, ties.
9. Post card: YouTube metrics, length badge `12:34` from 754, Shorts icon from `is_short`, New York date from a UTC
   `source_created_at`, link from `youtube_link`.
10. Composition: the YouTube tab resolves `organic-social:platform:youtube`, every other tab resolves its key as today.
11. Always kit: the YouTube tab draws the kit on a month before `designFrom`. Instagram on the same month does not.
12. `channelStartMonth`: before, on and after the start month, absent, malformed.
13. Lock: YouTube subscriber metrics are account metrics. A month with a missing last day does not lock.
14. Lock keys: `lock-key-pin.test.ts` untouched and green. A new pin for a YouTube month's keys.
15. Overview: a client naming YouTube makes no YouTube Overview request.
16. Allowlist: a client without `youtube` gets no tab. Renaissance's rendered pages are byte-identical before and after
    (the existing golden tests plus the Renaissance fingerprint probe).
17. Chart boxes: the id list gains exactly the four YouTube ids.
18. Golden data check (private, read-only, before staging): the YouTube tab's getters reproduce Jasmine's export for its
    own week, every tile, point and post row.

## 8. Out of scope

- Shorts versus long-form splits (Dash offers them through `MULTI_METRIC_MEDIA_TYPE`), premium, card and subscriber
  gained or lost metrics: Dash has them, the outline does not show them.
- A year to date block for YouTube, and a YouTube column in the KPI or YTD sheets.
- Joy of Life and UHG: config only, once YouTube is connected for them in Dash (Joy of Life's brand returns no YouTube
  data today, and UHG is not onboarded).
