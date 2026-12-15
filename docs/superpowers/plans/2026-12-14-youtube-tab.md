# Organic Social YouTube Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A YouTube tab on Organic Social that shows all 50 elements of Jasmine's Dash dashboard, drawn exactly like APFM's approved kit platform tabs, from November 2026.

**Architecture:** One closed contract (`lib/organic-social/youtube/contract.ts`) lists the 50 outline elements, and every YouTube tile, graph, card field and More stats row is derived from it. YouTube joins `CHANNELS` and runs through APFM's existing platform parts (Data block, follower graph, engagement graph, breakdown row, top content), each given YouTube's data. Requests go through the same Dash client, cache and locking client, with two YouTube-only lock rules (contract gate, complete month).

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Vitest, React Server Components, the Organic Social design kit.

**Spec:** `docs/superpowers/specs/2026-12-14-youtube-tab-design.md` (read it first, the plan cites its sections as "spec 4.x").

## Global Constraints

- Renaissance does not change: config, render, requests, lock keys. `lib/organic-social/lock-key-pin.test.ts` is never edited.
- No existing channel's Dash request changes (lock keys hash the literal request, `lib/organic-social/lock-day.ts:93`).
- Every per-client behaviour is a config key whose absence keeps today's behaviour. Branch on a channel or a config key, never on a slug.
- Public repo: no client numbers, no brand ids. Test fixtures use synthetic numbers.
- No em dashes, en dashes or semicolons in any text written for people (labels, comments, docs, commits).
- The design is the existing kit. New markup only for: the duration format, the Posts row label, the card's length and Shorts badges, the More stats section (spec 4).
- Test command: `npx vitest run <file>`. Type check: `npx tsc --noEmit`. The full gate runs on `git push` (pre-push hook), never by hand before a push.
- Commit after every task and push (`git push`), branch `feat/os-youtube-tab`.

## Review Focus

1. **Instagram, Facebook, LinkedIn, X and TikTok tabs render byte for byte as before**, kit and old look. Pinned in Task 2 (existing snapshot and render tests stay green, untouched) and Task 5 (follower graph on Instagram draws one card).
2. **A YouTube month with Dash's last two days unreported** shows gaps, not zeros, and never locks. Tasks 5 and 8.
3. **A served month before November 2026 on APFM's YouTube tab** sends no Dash request. Task 3.
4. **A YouTube answer missing a field the contract requires** shows that part's error card and is never stored. Task 8.
5. **A month with no new videos** shows the Posts row's no data card under its label while the Data row keeps its values. Task 4.

---

### Task 1: The contract

**Files:**
- Create: `lib/organic-social/youtube/contract.ts`, `lib/organic-social/youtube/contract.test.ts`
- Create: `lib/organic-social/youtube/contract-yaml.ts`, `lib/organic-social/youtube/contract-yaml.test.ts`, `scripts/gen-youtube-contract.ts`
- Create (generated): `docs/contracts/youtube-tab/contract.yaml`, `docs/contracts/youtube-tab/schemas/...`, hand-written `docs/contracts/youtube-tab/README.md`

**Interfaces:**
- Produces:
  - `type ElementKind = 'tile' | 'graph' | 'list' | 'card' | 'more'`
  - `type Format = 'number' | 'percent' | 'duration' | 'text' | 'image' | 'url' | 'datetime' | 'badge'`
  - `type OutlineElement = { id: string; kind: ElementKind; outline: string; label: string; source: { report: 'TOTAL_GROUPED_METRIC' | 'GRAPH' | 'CONTENT'; metric?: string; field?: string }; format: Format; section: 'data' | 'graphs' | 'posts' | 'videos'; where: string; key?: string; lowerIsBetter?: true }`
  - `export const OUTLINE: readonly OutlineElement[]` (50 entries, spec 4.8 order: A1 to A6, G1 to G4, P1 to P10, V1, V2, C1 to C11, M1 to M17)
  - `export const RAW`, `export const OUTPUTS` with the `FieldSpec` shape of `lib/organic-social/aeo-informed/contract.ts:11-23` (copy the type, do not import across features)
  - `export const CONTRACT_VERSION = '1.0.0'`
  - Slices: `tiles(section: 'data' | 'posts'): OutlineElement[]`, `graphs(): OutlineElement[]`, `cardFields(): OutlineElement[]`, `moreStats(): OutlineElement[]`

- [ ] **Step 1: Write the failing pinned-outline test** in `contract.test.ts`: `OUTLINE.map(e => [e.id, e.outline, e.source.metric ?? e.source.field])` equals the literal 50-row list built from spec section 2 (tiles, graphs, V1 and V2 with `TOTAL_VIDEO_VIEWS`), spec 2a (C1 to C11: `image.sizes`, `youtube.duration`, `youtube.is_short`, `source_created_at`, `data[brandId].avatar`, `data[brandId].name`, `youtube.caption`, `youtube.avg_view_duration`, `youtube.engagements`, `youtube.views`, `youtube.youtube_link`) and spec 4.5 More stats (M1 to M17 in the table's order and fields). Also: ids unique, `tiles('data').length === 6`, `tiles('posts').length === 10`, `graphs().length === 4`, `cardFields().length === 11`, `moreStats().length === 17`, only `P7` has `lowerIsBetter`, every tile's `key` matches spec 4.2's key column.
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/youtube/contract.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `contract.ts`.** Labels are spec 4.2's label column for tiles, spec 4.3's titles for graphs ("Subscribers Net New Over Time", "Avg. View Duration Over Time", "Video Views Over Time", "Engagements Over Time"), "Top Performing Posts" and "Lowest Performing Posts" for V1 and V2, spec 4.5's labels for More stats. `where` cites the export (for example `pdf p1, xlsx METRICS 'Subscribers'`). RAW rules from spec 4.8 point 2 (counts and durations `min: 0`, net new no min, percentages `min: 0` with no max, optional for every More stats field and `image.sizes`).
- [ ] **Step 4: Add a RAW rejection test per rule** (spec 4.8 strictness 4): for each RAW field with `min`, `kind` or required-ness, a sample breaking it fails `validateRaw(name, sample)` (export `validateRaw(answer: 'tiles' | 'graph' | 'content', value: unknown): { ok: true } | { ok: false; element: string; field: string; rule: string }` from `contract.ts`). Same for the closed outputs: `validateOutput(name: keyof typeof OUTPUTS, value: unknown)` with the same result type, and a test that a missing field and an extra field each fail. Run, expect FAIL, implement, run, expect PASS.
- [ ] **Step 5: YAML.** Write `contract-yaml.test.ts` modelled on `lib/organic-social/aeo-informed/contract-yaml.test.ts:11-30` with `CONTRACT_DIR = 'docs/contracts/youtube-tab'`. Run, expect FAIL. Implement `renderContractFiles(): Record<string, string>` in `contract-yaml.ts` (contract-core v0.7.0 format, as `lib/organic-social/aeo-informed/contract-yaml.ts`), and `scripts/gen-youtube-contract.ts` that writes them. Run `npx tsx scripts/gen-youtube-contract.ts`, write the README (generated, enforced by gate, no numbers). Run the test, expect PASS.
- [ ] **Step 6: Commit and push.** `git add lib/organic-social/youtube scripts/gen-youtube-contract.ts docs/contracts/youtube-tab && git commit -m "feat(organic-social): YouTube data contract, every outline element" && git push`

### Task 2: YouTube joins the channels, kept off Overview

**Files:**
- Modify: `lib/organic-social/metrics.ts:22,25,106-195,55-61`
- Modify: `lib/organic-social/content-types.ts:44,64,108,128,156`, `lib/organic-social/top-content.ts:78-97`
- Modify: `components/report-sections/organic-social/trends.tsx:27-33`, `lib/constants.ts` (`CHART_COLORS.youtube`)
- Modify: `lib/organic-social/metric-definitions.ts:22`
- Modify: `components/report-sections/organic-social/parts/kpi-check-in.tsx:60`
- Modify: `lib/organic-social/chart-boxes.ts:15-37,62-67`, `lib/organic-social/chart-boxes.test.ts:7`, `lib/commentary/views.test.ts:150-154`
- Modify: `lib/organic-social/annotations.ts:45-47,122,137-140` (kinds and limits `'avg-view-duration': 2`, `'video-views': 2` only, so the `Record<AnnotationChart, …>` maps compile. Label wording is Task 5)
- Modify: `lib/organic-social/types.ts:8` (`HeadlineKpi.format` gains `'duration'`)
- Modify: `lib/organic-social/locking-client.ts:29` (both subscriber metrics join `ACCOUNT_METRICS` here, so `locking-client.test.ts:363-372` stays green)
- Modify (existing tests, deliberately): `lib/organic-social/metrics.test.ts:11,141-166` (the `EXPECTED` record gains YOUTUBE, the Overview-key loops run over `OVERVIEW_CHANNELS(CHANNELS)`), `lib/organic-social/metric-definitions.test.ts:42` (snapshot updated for the YouTube entries only), `lib/organic-social/scope.test.ts:23-37` (stand-in `youtube` becomes `pinterest`)
- Test: `lib/organic-social/youtube/channel.test.ts`

**Interfaces:**
- Consumes: `tiles('data')`, `tiles('posts')`, `OUTLINE` from Task 1.
- Produces: `'YOUTUBE'` in `CHANNELS` and `DashChannel`. `PLATFORM_KPIS.YOUTUBE` (16 specs, derived from the contract). `OVERVIEW_CHANNELS(channels: readonly DashChannel[]): DashChannel[]` in `metrics.ts` (drops YouTube), used by `resolveTargets` with no channel and by KPI Check-In. `ChartKind` adds `'avg-view-duration' | 'video-views'`. `AnnotationChart` adds the same two.

- [ ] **Step 1: Write failing tests** in `channel.test.ts`:
  - `PLATFORM_KPIS.YOUTUBE.map(k => [k.key, k.metric.allPosts, k.metric.byPost])` equals the contract's 16 tiles, each metric in both columns.
  - `resolveTargets(['INSTAGRAM','YOUTUBE'], null)` equals `['INSTAGRAM']`, and `resolveTargets(['INSTAGRAM','YOUTUBE'], 'YOUTUBE')` equals `['YOUTUBE']`.
  - `resolveChannels(undefined)` still equals the four `DEFAULT_CHANNELS`.
  - `CHART_BOX_IDS` equals the existing 26 ids in their current order followed by `youtube:followers`, `youtube:avg-view-duration`, `youtube:video-views`, `youtube:engagements`, and `CHART_BOX_LABEL['youtube:followers']` reads `YouTube, Subscribers Net New Over Time`.
  - KPI Check-In: rendering it for a client whose allowlist names `youtube` lists the same channels as without it (use the existing kpi-check-in test helpers).
  - `completeReportsData` on an answer with `SUBSCRIBERS_TOTAL` or `SUBSCRIBERS_NET_NEW` value null is false (`locking-client.test.ts`).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** Append `YOUTUBE` to `CHANNELS`, `CHANNEL_LABEL.YOUTUBE = 'YouTube'`. `PLATFORM_KPIS.YOUTUBE` maps `tiles('data')` then `tiles('posts')` to `KpiSpec` (`format` from the contract. Add `'duration'` to `KpiSpec.format` here, its rendering arrives in Task 4). `resolveTargets` with no channel returns `OVERVIEW_CHANNELS(channels)`. KPI Check-In filters `shown` through it too. YouTube entries for the five content maps: `CONTENT_METRIC.YOUTUBE = 'TOTAL_VIDEO_VIEWS'`, engagement field `engagements`, impressions field `views`, engagement rate field and effectiveness field `null` where the type allows, otherwise a field Dash does not send so it resolves to null (check each map's type). `subObject` case `'YOUTUBE'` returns `p.youtube` (add `youtube?: Record<string, unknown> | null` to `DashContentPost`). Chart box ids: keep the flatMap for the five existing channels and append YouTube's four from a per-channel list `CHART_KINDS_BY_CHANNEL.YOUTUBE`, no YTD and no `overview:kpi-youtube`. Labels from the contract's graph labels. `npx tsc --noEmit` lists any other `Record<DashChannel, …>` map: each gets a YouTube entry, read by YouTube only. Commentary views count moves 56 to 58 in `views.test.ts:154`, with a comment saying why. Tooltips: `metric-definitions.ts` YOUTUBE entries, Dash's description in plain words ending "Organic and promoted." (source: the private Dash docs read 2026-12-14). Colour: `CHART_COLORS.youtube`, a kit palette value, and `CHANNEL_COLOR.YouTube`.
- [ ] **Step 4: Run** the new tests and `npx tsc --noEmit`. Expected: PASS, no type errors. Then `npx vitest run lib/organic-social components/report-sections/organic-social lib/commentary` and expect every existing test green with only the files this task lists as deliberately edited (`chart-boxes.test.ts`, `views.test.ts`, `metrics.test.ts`, `metric-definitions.test.ts`, and `scope.test.ts:23-37`, whose unsupported stand-in `youtube` becomes `pinterest`).
- [ ] **Step 5: Commit and push.** `git commit -m "feat(organic-social): YouTube channel, kept off Overview"`

### Task 3: The tab, its first month

**Files:**
- Create: `lib/organic-social/youtube/availability.ts`, `lib/organic-social/youtube/availability.test.ts`
- Modify: `lib/constants.ts:243-256` (entry), `lib/constants.ts:294-300` (`organicSocialSubsections`), `lib/portal/sidebar-client.ts:26,52`
- Modify: `components/report-sections/organic-social/index.tsx:207-211`
- Test: `components/report-sections/organic-social/index.test.tsx` (add cases)

**Interfaces:**
- Consumes: `parseDesignFrom` (`lib/organic-social/design-from.ts`), `hasReportingMonths` (`lib/organic-social/reporting-months.ts:78`).
- Produces: `hasYoutubeTab(client: unknown): boolean`, `youtubeFirstMonth(client: unknown): string | null` (`'YYYY-MM'`, the later of `channelStartMonth.youtube` and a valid `designFrom`, null when the tab is not available), `parseChannelStartMonth(client: unknown): { kind: 'absent' } | { kind: 'ok'; months: Partial<Record<string, string>> } | { kind: 'malformed'; value: unknown }`.

- [ ] **Step 1: Failing tests** in `availability.test.ts`: `hasYoutubeTab` false without `youtube` in `channels`, false without `reportingMonths`, false with an absent or malformed `designFrom`, true with all three. `youtubeFirstMonth` returns `'2026-11'` for start `2026-11` and designFrom `2026-11`, `'2026-12'` for start `2026-11` and designFrom `2026-12`, designFrom when the key is absent, designFrom when the key is malformed. In `index.test.tsx`: YouTube tab with served month `2026-10` renders the no data card with "YouTube reporting starts with November 2026." and the Dash client receives no call, and `2026-11` renders the parts.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Entry `{ id: 'organic-youtube', label: 'YouTube', channel: 'YOUTUBE' }` after TikTok. In `organicSocialSubsections`, YouTube's entry shows only when `hasYoutubeTab(client)`, or `client.youtubeTab === true` for the trimmed record. `toPortalSidebarClient` adds `youtubeTab: true` when `hasYoutubeTab`. In `index.tsx`, after `locked` is resolved: when `rctx.channel === 'YOUTUBE'` and the served month key is null or before `youtubeFirstMonth(lockClient)`, return the kit no data card with the text `YouTube reporting starts with ${monthName(first)}.` before any part renders. A malformed `channelStartMonth` logs `[organic-social] channelStartMonth malformed slug=<slug>` once per render.
- [ ] **Step 4: Run.** Expected: PASS. Run the existing `lib/constants` and portal sidebar tests, expected green.
- [ ] **Step 5: Commit and push.** `git commit -m "feat(organic-social): YouTube tab and its first month"`

### Task 4: Tiles, duration format, Posts row

**Files:**
- Create: `lib/organic-social/duration.ts`, `lib/organic-social/duration.test.ts`
- Modify: `lib/organic-social/outline-layout.ts:60-90` (YouTube rows, breakdown heading), `lib/organic-social/outline-headlines.ts:22-45` (per-row no data)
- Modify: `components/report-sections/organic-social/parts/kit-tiles.tsx:40,65-85,102-107`, `components/report-sections/organic-social/parts/engagement-breakdown.tsx:10-15`, `components/report-sections/organic-social/outline-tiles.tsx` (`HeadedTiles`)
- Test: `components/report-sections/organic-social/parts/youtube-tiles.test.tsx`

**Interfaces:**
- Consumes: `tiles()` from Task 1, `PLATFORM_KPIS.YOUTUBE` from Task 2.
- Produces: `formatDuration(seconds: number): string`. `OUTLINE_BREAKDOWN_HEADING: Partial<Record<string, string>>`. `OutlineKpi` gains optional `lowerIsBetter?: true`. `OutlineKpis` gains `nullKeys: ReadonlySet<string>` (the keys whose Dash value was null, before the 0 fill at `outline-headlines.ts:35`). `selectOutlineRows` passes `nullKeys` through on its result, matching each row by `r.from ?? r.key` (`outline-headlines.ts:53`). `BreakdownSection` decides its own no data as "every row's `from ?? key` is in `nullKeys`". `HeadedTiles` component (`{ heading: string; children: ReactNode }`) in `outline-tiles.tsx`, matched in `asKit` (`kit-tiles.tsx:102-107`), whose `HeadedTiles` branch kits its own child (asKit does not recurse), drawn with the Data label class.

- [ ] **Step 1: Failing tests.** `duration.test.ts`: `42.5` to `42.5s`, `42` to `42s`, `0.4` to `0.4s`, `60` to `1m:0s`, `125.4` to `2m:5s`, `18720` to `5h:12m`, `266400` to `3d:2h`. `youtube-tiles.test.tsx` renders `KitOutlineTiles` and the breakdown section on recorded answers (synthetic): Data row shows the six labels in order with `Avg. View Duration` as a duration string, Posts row shows its heading "Posts Published During Reporting Period" and ten labels, `Avg. Percentage Viewed` of `0.2512` reads `25%` and `1.2` reads `120%`, Comments with a zero prior shows the kit's no-prior mark (Subscribers Net New keeps today's net new rule, `metrics.ts:203`: no placeholder when there is no change, its change shown whenever there is one), Dislikes renders with `invertDelta`, all ten Posts metrics null shows the no data card under the heading while the Data row has values, one null Posts metric reads `0`. An Instagram outline row set renders exactly as before (existing kit-tiles tests untouched and green).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `formatDuration`: under 60 one decimal dropped when whole, then the two largest of d, h, m, s, whole and unpadded, joined by `:`. Kit tile value: `format === 'duration' ? formatDuration(v) : percent ? pctCompact : num`. `OUTLINE_DATA_ROWS` standard and profileClicks get `YOUTUBE` from `tiles('data')`. `OUTLINE_BREAKDOWN_ROWS.YOUTUBE` from `tiles('posts')`, `OUTLINE_BREAKDOWN_HEADING.YOUTUBE = 'Posts Published During Reporting Period'`, drawn with the Data label class (`kit-tiles.tsx:30`). The breakdown section for a channel with a heading returns `<HeadedTiles>` around the tiles, and when every row key is in `nullKeys` it returns `<HeadedTiles>` around `NoData` instead of null. `lowerIsBetter` is copied from the contract to the row and passed as `invertDelta`. 
- [ ] **Step 4: Run.** Expected: PASS, plus the existing outline, kit tiles and locking client tests green.
- [ ] **Step 5: Commit and push.** `git commit -m "feat(organic-social): YouTube tiles in the kit, duration format"`

### Task 5: Four graphs with notes and boxes

**Files:**
- Modify: `lib/organic-social/trend-series.ts:8-40` (`'skip'`), `lib/organic-social/followers.ts:26-65`, `lib/organic-social/trends.ts:19-45`
- Create: `lib/organic-social/youtube/graphs.ts` (`getChannelDailyGraph`, `EXTRA_DAILY_GRAPHS`), test alongside
- Modify: `components/report-sections/organic-social/parts/follower-graph.tsx:57-90`, `components/report-sections/organic-social/parts/engagement-trend.tsx` (title per channel)
- Modify: `components/report-sections/organic-social/parts/trends-kit.tsx:27-38,62-64`, `components/report-sections/organic-social/parts/kit-boxes.tsx:12-31` (an optional fourth parameter only)
- Modify: `components/report-sections/organic-social/trends.tsx:49-51,268` and `components/report-sections/organic-social/follower-graph.tsx:10-13` (optional serializable `valueFormat?: 'number' | 'duration'`, default `'number'`, the formatter chosen inside `trends.tsx`, never a function prop: `trends.tsx` is a client component and `scripts/check-rsc-props.ts` guards that boundary)
- Modify: `lib/organic-social/annotations.ts:137-140,165-167` (`annotationLabel(date, value, chart, channel)` and `buildAnnotations(peaks, posts, chart, channel = null)`: "subscribers" on YouTube's net new graph, "views" on video views, `formatDuration` on avg view duration, every other channel's wording unchanged)
- Test: `components/report-sections/organic-social/parts/youtube-graphs.test.tsx`

**Interfaces:**
- Consumes: `graphs()` from Task 1, `ChartKind` and `AnnotationChart` additions from Task 2.
- Produces: `GapFill = 'zero' | 'carry' | 'skip'`. `getChannelDailyGraph(slug: string, dateRange: string, channel: DashChannel, metric: string): Promise<TrendSeries>` (UTC window, `gapFill: 'skip'`). `EXTRA_DAILY_GRAPHS: Partial<Record<DashChannel, { chart: AnnotationChart; metric: string; title: string; format: 'number' | 'duration' }[]>>`. `GraphStack` component (`{ graphs: ReactElement<typeof FollowerGraph>[]; charts: AnnotationChart[] }`). `redrawnSectionsWithBoxes(kinds, ctxOf, redraw, extraKinds?: (ctx: OrganicSocialCtx) => readonly ChartKind[])`: the kitted section reads `chartBoxesFor(ctx, [...own, ...(extraKinds?.(ctx) ?? [])])` in its existing `Promise.all` (`kit-boxes.tsx:22-24`). `trends-kit.tsx` passes `extraKinds = (ctx) => ctx.channel ? (EXTRA_DAILY_GRAPHS[ctx.channel] ?? []).map(g => g.chart) : []`. `ytd-kit.tsx:108` passes nothing, so Renaissance's @6 is untouched (pin: existing ytd kit tests unchanged and green).

- [ ] **Step 1: Failing tests.** `buildTrendSeries` with `'skip'`: a null day and an absent day both produce no point, values keep their days. Instagram's net new series still fills 0 (existing `followers` test untouched). `youtube-graphs.test.tsx` with a mocked Dash answer: the follower section on YouTube returns a `GraphStack` of three graphs titled "YouTube Subscribers Net New Over Time", "YouTube Avg. View Duration Over Time", "YouTube Video Views Over Time", each kit card followed by its analysis box (`youtube:followers`, `youtube:avg-view-duration`, `youtube:video-views`), and the engagement section titled "YouTube Engagements Over Time" with `youtube:engagements`. The follower section on Instagram returns one `FollowerGraph`, unchanged. The avg view duration graph's axis ticks, tooltip and peak label all use `formatDuration`, and every other graph's axis and tooltip are unchanged (existing trends tests green). Each new chart passes its own `chart` to `withNotes` and `withHides`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `getFollowerGraph` and `getEngagementTrend` use `'skip'` when the channel is in `CHANNELS_SKIP_UNREPORTED = new Set<DashChannel>(['YOUTUBE'])` (in `metrics.ts`), today's fill otherwise. The follower section, when `EXTRA_DAILY_GRAPHS[channel]` exists, fetches each extra series with `getChannelDailyGraph`, runs the same peaks, notes and hides pipeline per chart (limits set in Task 2), and returns a `GraphStack`. `asKitChart` gains a `GraphStack` branch that draws each graph in a kit card with `boxes[chart]`. The follower kit section's boxes come from its `followers` kind plus `extraKinds` (Interfaces above). Titles: the outline's, from the contract, with the channel label in front, for YouTube only. Every other channel's titles unchanged.
- [ ] **Step 4: Run.** Expected: PASS, and `npx vitest run components/report-sections/organic-social lib/organic-social` green.
- [ ] **Step 5: Commit and push.** `git commit -m "feat(organic-social): YouTube graphs in the kit with notes and boxes"`

### Task 6: The YouTube posts getter

**Files:**
- Modify: `lib/dash-social/client.ts:113-126`, `lib/dash-social/types.ts:53-74`
- Create: `lib/organic-social/youtube/videos.ts`, `lib/organic-social/youtube/videos.test.ts`
- Modify: `lib/organic-social/graph-posts.ts:13-14`

**Interfaces:**
- Consumes: `cardFields()`, `moreStats()` from Task 1.
- Produces: `getContent` param `sortOrder?: 'ASC' | 'DESC'`. `ContentResponse.data` gains optional brand entries (`[brandId: string]: { name?: string; avatar?: string } | unknown`). `type YoutubeVideo = { id: number; views: number; engagements: number; avgViewDuration: number | null; length: number | null; isShort: boolean; title: string; caption: string; publishedAt: string /* UTC ISO */; thumbnail: string | null; url: string | null; account: { name: string | null; avatar: string | null }; more: Record<string, number | null> /* keyed by More stats element id */ }`. `getYoutubeVideoAnswer(slug: string, dateRange: string): Promise<YoutubeVideo[]>` (React-cached, every video of the window in Dash's DESC order). `youtubeLists(videos: YoutubeVideo[]): { top: YoutubeVideo[]; lowest: YoutubeVideo[] }` (six each, pure). `toTopContentPost(v: YoutubeVideo): TopContentPost` for graph peaks and the card's media (`publishedAt` is `v.publishedAt.slice(0, 10)`, the UTC date, as `content-types.ts:19` and `topPostByDate` at `annotations.ts:153-158` expect).

- [ ] **Step 1: Failing tests.** `getContent` without `sortOrder` builds the identical URL as today (assert the query string for an Instagram call), with it adds `sort_order`. `videos.test.ts` on a synthetic answer: request is `TOTAL_VIDEO_VIEWS`, `sort_order=DESC`, `limit=500`, T04 window. `top` is the first six, `lowest` the last six reversed, four videos give four in each in opposite orders, an empty answer gives two empty lists, ties keep Dash's order, more than 500 logs `[organic-social] youtube videos capped slug=<slug> month=<YYYY-MM>`. Every More stats key is present, a missing field is `null`. `graphPosts(slug, range, 'YOUTUBE')` returns `getYoutubeVideoAnswer(...)` mapped through `toTopContentPost` (every video, not twelve) and the Dash client sees one CONTENT call in all.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** as the Interfaces say, reading fields through the contract's `source.field` paths. `percent` More stats keep the fraction, display multiplies.
- [ ] **Step 4: Run.** Expected: PASS. Existing top content and graph posts tests green.
- [ ] **Step 5: Commit and push.** `git commit -m "feat(organic-social): YouTube videos getter"`

### Task 7: Video lists, cards, More stats, no YTD

**Files:**
- Modify: `components/report-sections/organic-social/post-card.tsx:15-27,88-140`
- Create: `components/report-sections/organic-social/youtube-videos.tsx`, test alongside
- Modify: `components/report-sections/organic-social/parts/top-content-outline.tsx` (YouTube branch)
- Modify: the YTD sections behind `ytd-review@5` and `@6` (`parts/ytd-review-sheet.tsx`, `parts/ytd-review.tsx`, `parts/ytd-review-locked.tsx`): return null when the channel is YouTube

**Interfaces:**
- Consumes: `getYoutubeVideoAnswer`, `youtubeLists`, `toTopContentPost`, `YoutubeVideo` (Task 6), `formatDuration` (Task 4), `moreStats()` (Task 1).
- Produces: `PostCard` optional props `metrics?: CardMetric[]`, `badges?: ReactNode`, `byline?: { name: string | null; avatar: string | null }`, `dateLabel?: string`, `more?: { label: string; value: string }[]`. All absent: today's card exactly.

- [ ] **Step 1: Failing tests.** `youtube-videos.test.tsx`: two blocks titled "Top Performing Posts" and "Lowest Performing Posts", six kit cards each in the given order, each card with Avg. View Duration (duration format), Engagements, Video Views, the length badge `12:34` from `754`, the Shorts icon only when `isShort`, `Nov 3, 2026 9:05 AM` from `2026-11-03T14:05:00Z` (New York), the account name and avatar, the link to `url`. More stats: a closed `<details>` with 17 rows in contract order on screen, rendered open in export mode, `null` reads the kit's blank mark, percents through `pctCompact`, durations through `formatDuration`. Empty lists show the kit's empty state. `post-card` existing tests untouched and green. YTD sections return null on YouTube and are unchanged on Instagram (existing YTD tests green).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the props, `YoutubeVideoLists`, each card as `<PostCard post={toTopContentPost(v)} canEdit={false} ...new props />` (no organic or influencer toggle on YouTube, `post-card.tsx:146`) so media and link stay the card's own, the top content section's YouTube branch (calls `getYoutubeVideoAnswer` then `youtubeLists`, returns `<section>` with the two lists so `posts-kit.tsx:45` wraps it in the kit block), and the YTD early returns.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit and push.** `git commit -m "feat(organic-social): YouTube video lists with More stats"`

### Task 8: Contract gate and complete-month lock

**Files:**
- Create: `lib/organic-social/youtube/gate.ts`, test alongside
- Modify: `lib/organic-social/locking-client.ts:33-58,74-120`
- Modify: the YouTube getters (Tasks 4 to 6) to call the gate on every answer
- Test: `lib/organic-social/locking-client.test.ts` (add cases)

**Interfaces:**
- Consumes: `validateRaw` (Task 1).
- Produces: `class YoutubeContractError extends Error { element: string; field: string; rule: string }`. `assertYoutubeAnswer(answer: 'tiles' | 'graph' | 'content', value: unknown, ctx: { slug: string; part: string }): void` (logs `[organic-social] youtube contract violation slug= part= element= field= rule=` then throws). `youtubeMonthGateParams(brandId: number, periodEnd: string): ReportsDataParams` (exactly the follower graph's net new request: UTC month, `SUBSCRIBERS_NET_NEW`, GRAPH, DAILY, one channel). `logYoutubeFailure(e: unknown, ctx: { slug: string; part: string }): void` (logs `[organic-social] youtube part failed slug= channel=YOUTUBE part= status=`, the status parsed from the leading digits of a `DashApiError` message (`lib/dash-social/client.ts:70-82`) and `error` otherwise. Never logs `e.message`, which holds the URL with the brand id), called from each YouTube getter's catch before rethrowing.

- [ ] **Step 1: Failing tests.** Gate: each RAW rule broken throws `YoutubeContractError` and logs no brand id and no value, and each built output is checked with `validateOutput` at its getter's return: `tiles` on `{ data, posts }` rows built in `getOutlineKpis` for YouTube (the row values, not the `OutlineKpis` object, so `nullKeys` is not an output field), `graphs` on each series from `getChannelDailyGraph` and the two existing graph getters on YouTube, `videos` on each `YoutubeVideo` in `getYoutubeVideoAnswer`. `OUTPUTS` in Task 1 holds exactly these three names. A YouTube lock key includes `CONTRACT_VERSION` (bumping it changes every YouTube key and no other channel's key). A 4xx from Dash in a YouTube getter logs through `logYoutubeFailure` with no brand id. Locking client, YouTube requests only: an answer failing the gate is not stored. The gate GRAPH request is stored only when its series holds the period's last day. Any other YouTube request for that month is served live and not stored, logging `lock skipped (youtube month incomplete)`, while the gate request is not stored, and stored once it is. `youtubeMonthGateParams` equals the params `getFollowerGraph(slug, monthRange, 'YOUTUBE', 'netNewFollowers', 'utc')` sends (capture them from a recording client). An Instagram request behaves exactly as today (existing tests untouched and green).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** In `lockingClient`, a request is YouTube when `p.channels` (reports) or `p.channel` (content) is `YOUTUBE`. Before `capture()`, a YouTube non-gate request reads `requestKey('getReportsData', youtubeMonthGateParams(...))` from the store and returns `live()` unstored when absent. `complete` for YouTube also requires the gate to pass, and for the gate request a non-null value on the last day in `ALL_CHANNELS`. One helper `lockKey(method, params)` in `locking-client.ts` returns `requestKey(method, { ...params, contract: CONTRACT_VERSION })` for a YouTube request and `requestKey(method, params)` otherwise, used at `locking-client.ts:80`, at `:111` (prior-period baseline) and for the gate lookup. Test: after the gate request is stored, a non-gate YouTube request finds it and is stored too.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit and push.** `git commit -m "feat(organic-social): YouTube contract gate and complete-month lock"`

### Task 9: Coverage, export, Renaissance proof

**Files:**
- Create: `components/report-sections/organic-social/youtube-coverage.test.tsx`
- Create: `lib/organic-social/youtube/youtube-lock-key-pin.test.ts`
- Create (private, outside the repo): `~/.claude/organic-social-work/probes/youtube-golden-50-<date>.mts` and its `.out`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Coverage test.** Render the YouTube platform tab with APFM's pinned parts (a test client config mirroring spec 4.3's order and versions) on recorded synthetic answers. Walk the output: every one of the 50 `OUTLINE` labels is present, in contract order within its section, and no other tile label, graph title or card metric label appears. Per row of spec 2a, assert the value too: thumbnail `src`, length badge, Shorts icon, New York date and time, avatar `src`, account name, caption, link `href`, each More stats value. Overview for a client naming YouTube: the recording Dash client sees no request with `YOUTUBE` in its channels. Run, expect PASS (FAIL first if any element is missing, then fix in the owning task's file).
- [ ] **Step 2: Lock key pin.** Pin the keys of a November YouTube month's requests (tiles, four graphs, content), as `lock-key-pin.test.ts` does. `lock-key-pin.test.ts` itself unchanged and green.
- [ ] **Step 3: Export.** Render the tab in export mode and assert each graph card, the Posts heading with its row, and each card's More stats (open) are their own export blocks.
- [ ] **Step 4: Failure rows (spec section 5).** With a mocked Dash client: the tiles request failing shows the kit error card in the Data block and the Posts row while the graphs and lists render, one graph failing leaves the other three, the posts request failing shows the error card in both lists, a 4xx logs the slug, channel and part with no brand id, a lock store outage shows the part's error card. Run, expect PASS.
- [ ] **Step 5: Renaissance.** Run the read-only fingerprint probe (`~/.claude/organic-social-work/probes/ren-fingerprint-readonly.mts`, from the repo root, bounded) before and after, expect identical. Run `npx vitest run` and `npx tsc --noEmit`, expect green.
- [ ] **Step 6: Golden 50 (private, read-only).** Copy `~/.claude/organic-social-work/probes/youtube-outline-golden-2026-12-14.mts` into a new dated probe that calls the app's own getters for Jasmine's week and November, and checks all 50 elements against her PDF and xlsx and the card click rate unit. Expected: every element PASS. Output stays private.
- [ ] **Step 7: Commit and push.** `git commit -m "test(organic-social): YouTube coverage of every outline element"`

### After the tasks (Thomas's go at each step)

1. Local dev look for Thomas, side by side with APFM's Instagram tab, with `youtube` and `channelStartMonth` on the dev client only.
2. PR to `dev`, self-review comment, `self-reviewed` label, Paul reviews.
3. Staging: the guarded config write for APFM (append `youtube`, set `channelStartMonth.youtube` to `2026-11`), host-guarded, Thomas's go. Jasmine checks it on staging.
4. Production only after Jasmine approves on staging and Thomas says go.
