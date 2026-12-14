# Organic Social: YouTube tab (design)

Status: draft, 2026-12-14. Branch `feat/os-youtube-tab` off `dev`.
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
each tile's tooltip says so instead. The xlsx's per-post sheet carries more columns (subscribers gained and lost,
premium, cards and more) than the dashboard's cards show. The tab follows the dashboard's cards.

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
  Dash has none for YouTube. The one filter point is `resolveTargets` (`metrics.ts:55-61`): with no channel (Overview)
  it returns the client's channels without YouTube. Every Organic Social getter calls it (`followers.ts:34`,
  `trends.ts:26`, `headlines.ts:20`, `outline-headlines.ts:67`, `top-content.ts:157` and `:231`,
  `outline-media.ts:44`), so Overview's tiles, graphs, top content and KPI Check-In never request or draw YouTube. A
  client that names YouTube sees the Overview it sees today.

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

- Labels use the title case the other tabs use. The Data row is YouTube's outline rows (`outline-layout.ts`, the
  `OutlineRow` lists read by `outlineSpecsFor`, `:103`). The Posts row is YouTube's `OUTLINE_BREAKDOWN_ROWS` entry
  (`outline-layout.ts:81`), drawn by the engagement breakdown part (`parts/engagement-breakdown.tsx:35`).
- **Values, changes and blanks follow the kit outline tiles exactly** (`parts/kit-tiles.tsx:65-85`): `num()` for
  numbers, `pctCompact` for percent, whole-percent change (`wholeDelta`, `:78`), `outlineDelta` for the change
  (fact 7), no change shown when the prior is 0 or absent, the standard arrow colours on every tile. The outline's
  compact numbers, its "-%" and its inverted colour on Dislikes are not carried over (reasoned omission, section 2).
- **`duration` is the one new format**, added to `KpiSpec.format` (`metrics.ts:89`) and to the kit tiles' value switch
  (`kit-tiles.tsx:40` and `:76`). Seconds in, the outline's pattern out: under a minute `42.5s` (one decimal, none when
  whole), under an hour `2m:5s`, under a day `5h:12m`, a day or more `3d:2h` (two largest units, whole, unpadded). The
  outline shows no value between an hour and a day and no single-digit unit, so `5h:12m` and `2m:5s` are unverified
  against Dash's own rendering.
- **Percent for P3** uses the kit's `pctCompact` on the fraction times 100. A value above 100% is shown as is.
- **Empty values.** As every outline tile (`outline-headlines.ts:31-35`): a row whose metrics are all null is that row's
  "no data" state, and a single null in a row with values reads 0. The Posts row's "no data" is decided over its own ten
  metrics, so a month with no new videos shows the kit's no data card under the Posts label while the Data row has
  values. This replaces the breakdown's "renders nothing on no data" (`engagement-breakdown.tsx:14`) for YouTube only.
- **Tooltips.** Jasmine's metric appendix has no YouTube rows (`metric-definitions.ts:1-22`), so each YouTube tile's
  tooltip is Dash's own metric description (saved privately with the docs read on 2026-12-14), in plain words, ending
  "Organic and promoted." Wording goes to Thomas at the dev look.
- **Lock completeness.** `SUBSCRIBERS_TOTAL` joins `ACCOUNT_METRICS` (`locking-client.ts:29`): it is never null for a
  connected channel, so a null blocks the lock as Total Followers does. `SUBSCRIBERS_NET_NEW` does not join (it is null
  on an account's first days, as Net New Followers is not listed today).

### 4.3 Layout: APFM's platform tab, as it is

YouTube uses the composition every platform tab reads, `organic-social:platform` (`index.tsx:174`), with APFM's pinned
kit parts in APFM's order. No new composition key and no layout write. Each part does on YouTube what it does on
Instagram, with YouTube's data:

| APFM's order | Part (pinned) | On YouTube | Outline |
|---|---|---|---|
| 1 | ytd-review@5 | Draws nothing: the outline has no year to date and the team's YTD sheet has no YouTube column | none |
| 2 | platform-headlines@4 | The Data block: "Data" label, the six Data tiles | A1 to A6 |
| 3 | follower-graph@3 | The follower graph card with net new subscribers, then the two YouTube graph cards below it, each with its analysis box | G1, G2, G3 |
| 4 | engagement-trend@3 | The engagement graph card with daily engagements | G4 |
| 5 | engagement-breakdown@2 | The Posts row, under a label in the Data block's style, "Posts Published During Reporting Period" | P1 to P10 |
| 6 | top-content@4 | "Top Performing Videos" then "Lowest Performing Videos", the kit post cards | V1, V2 |
| then | commentary@2, recommendations@2 | As on every tab | approved design |

- **Why the extra graphs sit in the follower graph part.** The outline's order is net new, avg view duration, video
  views, engagements. The follower graph part comes right before the engagement graph in APFM's order, so drawing the
  channel's extra daily graphs after its own keeps that order with no layout change. A code map lists them
  (`EXTRA_DAILY_GRAPHS.YOUTUBE`: avg view duration, video views). Every other channel has none, so its follower graph is
  unchanged. Each extra graph is its own kit chart card, its own export block, its own analysis box.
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
  `youtube:engagements`. `ChartKind` (`:15`) gains `avg-view-duration` and `video-views`. YouTube gets no year to date
  ids and no `overview:kpi-youtube` (4.1), so `kpi-kit.tsx:28-29` never meets it. Every existing id keeps its place: the
  list grows from 26 to 30 with the four appended, and the tests that pin it
  (`chart-boxes.test.ts:7`, `lib/commentary/views.test.ts:150`) change on purpose by exactly those four.
- **Export.** No new part version, so `EXPORT_LAYOUT` (`parts/export-layout.ts:12-35`) keeps its entries. Each extra
  graph card and the Posts label with its row are their own export blocks, as each kit graph and tile row is.

### 4.4 Graphs

- One GRAPH request per graph, `DAILY`, the window the part already uses (the follower graph's UTC month,
  `followers.ts:36`). Fact 3: every window gives the same YouTube numbers, so no window code changes.
- **An unreported day is a gap.** Unreported days are absent keys (fact 4). YouTube's graphs draw the reported days
  only. The chart carries no point for a missing day, in the in-progress month or anywhere. Every other channel's gap
  rule (`followers.ts:64`) is unchanged.
- The avg view duration graph's axis and labels use the duration format. Net new can go below zero.

### 4.5 Posts

- **A separate YouTube getter.** The shared `fetchTopContent` sorts by engagements (`top-content.ts:203`), `getContent`
  sends no `sort_order` (`lib/dash-social/client.ts:113-126`), and the post types carry no YouTube fields
  (`content-types.ts:15-31`, `lib/dash-social/types.ts:53-73`). Changing them would change every channel's request, so
  YouTube gets its own getter: one CONTENT request, `TOTAL_VIDEO_VIEWS`, `sort_order` DESC, limit 500, the same
  client, cache and lock. The probe proved this order matches the outline's top list. Lowest is the same answer
  reversed, so no second request. Its post type holds views, engagements, avg view duration, length, Shorts flag,
  title and description, publish time (UTC, shown in New York to the minute), thumbnail, link, and the brand's name and
  avatar from `data[brandId]`. `ContentResponse` gains `data[brandId]` as an optional field, a type change only.
- **Counts.** Five in each list, as the other tabs' Top 5 (APFM's top content threshold is 5). Dash's dashboard showed
  up to six by default. With five or fewer videos both lists show all of them, in opposite orders. Ties keep Dash's
  order.
- **The card is the kit post card** with YouTube's three metrics (Avg. View Duration in the duration format,
  Engagements, Video Views) in place of Effectiveness, Engagement Rate, Engagements and Views
  (`components/report-sections/organic-social/post-card.tsx`). If the kit card names its metrics in code, it gains an
  optional metrics list whose default is today's, so no other tab changes. A length badge (`m:ss`) and a Shorts icon go
  where the kit card puts media badges.
- A month with no videos shows the kit's empty state in both lists.

### 4.6 Months

- **First month.** A new optional key, `dash_social_config.channelStartMonth` (`{ "youtube": "2026-11" }`). The YouTube
  tab's first month is the later of it and `designFrom`. For a served month (or, for a client without locked months, a
  range whose last day falls) before that, the tab shows the kit's no data card, "YouTube reporting starts with November
  2026.", and sends no Dash request. Absent key: `designFrom` alone decides. Other channels never read the key.
- **November's change** compares with October as Dash returns it, the same as the first month of every other tab.
- **Locks.** YouTube requests get their own lock keys. No existing request changes, so `lock-key-pin.test.ts` is
  untouched.
- **A short month never locks.** Before storing any YouTube request for a finished month, the locking client reads the
  month's net new subscribers GRAPH answer, through the same cache. If the month's last day is absent, the request is
  served live and not stored, logged `lock skipped (youtube last day missing)` with the slug and month. The next view
  or the lock sweep (lock day to two days after, `lock-sweep.ts:15,29`) tries again. YouTube only.

### 4.7 Config writes (not part of the code PR)

APFM staging, then production, each on Thomas's go with a guarded script: append `youtube` to
`dash_social_config.channels` and set `channelStartMonth.youtube` to `2026-11`. Nothing else. Production waits for
Jasmine's approval on staging.

## 5. Failure handling

| Case | Behaviour |
|---|---|
| The tiles request fails | The Data block and the Posts row show the kit error card (`parts/shared.tsx`), as other tabs. The rest renders. |
| One graph request fails | That graph card shows its error card. The other graphs render. |
| The posts request fails | Both lists show the error card. |
| A Dash 4xx | Same as a failure, logged with the slug, channel and part, never the brand id. |
| The allowlist lacks YouTube | No YouTube tab. A direct link falls back to the client's first tab (`resolveOrganicSubsection`, `lib/constants.ts:310-313`). |
| No YouTube connected in Dash | Tiles show the no data card, graphs and lists show the empty state. |
| A month before the first month | The "starts with" card, no request. |
| A malformed `channelStartMonth` | Logged with the slug, ignored (`designFrom` decides). |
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

## 7. Tests (written before the code)

1. `PLATFORM_KPIS.YOUTUBE`: the 16 specs, in order, same metric both bases. Data and Posts rows list them as above.
2. The YouTube tile request is pinned (its metrics and shape).
3. Duration: `42.5` is `42.5s`, `42` is `42s`, `125.4` is `2m:5s`, `18720` is `5h:12m`, `266400` is `3d:2h`, plus E10.
4. Percent: `0.2512` and `1.2` through `pctCompact`.
5. Kit tiles: a YouTube duration tile renders the duration string, every other tile's rendering is unchanged.
6. Changes E1 to E3 on YouTube tiles through the kit tile.
7. Empty values: all ten Posts metrics null gives the no data card under the label, one null reads 0.
8. Graphs: absent days draw no point. Instagram's net new graph still fills 0.
9. Follower graph part on YouTube draws three cards in order, each with its box. On Instagram it draws one, unchanged.
10. YTD parts draw nothing on YouTube and are unchanged on every other channel, Renaissance's @4 and @6 included.
11. Posts getter: its request (DESC, limit 500), top and lowest from one answer, five each, the four-video case, empty
    month, ties, more than 500 logged.
12. Post card: YouTube metrics, length `12:34` from 754, Shorts icon from `is_short`, New York time from UTC, link,
    brand name and avatar. The card on Instagram is unchanged.
13. Posts label shows on YouTube only.
14. Overview: a client naming YouTube makes no YouTube request and draws the same Overview.
15. First month: before, on and after, the later of key and `designFrom`, absent, malformed, no request before it.
16. Lock: `SUBSCRIBERS_TOTAL` null blocks a lock. A month with its last day absent is not stored and is logged.
17. Lock keys: `lock-key-pin.test.ts` untouched and green, a new pin for a YouTube month's keys.
18. Chart boxes: exactly the four YouTube ids appended, no YTD or Overview KPI id for YouTube.
19. Failures: each row of section 5, including the 4xx log carrying no brand id.
20. Allowlist and Renaissance: no YouTube tab without the key, and Renaissance's pages byte-identical before and after
    (the existing golden tests and the read-only Renaissance fingerprint probe).
21. Export: a YouTube tab's PDF keeps each graph card and the Posts label with its row whole.
22. Golden data check (private, read-only, before staging): the getters reproduce Jasmine's export for its own week,
    every tile, point and post row.

## 8. Out of scope

- Metrics Dash has that the outline's dashboard does not draw: Shorts versus long-form splits
  (`MULTI_METRIC_MEDIA_TYPE`), and the per-post columns in the xlsx's content sheet (subscribers gained and lost,
  premium, cards).
- A year to date block for YouTube, and YouTube in the KPI or YTD sheets.
- Joy of Life and UHG: config only, once YouTube is connected for them in Dash (Joy of Life's brand returns no YouTube
  data today, and UHG is not onboarded).

## 9. Decisions for Thomas

1. Follow the approved look over the outline in three places: no Dislikes colour flip, no "-%" on a zero prior, plain
   numbers instead of "1.20M". (Spec default: the approved look, per 2026-12-14.)
2. Five videos per list, as every tab, against Dash's six.
3. Avg. View Duration on the post card in the duration format, where Dash prints raw seconds.
4. November's change compares with October from Dash.
