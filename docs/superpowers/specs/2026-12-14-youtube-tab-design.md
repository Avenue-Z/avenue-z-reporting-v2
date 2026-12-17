# Organic Social: YouTube tab (design)

Status: built, 2026-12-15. Changed 2026-12-16: five elements removed (section 2b).
Client: A Place for Mom (`a-place-for-mom`) first. Joy of Life and UHG later, by config only.

## 1. Goal

Add a YouTube tab to Organic Social that shows what Jasmine's Dash dashboard shows, drawn exactly like the approved
Organic Social platform tabs (the kit design on staging), from November 2026 on. Every number comes from the Dash Social API through the same client, cache and locked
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

**Reasoned omissions (Dash dashboard chrome, not data).** Dash prints an "Organic + promoted" pill on most tiles, graphs
and post blocks, a "Posts this period" or "Activity this period" tag, and "1.20M" style compact numbers. The other
Organic Social tabs show none of these, and the approved look wins on presentation (Thomas, 2026-12-14: "conforming it
to what we currently have across the other tabs"). Every YouTube metric Dash offers is organic plus promoted (fact 2), so
each tile's tooltip says so instead. The xlsx's per-post sheet carries 17 more numbers per video than the dashboard's
cards show. They go in a "More stats" section on each card (section 2a, 4.5).

### 2a. Coverage: every data point in the outline exports

Thomas's bar (2026-12-14): every data point in Jasmine's dashboard is accounted for, in our look. Checked line by line
against both exports (PDF pages 1 to 4, xlsx sheets METRICS, GRAPHS and YOUTUBE CONTENT). Every row below is either on
the tab or carries a reason.

| Outline data point | Where it is in the export | On the tab |
|---|---|---|
| The 16 tile values (A1 to A6, P1 to P10) | PDF tiles, METRICS "Reporting Value" | The 16 tiles (4.2). Avg. percentage viewed keeps Dash's two decimals, as in "31.26%" (changed 2026-12-15, it read "31%") |
| The 16 change values | PDF line under each tile, METRICS "Difference" | Each tile's change, `outlineDelta`, whole percent, one decimal under 1% (so Subscribers' -0.31% reads "↓ 0.3%" where Dash prints "↓ 0%"), the kit's rule on every tab (4.2) |
| "-%" on a zero prior | PDF Comments tile, METRICS "-" | The kit's no-prior mark (4.2) |
| The 16 comparison values | METRICS "Comparison Value" (the PDF prints none) | Behind each change. Not printed, as on her dashboard |
| Reporting and comparison dates, time zone | PDF header, METRICS columns I, J, L, M | The month picker and "vs" label of the served month |
| The four daily series, every day | PDF graphs, GRAPHS sheet (one row per day per metric) | The four graphs, one point per reported day (4.4) |
| Unreported days ("-" in GRAPHS) | GRAPHS rows with no value | Gaps, never 0 (4.4) |
| Top performing list, its order | PDF page 3, CONTENT rows "Top Performing" | Top Performing Posts, same order (4.5) |
| Lowest performing list, its order | PDF page 4, CONTENT rows "Lowest Performing" | Lowest Performing Posts, same order (4.5) |
| Per card: thumbnail, length, Shorts or video icon | PDF cards | The kit card's image and badges (4.5) |
| Per card: date and time | PDF cards, CONTENT "Post Date" | New York date and time (4.5) |
| Per card: account avatar and name | PDF cards | From `data[brandId]` (4.5) |
| Per card: title and description | PDF cards, CONTENT "Caption" | The card's caption (4.5) |
| Per card: Avg. view duration, Engagements, Video views | PDF cards, CONTENT columns R, W, AD | The card's three metrics (4.5). The duration uses the tiles' pattern ("5m:49s"), not Dash's raw seconds ("349.00") |
| Per card: link | CONTENT "Post URL" | The card's link (4.5) |
| CONTENT "Dash Social URL" | xlsx only | Not shown: a link into Dash, which clients cannot open |
| CONTENT "Media Type", "Visibility" | xlsx only | Media type is the Shorts or video badge. Visibility is not shown |
| CONTENT per-video columns not on the cards: card clicks, impressions and click rate (and their teaser versions), subscribers gained and lost, watch time, premium watch time, premium views, likes, dislikes, comments, shares, added to playlist, avg percentage viewed | xlsx only, 17 columns | "More stats" on each card (4.5) |
| Brand, Platform, Sort By, Metric, tag columns | xlsx labels | The tab and section headings |
| "Organic + promoted", "Posts this period", "Activity this period" | PDF pills | Not shown as pills (section 2). Each tooltip says "Organic and promoted" |
| Section headings "All published posts" and "Video performance" | PDF pages 1 and 3 | The kit's own headings: "Data" over the six tiles, as on every tab, and the two list headings directly, with no extra heading above them |
| The grid button on each Posts tile | PDF pages 2 and 3 | Not shown: it opens Dash's own drill-down, which clients cannot open. The per-video numbers it leads to are on the cards and in More stats |
| The lists' sort control ("↓ Video views", "↑ Video views") | PDF pages 3 and 4 | Not shown as a control: the lists are always ranked by video views, as the outline's are (4.5) |

### 2b. Removed after the outline (Jasmine, 2026-12-16)

She looked at the tab on staging and asked for five elements to come off:

| Her words | Element |
|---|---|
| "Avg. View Duration and Watch Time from the top data set" | A3, A5 |
| "YouTube Avg. View Duration Over Time graph" | G2 |
| "From the Posts Published During Reporting Period [...] avg percentage viewed and dislikes" | P3, P7 |

This overrides every later section that counts them. The tab draws 45 of the 50 elements: four Data tiles, eight Posts
tiles and three graphs. The elements that share a name stay, since she named only the rows above: P2 and P4 in the Posts
row, C8 on each card, and Avg. Percentage Viewed, Dislikes and Watch Time in each card's More stats.

- **How.** Each of the five is marked `removed` in `OUTLINE` and left out where the tab draws (`drawnTiles`,
  `drawnGraphs`). Nothing else reads the mark. Removing the mark puts the element back.
- **The tiles request keeps all 16 metrics.** That one request is part of every stored month's key (4.6), so a shorter one
  would orphan stored months and pull their Posts numbers again, which keep growing (fact 5). The last day check of 4.6
  stays too: it proves P2, P4, C8 and the cards' watch time.
- **The removed graph's own request is no longer sent.** Its notes and its analysis box go with it. Their ids stay valid,
  and nothing was stored under them in any environment (read 2026-12-16).
- **No data is decided over the tiles shown:** four nulls in the Data row, eight in the Posts row.
- **PDF.** With the Data block down to one row, the first chart fitted under it on page 1 and its annotations ran onto
  page 2, as did every graph after it. A YouTube graph and its annotation list now print as one block, so they share a
  page unless they are taller than one. `strayAnnotationPages` (`e2e/export/pdf-check.ts`) checks a real PDF for it.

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
4. **Late days.** YouTube reports about two days late. A day not yet reported has no key at all in a GRAPH answer (the
   probe's in-progress window returned fewer day keys than days), so it is absent, not null, and the tiles count it as
   nothing. Every day of a finished month is present a few days later.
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

**The rule (Thomas, 2026-12-14).** The outline decides what the tab shows. The approved Organic Social tabs decide how it
looks. The YouTube tab is drawn by the same kit parts APFM's Instagram, Facebook and LinkedIn tabs draw today, in their
order, with their headings, cards, tiles, change arrows, analysis boxes and Insights and Recommendations. Nothing about
the look is new except a duration format (4.2) and one section label (4.3).

### 4.1 The channel

- `YOUTUBE` joins `CHANNELS` last (`lib/organic-social/metrics.ts:22`), label "YouTube" (`:25`).
- `DEFAULT_CHANNELS` stays the four (`:37`), so a client gets YouTube only by naming `youtube` in
  `dash_social_config.channels` (`resolveChannels`, `:45-49`). Renaissance has no allowlist and so never gets it.
- The tab entry `{ id: 'organic-youtube', label: 'YouTube', channel: 'YOUTUBE' }` goes after TikTok in
  `ORGANIC_SOCIAL_SUBSECTIONS` (`lib/constants.ts:243`), offered only when the allowlist names YouTube
  (`organicSocialSubsections`, `lib/constants.ts:294`).
- YouTube gets its own entry in `CHANNEL_COLOR` (`components/report-sections/organic-social/trends.tsx:27-33`), a new
  `CHART_COLORS.youtube` beside TikTok's, so its graphs do not take the Instagram fallback (`:34`). The value is picked
  from the kit palette in the plan and shown to Thomas at the dev look.
- **YouTube is not on Overview.** Overview's tiles need an engagement rate (`OVERVIEW_KPI_KEYS`, `metrics.ts:197`), and
  Dash has none for YouTube. Two filter points, both leaving YouTube out:
  1. `resolveTargets` (`metrics.ts:55-61`) with no channel (Overview) returns the client's channels without YouTube.
     Every Dash getter calls it (`followers.ts:34`, `trends.ts:26`, `headlines.ts:20`, `outline-headlines.ts:67`,
     `top-content.ts:157` and `:231`, `outline-media.ts:44`).
  2. KPI Check-In builds its cards from the tab list instead (`parts/kpi-check-in.tsx:60`,
     `organicSocialSubsections`), so it gets the same Overview channel filter there. Without it a YouTube tab would make
     the KPI sheet layout fail for the whole card set.
  A client that names YouTube sees the Overview, KPI Check-In included, it sees today.

### 4.2 Tiles (`PLATFORM_KPIS.YOUTUBE`)

`REPORTING_BASIS` is `byPost` (`metrics.ts:80`), so every YouTube spec gives the same metric in both basis columns. The
outline fixes the family per tile:

| Key | Label | Metric (both bases) | Format | Row |
|---|---|---|---|---|
| `followers` | Subscribers | `SUBSCRIBERS_TOTAL` | number | Data |
| `netNewFollowers` | Subscribers - Net New | `SUBSCRIBERS_NET_NEW` | number | Data |
| `avgViewDuration` | Avg. View Duration | `AVG_VIEW_DURATION` | duration | Data |
| `engagements` | Engagements | `ENGAGEMENTS` | number | Data |
| `watchTime` | Watch Time | `ESTIMATED_SECONDS_WATCHED` | duration | Data |
| `exposure` | Video Views | `VIEWS` | number | Data |
| `postVideoViews` | Video Views | `TOTAL_VIDEO_VIEWS` | number | Posts |
| `postAvgViewDuration` | Avg. View Duration | `TOTAL_AVG_VIEW_DURATION` | duration | Posts |
| `postAvgPercentViewed` | Avg. Percentage Viewed | `TOTAL_AVG_VIEW_PERCENTAGE` | percent | Posts |
| `postWatchTime` | Watch Time | `TOTAL_ESTIMATED_SECONDS_WATCHED` | duration | Posts |
| `postEngagements` | Engagements | `TOTAL_ENGAGEMENTS` | number | Posts |
| `likes` | Likes | `TOTAL_LIKES` | number | Posts |
| `dislikes` | Dislikes | `TOTAL_DISLIKES` | number | Posts |
| `comments` | Comments | `TOTAL_COMMENTS` | number | Posts |
| `shares` | Shares | `TOTAL_SHARES` | number | Posts |
| `playlistAdds` | Added to Playlist | `TOTAL_VIDEOS_ADDED_TO_PLAYLIST` | number | Posts |

- Labels use the title case the other tabs use. The Data row is YouTube's entry in `OUTLINE_DATA_ROWS`
  (`outline-layout.ts:70`). The Posts row is YouTube's `OUTLINE_BREAKDOWN_ROWS` entry
  (`outline-layout.ts:81`), drawn by the engagement breakdown part (`parts/engagement-breakdown.tsx:35`).
- **Values, changes and blanks follow the kit outline tiles exactly** (`parts/kit-tiles.tsx:65-85`): `num()` for
  numbers, two decimals for a percent (`pctTwo`, `lib/organic-social/format.ts`, YouTube only), whole-percent change (`wholeDelta`, `:78`),
  `outlineDelta` for the change (fact 7). A prior of 0 shows the kit's no-prior mark (`design/charts.tsx:22,145`), our
  form of the outline's "-%". Dislikes sets the kit tile's existing `invertDelta` (`design/charts.tsx:136,143`), so a
  fall reads green, as in the outline. Only the outline's compact numbers ("1.20M") are not carried over: our tiles
  print the full number (section 2).
- **`duration` is the one new format**, added to `KpiSpec.format` (`metrics.ts:89`) and to the kit tiles' value switch
  (`kit-tiles.tsx:40` and `:76`). Seconds in, the outline's pattern out: under a minute `42.5s` (one decimal, none when
  whole), under an hour `2m:5s`, under a day `5h:12m`, a day or more `3d:2h` (two largest units, whole, unpadded). The
  outline shows no value between an hour and a day and no single-digit unit, so `5h:12m` and `2m:5s` are unverified
  against Dash's own rendering.
- **Percents** (P3, and the rates in More stats) are the fraction times 100 with two decimals, as both exports print
  them (so `0.2512` reads `25.12%`, `1.2` reads `120.00%`). A value above 100% is shown as is. Every other channel keeps
  `pctCompact`. Changed 2026-12-15 (it was the whole percent), so every value matches the outline's.
- **Empty values.** Today `noData` covers the whole outline request (`outline-headlines.ts:31`) and a single null reads
  0 (`:35`). YouTube adds one new rule: the Posts row's "no data" is decided over its own ten metrics, so a month with
  no new videos shows the kit's no data card under the Posts label while the Data row keeps its values. This replaces
  the breakdown's "renders nothing on no data" (`engagement-breakdown.tsx:14`) for YouTube only. A single null in a row
  with values is a blank tile with no change, on YouTube only (changed 2026-12-15 from PR 779's review: it read 0, so a
  number Dash had not sent drew as a real 0, down 100%). A Data row of six nulls is the no data card. Every other channel
  still reads 0 (`CHANNELS_BLANK_NULL`, `metrics.ts`).
- **Tooltips.** Jasmine's metric appendix has no YouTube rows (`metric-definitions.ts:1-22`), so each YouTube tile's
  tooltip is Dash's own metric description (saved privately with the docs read on 2026-12-14), in plain words, ending
  "Organic and promoted." Wording goes to Thomas at the dev look.
- **Lock completeness.** `SUBSCRIBERS_TOTAL` and `SUBSCRIBERS_NET_NEW` join `ACCOUNT_METRICS`
  (`locking-client.ts:29`), as `TOTAL_FOLLOWERS` and `NET_NEW_FOLLOWERS` are there today: a connected channel always
  reports them, so a null blocks the lock. On YouTube a null in any Data tile does (4.6), except an average view duration
  in a month with 0 views.

### 4.3 Layout: APFM's platform tab, as it is

YouTube uses the composition every platform tab reads, `organic-social:platform` (`index.tsx:174`), with APFM's pinned
kit parts in APFM's order. No new composition key and no layout write. Each part does on YouTube what it does on
Instagram, with YouTube's data:

| APFM's order | Part (pinned) | On YouTube | Outline |
|---|---|---|---|
| 1 | ytd-review@5 | Draws nothing: the outline has no year to date and the team's YTD sheet has no YouTube column | none |
| 2 | platform-headlines@4 | The Data block: "Data" label, the six Data tiles | A1 to A6 |
| 3 | follower-graph@3 | Three graph cards: "YouTube Subscribers Net New Over Time", "YouTube Avg. View Duration Over Time", "YouTube Video Views Over Time", each with notes and its analysis box | G1, G2, G3 |
| 4 | engagement-trend@3 | "YouTube Engagements Over Time", daily engagements, notes and its box | G4 |
| 5 | engagement-breakdown@2 | The Posts row, under a label in the Data block's style, "Posts Published During Reporting Period" (the outline's page 2 heading) | P1 to P10 |
| 6 | top-content@4 | "Top Performing Posts" then "Lowest Performing Posts" (the outline's words), the kit post cards | V1, V2 |
| then | commentary@2, recommendations@2 | As on every tab | approved design |

- **Why the extra graphs sit in the follower graph part.** The outline's order is net new, avg view duration, video
  views, engagements. The follower graph part comes right before the engagement graph in APFM's order, so drawing the
  channel's extra daily graphs after its own keeps that order with no layout change. A code map lists them
  (`EXTRA_DAILY_GRAPHS.YOUTUBE`: avg view duration, video views). Every other channel has none, so its follower graph is
  unchanged. Each extra graph is its own kit chart card, its own export block, its own analysis box.
- **Titles.** The graph titles are the outline's, with the channel name in front as every tab's graph title has
  (`parts/follower-graph.tsx:79`). Today's follower graph title rule stays for every other channel.
- **Notes, hides and peaks on all four graphs,** as on the other tabs' graphs. `AnnotationChart`
  (`lib/organic-social/annotations.ts:45`) gains `avg-view-duration` and `video-views`. The posts behind a graph's
  peaks come from the YouTube posts getter (4.5): on YouTube `graphPosts` (`lib/organic-social/graph-posts.ts:13-14`)
  reads it instead of `fetchTopContentFrozen`, so the tab sends one CONTENT request in all.
- **The Posts label** is the only new piece of markup: an optional heading per channel on the breakdown row
  (`OUTLINE_BREAKDOWN_HEADING.YOUTUBE`), drawn with the Data label's class (`kit-tiles.tsx:30,92`). No other channel
  has one. The two "Video Views" tiles are told apart by it, as in the outline.
- **The year to date part draws nothing on YouTube** by a per-channel rule the plan places in ytd-review@5, @6 and the
  versions they fall back to. Renaissance's YTD (@4 and @6) is untouched for its own channels.
- **Kit.** The tab follows `kitActive` (`design-from.ts:25-28`) like every tab. The YouTube tab must never draw a month
  in the old look, since the old parts were never built for it, so its first month is the later of
  `channelStartMonth.youtube` and `designFrom` (4.6). For APFM both are November 2026.
- **Analysis boxes.** YouTube's box ids are listed per channel instead of from the `CHANNELS` flatMap
  (`chart-boxes.ts:30-37`): `youtube:followers`, `youtube:avg-view-duration`, `youtube:video-views`,
  `youtube:engagements`. `ChartKind` (`:15`) gains `avg-view-duration` and `video-views`, and the box labels follow the
  graph titles (YouTube's entries beside `KIND_LABEL`, `:62-67`, so `youtube:followers` reads "Subscribers Net New Over
  Time", not "Follower Growth Graph"). YouTube gets no year to date ids and no `overview:kpi-youtube` (4.1), so
  `kpi-kit.tsx:28-29` never meets it. Every existing id keeps its place: the list grows from 26 to 30 with the four
  appended (`chart-boxes.test.ts:7`). The Insights and Recommendations views iterate `CHANNELS`
  (`lib/commentary/views.ts:105`, `:114`), so YouTube adds its two, and `lib/commentary/views.test.ts:154` moves from
  56 to 58 on purpose.
- **Export.** No new part version, so `EXPORT_LAYOUT` (`parts/export-layout.ts:12-35`) keeps its entries. Each extra
  graph card and the Posts label with its row are their own export blocks, as each kit graph and tile row is.
  **Added 2026-12-15, YouTube only:** 12px under the "Data" and Posts labels, which the kit's own `margin: 0` had closed; a
  tile row whose longest value does not fit its tile is drawn at one smaller size (`fittedValueSize`,
  `parts/kit-tiles.tsx`), because a watch time of four-digit days ran past the tile's padding; the printed "Annotations"
  title stays small and each entry carries its own space, so a list that runs onto another page does not start flush at
  its edge. Other channels have the same labels and lists and are not changed here.

### 4.4 Graphs

- One GRAPH request per graph, `DAILY`, the window the part already uses (the follower graph's UTC month,
  `followers.ts:36`). Fact 3: every window gives the same YouTube numbers, so no window code changes.
- **An unreported day is a gap.** Unreported days are absent keys (fact 4), and a day present with a null value is
  treated the same. YouTube's graphs draw reported values only, never a filled 0, on all four graphs (a 0 would be wrong
  for an average). Every other channel's gap rule (`followers.ts:64`) is unchanged.
- The avg view duration graph's axis and labels use the duration format. Net new can go below zero.

### 4.5 Posts

- **A separate YouTube getter.** The shared `fetchTopContent` sorts by engagements (`top-content.ts:203`) and the
  post types carry no YouTube fields (`content-types.ts:15-31`, `lib/dash-social/types.ts:53-73`), so YouTube gets its
  own getter: one CONTENT request, `TOTAL_VIDEO_VIEWS`, `sort_order` DESC, limit 500, the same client, cache and lock.
  `getContent` (`lib/dash-social/client.ts:113-126`) gains an optional `sortOrder`, left out of the query and the
  params when unset, so every existing CONTENT request and lock key is byte for byte the same (pinned by a test). The
  probe proved DESC matches the outline's top list. Lowest is the same answer reversed, so no second request. Its post
  type holds views, engagements, avg view duration, length, Shorts flag, title and description, publish time (UTC,
  shown in New York to the minute), thumbnail, link, and the brand's name and avatar from `data[brandId]`.
  `ContentResponse` gains `data[brandId]` as an optional field, a type change only. The five
  `Record<DashChannel, …>` maps in `content-types.ts` (`:44`, `:64`, `:108`, `:128`, `:156`) and the `subObject` switch
  (`top-content.ts:78-85`) get YouTube entries so they compile, read only by the YouTube getter.
- **Counts.** Six in each list, the number Dash's dashboard shows, so no video the outline would list is dropped. The
  kit card grid wraps them as it wraps any count. With six or fewer videos both lists show all of them, in opposite
  orders. Ties keep Dash's order.
- **The card is the kit post card** with YouTube's three metrics (Avg. View Duration in the duration format,
  Engagements, Video Views) in place of Effectiveness, Engagement Rate, Engagements and Views
  (`components/report-sections/organic-social/post-card.tsx`). If the kit card names its metrics in code, it gains an
  optional metrics list whose default is today's, so no other tab changes. A length badge (`m:ss`) and a Shorts icon go
  where the kit card puts media badges.
- **More stats (Thomas, 2026-12-14).** Each card has a "More stats" section under its three metrics, holding the 17
  numbers Jasmine's xlsx has for every video and the dashboard card does not show, in the xlsx's order:

  | Label | Field on `youtube` | Format |
  |---|---|---|
  | Card Click Rate | `card_click_rate` | percent |
  | Card Clicks | `card_clicks` | number |
  | Card Impressions | `card_impressions` | number |
  | Card Teaser Click Rate | `card_teaser_click_rate` | percent |
  | Card Teaser Clicks | `card_teaser_clicks` | number |
  | Card Teaser Impressions | `card_teaser_impressions` | number |
  | Subscribers Gained | `subscribers_gained` | number |
  | Subscribers Lost | `subscribers_lost` | number |
  | Watch Time | `est_seconds_watched` | duration |
  | Premium Watch Time | `est_premium_seconds_watched` | duration |
  | Likes | `likes` | number |
  | Dislikes | `dislikes` | number |
  | Premium Views | `premium_views` | number |
  | Comments | `comments` | number |
  | Shares | `shares` | number |
  | Added to Playlist | `videos_added_to_playlist` | number |
  | Avg. Percentage Viewed | `avg_view_percentage` | percent (fraction times 100) |

  All 17 fields are on the same CONTENT answer, so no new request. A read-only probe (2026-12-14, private) matched 11 of
  them exactly against the xlsx for every video in its window, and found all six card fields present and equal (every
  video in that window has no card activity, so they are all zero there). **Settled 2026-12-15:** the two card click
  rates arrive as fractions. On all 70 channel days with card clicks in the 24 months read, the rate equals clicks over
  impressions, so the contract refuses anything above 1 (4.8).
  On screen the section is closed by default and opens with one click, so the cards keep the approved look at a glance.
  In the PDF export it prints open, so no number is hidden on paper. It uses the card's own label and value row style.
  **Changed 2026-12-15:** in the PDF export only, the thumbnail prints 16:9 instead of 4:3 and the 17 rows sit without
  extra space. At 4:3 a row of cards was 790px on a 739px page, so each row left its last lines on a page of their own.
  The thumbnail is asked for by width alone, so a 16:9 one prints whole: the image service answers a 16:9 crop with a shape
  of its own (480x270 came back 480x300), which cut words off the sides. A long web address in a caption wraps.
  Dash sends a Short's thumbnail 16:9 too, never vertical (every video of 25 months read 2026-12-15). About 2% of videos
  have a 4:3 one. The 16:9 box still fills, so those lose their top and bottom, which on most is only black bars or
  YouTube's grey placeholder. Fitting the whole 4:3 image instead would print the black bars.
  A field Dash sends as null reads the kit's blank mark, never a made-up 0. One it leaves out breaks the contract (4.8).
- A month with no videos shows the kit's empty state in both lists.

### 4.6 Months

- **First month.** A new optional key, `dash_social_config.channelStartMonth` (`{ "youtube": "2026-11" }`). The YouTube
  tab is offered only to a client on locked months (`hasReportingMonths`) with a valid `designFrom`, because the kit
  needs a served month (`design-from.ts:25-28`). Its first month is the later of `channelStartMonth.youtube` and
  `designFrom`. A served month before that shows the kit's no data card, "YouTube reporting starts with November 2026.",
  and sends no Dash request. Without the key, `designFrom` is the first month. The guarded config write refuses a client
  that is not on locked months or has no valid `designFrom`.
- **November's change** compares with October as Dash returns it, the same as the first month of every other tab.
- **Locks.** YouTube requests get their own lock keys. No existing request changes, so `lock-key-pin.test.ts` is
  untouched.
- **A short month never locks.** A YouTube month is complete once its net new subscribers GRAPH answer (the follower
  graph's own request, UTC month) holds the month's last day. That request locks only when its own answer holds the
  last day. Every other YouTube request for that month is stored only if that GRAPH request is already stored, which
  the locking client checks in the lock store. Otherwise it is served live and not stored, logged
  `lock skipped (youtube month incomplete)` with the slug and month, and the next view or the lock sweep (lock day to
  two days after, `lock-sweep.ts:15,29`) tries again. A lock store read failure throws, as every lock read does. YouTube
  only.
- **A short total never locks (added 2026-12-15, PR 779's review).** The net new graph proves the last day for
  subscribers alone, and Dash's metrics need not arrive together. Each graph already waits for its own last day. The
  tiles and the video list are totals, so they can be short with nothing in them to show it. They are stored only once
  the month's Video Views and Engagements graphs are stored too (`youtubeMonthProofParams`, read before the capture).
  So a month locks over up to three renders:
  the net new graph, then the other graphs, then the tiles and the list. The sweep runs hourly over three days, which
  leaves room. A channel with no views at all on a month's last day may stay live, logged, never locked short.
- **Watch Time and Avg. View Duration are proven too (added 2026-12-15, issue 786).** Watch Time has no graph, and the
  average's last day can rightly be null, so no stored graph proves either. Right before it captures the tiles or the
  list, the locking client asks Dash for the month's days of Views, Avg. View Duration and Watch Time in one request
  (`youtubeTotalsProofParams`), fresh. The last day must hold all three, or 0 views, where a blank is real. If not, or if
  that request fails, the page shows live numbers, nothing is stored and a line is logged. The request is never drawn or
  stored. On 24 finished months of APFM's channel (read 2026-12-15) it passes every month, and the Watch Time tile equals
  the sum of its days.

### 4.8 The data contract (strict, enforced)

Thomas's bar (2026-12-14): the tab maps exactly what Jasmine built, every tile she had, under a strict contract. The
contract follows the AEO tab's pattern, the repo's one enforced contract: a TypeScript file is the single source of
truth, a runtime gate enforces it, and a YAML copy for contract-core is generated from it with a test that fails on drift
(`lib/organic-social/aeo-informed/contract.ts:1-5`, `contract-yaml.test.ts:21-30`,
`docs/contracts/aeo-informed-social/README.md`). contract-core is Python and cannot run in the app, so the gate is ours.

**`lib/organic-social/youtube/contract.ts`** holds, closed and in outline order:

1. **`OUTLINE`**: one entry per element of Jasmine's dashboard, 50 in all. Each entry has its id, the outline's exact
   words (as printed in her PDF), the label we draw, where it sits in her exports (PDF page, xlsx sheet and column), the
   Dash source (metric name and report type, or post field), the unit, the format, the section and the order. Every
   YouTube tile spec, outline row, graph, post card field and More stats row is built from this list, never typed a
   second time.

   | Ids | Elements | Count |
   |---|---|---|
   | A1 to A6 | All published posts tiles (section 2) | 6 |
   | G1 to G4 | Daily graphs (section 2) | 4 |
   | P1 to P10 | Posts published during reporting period tiles (section 2) | 10 |
   | V1, V2 | Top and lowest performing posts, ranked by `TOTAL_VIDEO_VIEWS` | 2 |
   | C1 to C11 | Card fields: thumbnail, length, Shorts or video, date and time, avatar, account name, title and description, Avg. view duration, Engagements, Video views, link | 11 |
   | M1 to M17 | More stats rows (4.5) | 17 |

2. **`RAW`**: the Dash answers the tab reads, each field the tab uses with its kind (number, string, boolean, date),
   nullability and bounds. Counts and durations are 0 or more, except net new subscribers, engagements, likes and
   dislikes, which Dash sends below 0 on a day viewers take back more than they give (seen in real finished months,
   read 2026-12-15). The two card click rates are fractions from 0 to 1, and a
   percentage viewed is 0 or more with no upper bound. The brand checked is the brand asked for, a date must be a real
   day, a graph must hold the metric asked for under `ALL_CHANNELS` with every day inside the month, the videos must come
   most viewed first, and every More stats field must be there (null allowed). Three answers: the tiles' `TOTAL_GROUPED_METRIC` (the 16 metrics under the brand), the four
   `GRAPH` series (date key to number or null), and the `CONTENT` posts (the `youtube` fields C and M read, plus
   `source_created_at`, `image.sizes` and `data[brandId].name` and `.avatar`). Raw answers are open: Dash may add keys.
3. **`OUTPUTS`**: the shapes the parts draw (the Data row, the Posts row, a graph series, a video card with its More
   stats), closed: a missing or extra field is a violation.
4. **`CONTRACT_VERSION`**, part of every YouTube lock key, as the AEO tab's is (CLAUDE.md, AEO lock key entry), so a
   contract change never reads an answer stored under an older shape.

**The gate (`lib/organic-social/youtube/gate.ts`) runs in enforce mode on every answer before a part draws it.** New
channel, nothing to protect, so no observe period. A violation shows that part's kit error card, logs
`[organic-social] youtube contract violation` with the slug, part, element id, field and rule (never the brand id or a
value), and is never locked (it never reaches the store). The other parts draw. A field Dash sends as null reads the kit's
blank mark. A field it leaves out is a violation, the thumbnail aside (a card without its picture shows it).

**Generated YAML** in `docs/contracts/youtube-tab/` (contract.yaml, a schema per answer and output, a README), from
`scripts/gen-youtube-contract.ts`, as the AEO tab's (`scripts/gen-aeo-contract.ts`). Public repo: element ids, names,
Dash metric names and rules only, never a number or brand id.

**What makes it strict (each is a test, written first):**

1. **Pinned outline.** `OUTLINE` equals a pinned list of the 50 ids with the outline's exact words and Dash sources.
   Removing, renaming or reordering an element fails.
2. **One source.** `PLATFORM_KPIS.YOUTUBE`, the YouTube Data and Posts rows, the graph list, the card fields and the
   More stats rows are each derived from `OUTLINE`, and a test proves each derived list equals its slice of it.
3. **Every element drawn, nothing extra.** A render test on a recorded APFM-shaped answer (synthetic numbers) walks the
   YouTube tab and finds all 50 elements by label, in order, and no other tile, graph or card row.
4. **Every RAW rule rejects.** For each rule a sample that breaks it fails the gate, as `contract.test.ts` does for AEO.
5. **YAML in sync.** The committed YAML equals what `contract.ts` generates, no stray file.
6. **Golden match (private, read-only, before staging).** For Jasmine's own week, the getters' output for every one of
   the 50 elements equals her PDF and xlsx: tile values and changes, every graph day, both lists in order, every card
   field, every More stats number. This also settles the card click rate unit (4.5). It runs again on November before
   production.

### 4.7 Config writes (not part of the code PR)

APFM staging, then production, each on Thomas's go with a guarded script: append `youtube` to
`dash_social_config.channels` and set `channelStartMonth.youtube` to `2026-11`. Nothing else. Production waits for
Jasmine's approval on staging.

**Required part versions, checked before any client gets `youtube`** (added 2026-12-15, PR 779's review). The client's
platform tab order in that database must read the parts of 4.3: `platform-headlines@4`, `follower-graph@3`,
`engagement-trend@3`, `engagement-breakdown@2`, `top-content@4`, and `ytd-review` at a version that draws nothing on
YouTube. The default platform template does not (`platform-headlines@1`, `follower-graph@1`, `engagement-trend@1`,
`top-content@2`). Those older versions never show an unchecked number: the tiles and posts getters refuse YouTube, the
old follower graph asks for a metric outside the contract, and the old engagement graph is checked but asks for another
window, so the tiles would stay live and never lock. The client sees error cards, so this is a step, not a suggestion.

## 5. Failure handling

| Case | Behaviour |
|---|---|
| The tiles request fails | The Data block and the Posts row show the kit error card (`parts/shared.tsx`), as other tabs. The rest renders. |
| One graph request fails | That graph card shows its error card. The other graphs render. |
| The posts request fails | Both lists show the error card. |
| A Dash 4xx | Same as a failure, logged with the slug, channel and part, never the brand id. |
| The allowlist lacks YouTube | No YouTube tab. A direct link falls back to the client's first tab (`resolveOrganicSubsection`, `lib/constants.ts:310-313`). |
| No YouTube connected in Dash | Tiles show the no data card, graphs and lists show the empty state. Logged with the slug and part, never stored. Dash marks it: the brand's entry lists YOUTUBE in `disconnected_channels`, each tile metric is `{ YOUTUBE: { value: null } }`, a graph has no `data.metrics`, and the video list is empty (five brands, 2026-12-15). The same shapes without that mark break the contract. |
| A month before the first month | The "starts with" card, no request. |
| A malformed `channelStartMonth` | Logged with the slug, ignored (`designFrom` decides). |
| An answer breaks the contract | That part's error card, logged with slug, part, element and rule, never locked (4.8). |
| Lock store outage | As every tab: the locking client throws and the part shows its error card. |

## 6. Edge cases

| # | Case | Expected |
|---|---|---|
| E1 | Net new negative this month | Shown with a minus sign. |
| E2 | Net new negative last month | The arrow follows the direction (`outlineDelta`). |
| E3 | A prior of 0 | No change shown, as on every kit tile. |
| E4 | Percentage viewed above 100% | Shown as is. |
| E5 | The in-progress month's last days not yet reported | Graphs stop at the last reported day. Tiles show what Dash has. |
| E6 | A finished month's last day still missing on lock day | Not stored. Retried. |
| E7 | No new videos in the month | Posts row shows no data under its label. Lists empty. Data row unaffected. |
| E8 | A video with 0 views | Listed, first in Lowest. |
| E9 | More than 500 videos in a month | The lists rank the 500 Dash returns, logged with the slug and month. |
| E10 | Duration under a second, exactly a minute | `0.4s`, `1m:0s`. |
| E11 | Renaissance and every client without `youtube` | No change: tabs, Overview, requests, lock keys, rendered pages. |
| E12 | A day, or a month, of negative engagements, likes or dislikes | Shown with a minus sign, and the month still locks. |
| E13 | A metric Dash sends as null | A blank tile with no change. Never stored if it is a Data tile. |
| E14 | Views reach the last day after subscribers do | Nothing that totals views is stored until the Views graph holds the last day. |
| E15 | Watch time, or the average view duration, reaches the last day after views do | The tiles and the list stay live until both are in. |
| E16 | A connected account is lost in Dash | No data on live months, logged. Months already stored keep their numbers. |

## 7. Tests (written before the code)

1. `PLATFORM_KPIS.YOUTUBE`: the 16 specs, in order, same metric both bases. Data and Posts rows list them as above.
2. The YouTube tile request is pinned (its metrics and shape).
3. Duration: `42.5` is `42.5s`, `42` is `42s`, `125.4` is `2m:5s`, `18720` is `5h:12m`, `266400` is `3d:2h`, plus E10.
4. Percent: `0.2512` reads `25.12%`, `1.2` reads `120.00%`, on YouTube only.
5. Kit tiles: a YouTube duration tile renders the duration string, every other tile's rendering is unchanged.
6. Changes E1 to E3 on YouTube tiles through the kit tile, the no-prior mark on a zero prior, Dislikes inverted.
7. Empty values: all ten Posts metrics null gives the no data card under the label, one null is a blank
   tile, all six Data metrics null gives the Data card.
8. Graphs: absent and null days draw no point on all four. Instagram's net new graph still fills 0.
9. Follower graph part on YouTube draws three cards in order with the outline's titles, each with notes and its box.
   On Instagram it draws one, unchanged.
10. YTD parts draw nothing on YouTube, and the tab leaves the part out, so no empty slot adds a gap. They are unchanged on every other channel, Renaissance's @4 and @6 included.
11. Posts getter: its request (DESC, limit 500), top and lowest from one answer, six each, the four-video case, empty
    month, ties, more than 500 logged. An existing channel's CONTENT request and lock key are unchanged (no
    `sort_order`). A YouTube tab sends one CONTENT request in all (graph peaks included).
12. Post card: YouTube metrics, length `12:34` from 754, Shorts icon from `is_short`, New York time from UTC, link,
    brand name and avatar. The card on Instagram is unchanged.
13. Posts label shows on YouTube only.
14. Overview: a client naming YouTube makes no YouTube request and draws the same Overview and KPI Check-In.
15. First month: before, on and after, the later of key and `designFrom`, absent, malformed, no request before it,
    no tab without locked months or a valid `designFrom`.
16. Lock: a null subscriber metric blocks a lock. The net new GRAPH locks only with the last day. Other YouTube requests
    are not stored until it is, and are logged. The tiles and the list also wait for the Views and Engagements graphs,
    and for the last day of Watch Time and Avg. View Duration. A failed proof request shows live numbers.
17. Lock keys: `lock-key-pin.test.ts` untouched and green, a new pin for a YouTube month's keys.
18. Chart boxes: exactly the four YouTube ids appended with their labels, no YTD or Overview KPI id for YouTube.
    Commentary views grow by exactly two.
19. Failures: each row of section 5, including no YouTube connected and the 4xx log carrying no brand id.
20. Allowlist and Renaissance: no YouTube tab without the key, and Renaissance's pages byte-identical before and after
    (the existing golden tests and the read-only Renaissance fingerprint probe).
21. Export: a YouTube tab's PDF keeps each graph card and the Posts label with its row whole; its 16:9 thumbnails are
    whole, its values inside their tiles, its badge icons 12px, and an annotation list on a second page has room above it.
22. Golden data check (private, read-only, before staging): the getters reproduce Jasmine's export for its own week,
    every tile, point and post row.
23. More stats: the 17 rows in order with their formats, closed on screen, open in the PDF, a null field blank, and
    the card on every other channel unchanged. In the PDF a row of cards fits one page (measured 698px of
    739px, `splitCardPages` in `e2e/export/pdf-check.ts` checks a real PDF).
24. Coverage: a test per row of section 2a that is on the tab, run against a recorded answer.
25. Contract: the six strictness tests of 4.8, and the gate's failure row in section 5.

## 8. Out of scope

- Metrics Dash has that neither export holds: Shorts versus long-form splits (`MULTI_METRIC_MEDIA_TYPE`) and the rest
  of Dash's YouTube catalogue.
- A year to date block for YouTube, and YouTube in the KPI or YTD sheets.
- Joy of Life and UHG: config only, once YouTube is connected for them in Dash (Joy of Life's brand returns no YouTube
  data today, and UHG is not onboarded).

## 9. Decisions for Thomas

Settled 2026-12-14 (Thomas: "good with whatever the plan has, as long as all of the data points from the outline ...
are all accounted for"): the approved look on presentation, six videos per list, duration format on the cards,
November compared with October.

5. **Settled.** The 17 per-video numbers in the xlsx go in a "More stats" section on each card (Thomas, 2026-12-14).
