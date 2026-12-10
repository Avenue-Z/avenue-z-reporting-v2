# Paid Media pilot, phase 1: app Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give staff ColourPop's Paid Media Executive Summary, Meta and Google Ads tabs under `/dashboard`, read from
the BigQuery marts, with goals, pacing, two comparisons, drill-down, a definitions drawer and CSV, while every client
without a `paid_media_config` (Renaissance) sees exactly what it sees today.

**Architecture:** A client with `paid_media_config` gets new Paid Media components (`components/report-sections/paid-media/v2/`)
instead of the lead-gen overview and sub-tabs. Pure logic (tabs and gates, ranges, metric maths, goals and pacing) lives
in `lib/paid-media/v2/`, BigQuery reads in `lib/bq/paid-media.ts` behind `cached()`, and two loaders join them for the
components. Nothing calls a vendor API at page load. The marts come from the warehouse plan
(`2026-12-03-paid-media-pilot-warehouse.md`, Task 10); tasks A1 to A4 and A6 need no marts and can start first.

**Tech Stack:** Next.js 16 App Router (RSC), TypeScript strict, Drizzle and Neon, `@google-cloud/bigquery`, Vitest,
Tailwind v4, the existing chart and table components.

**Spec:** `docs/superpowers/specs/2026-12-03-paid-media-dashboard-product-design.md` (P1 to P12; wins on conflict) and
`docs/superpowers/specs/2026-12-03-colourpop-paid-media-dashboard-design.md` (sections 6 to 10). Read both.

## Global Constraints

- No Supermetrics, and the new pages are not behind the `bqEnabled` env gate (P1).
- A missing number is NULL and renders `—` with a reason, never 0 (product spec 8, 12).
- Ratios are computed from summed parts over the range, never averaged from daily ratios (pilot 8).
- Outcomes (revenue, purchases, new-customer revenue and purchases) follow `attributionSource`; shop totals follow
  `shopTotalsSource` (P2). Spend always comes from the platforms (D7), plus Triple Whale's mirror for channels without
  a connector on the Executive Summary only (D16), labelled "via Triple Whale".
- Exactly two comparisons on the new pages: previous period (the picker's `compareRange`; if none or
  `previous_year`, the equal-length period just before) and previous year (D13). `compareRange` keeps its meaning
  everywhere else.
- `paid_media_config.internalOnly` is the one gate: while true, the portal page, portal sidebar, `exportablePages` and
  the export route never show the new tabs (pilot 7.5). PDF export of the new tabs is off in phase 1 (pilot 7.4).
- Metric labels and formulas live in one definitions table (P3).
- No client figures, account ids, shop ids or keys in this repo (public): not in code, tests, fixtures or docs. Tests use
  made-up ids such as `'111'`.
- `make check` (typecheck, test, check:rsc, build) green before every push. No function props from server to client
  components (check:rsc). Branch off `dev`, PR into `dev`. Commit messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- **A client with the config but no Triple Whale rows or shop id** shows `—` with "No Triple Whale shop set" or "No
  Triple Whale data for this range" on revenue, purchases, ROAS and CPA, never 0 and never a crash. Test in A7.
- **Previous year before history starts** (ColourPop's backfill begins 2024-11-01) shows `—` with "History starts
  {date}", not a -100% change. Test in A7.
- **A drill-down URL naming another client's campaign** (`?campaign=` is user-editable) returns no rows, because every
  read filters by the client's own accounts. Test in A5.
- **Renaissance is unchanged:** same sidebar tabs, same components, same export pages, with no `paid_media_config`.
  Tests in A2.
- **A source fresher than another** (Triple Whale lands after Meta): each source shows its own "showing through {date}"
  notice, and comparison spans shrink to the same number of days so a short current range is not compared with a full
  prior one. Tests in A7.

---

## File structure

| Path | Responsibility |
|---|---|
| `lib/db/schema.ts`, `drizzle/0035_paid_media.sql`, `MIGRATIONS-PENDING.md` | `PaidMediaConfig`, `paid_media_config`, `paid_media_goals` |
| `lib/paid-media/v2/tabs.ts` | Which tabs a client gets, the `internalOnly` gate |
| `lib/paid-media/v2/ranges.ts` | The two comparison spans, granularity buckets, freshness alignment |
| `lib/paid-media/v2/metrics.ts` | Parts, sums, ratios, the definitions table |
| `lib/paid-media/v2/goals.ts` | Goals from Neon, proration, pacing, status |
| `lib/bq/paid-media.ts` | Cached, parameterized mart reads |
| `lib/paid-media/v2/data.ts` | `getExecSummary`, `getChannelTab`: the loaders |
| `lib/csv.ts` | The shared CSV cell rule (moved from paid sentiment) |
| `components/report-sections/paid-media/v2/` | Executive Summary, channel tab, definitions drawer, small parts |
| `app/api/paid-media/csv/route.ts` | Staff CSV download |
| `app/dashboard/[clientSlug]/reports/page.tsx`, `app/portal/[clientSlug]/reports/page.tsx` | Dispatch |
| `components/layout/sidebar.tsx`, `portal-sidebar.tsx`, `lib/portal/sidebar-client.ts`, `lib/export/pages.ts`, `app/api/export/pdf/route.ts` | Tabs and gates |
| `lib/commentary/views.ts` | Three new view keys |
| `scripts/paid-media-check.ts` | Prints loader totals for a client and week (A13) |

---

### Task A1: Config column and goals table

**Files:**
- Modify: `lib/db/schema.ts` (types near :102, `clients` :216-261, new table), `lib/db/queries.ts` (`version: 'v3'` →
  `'v4'` on `getClientBySlug` and `getAllClients`)
- Create: `drizzle/0035_paid_media.sql` via `npx drizzle-kit generate --name paid_media`
- Modify: `MIGRATIONS-PENDING.md`
- Test: `lib/db/schema.paid-media.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type PaidMediaChannel = 'meta' | 'google-ads' | 'snapchat' | 'axon' | 'linkedin' | 'tiktok' | 'tiktok-shop' | 'blitz'
  export interface PaidMediaConfig {
    channels: PaidMediaChannel[]
    attributionSource: 'triple_whale' | 'platform'
    shopTotalsSource: 'triple_whale' | 'shopify'
    internalOnly: boolean
  }
  // clients.paidMediaConfig: jsonb('paid_media_config').$type<PaidMediaConfig>()  (nullable)
  export const paidMediaGoals  // id uuid pk; clientId uuid FK clients.id on delete cascade; month date (1st);
                               // channel text null (null = all); metric text; kind text; target double; direction text;
                               // unique (client_id, month, channel, metric, kind) NULLS NOT DISTINCT
  export type PaidGoalMetric = 'spend_budget' | 'roas' | 'cpa' | 'nc_cpa' | 'mer'
  export type PaidMediaGoal = typeof paidMediaGoals.$inferSelect
  ```
  The account ids phase 2 needs (Snapchat, AXON) are added with phase 2, not now.

- [ ] **Step 1: Write the failing test:** the generated SQL adds `paid_media_config` as nullable jsonb, creates
  `paid_media_goals` with the FK and the unique index, and touches no other table (read the migration file and assert).
- [ ] **Step 2: Run it.** `npx vitest run lib/db/schema.paid-media.test.ts`: FAIL (no file).
- [ ] **Step 3: Add the schema and generate the migration.** Add a MIGRATIONS-PENDING entry: additive, apply on dev now,
  staging and production before the PR that first reads it merges there, with `scripts/migrate-http.ts`. Bump the two
  cache versions so a cached row without the column is not served.
- [ ] **Step 4: Run** `npx vitest run lib/db && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Apply on dev only** with `scripts/migrate-http.ts`, then commit
  `feat(paid-media): paid_media_config and paid_media_goals`.

### Task A2: Tabs, dispatch rule and the internal-only gate

**Files:**
- Create: `lib/paid-media/v2/tabs.ts`, `lib/paid-media/v2/tabs.test.ts`
- Modify: `components/layout/sidebar.tsx:590`, `components/layout/portal-sidebar.tsx:244`, `lib/portal/sidebar-client.ts:29`
- Modify: `lib/export/pages.ts:21-25`, `app/api/export/pdf/route.ts:60-66`

**Interfaces:**
- Consumes: `PaidMediaConfig` (A1), `PAID_MEDIA_SUBSECTIONS`, `visibleSubsections` (`lib/constants.ts`).
- Produces:
  ```ts
  export type PaidAudience = 'internal' | 'portal'
  export function usesPaidMediaV2(client: { paidMediaConfig: PaidMediaConfig | null }, audience: PaidAudience): boolean
  // true when the config exists and (audience is internal, or internalOnly is false)
  export const PAID_MEDIA_V2_TABS: { id: string | null; label: string; channel: PaidMediaChannel | null }[]
  // phase 1: { null, 'Executive Summary', null }, { 'meta', 'Meta', 'meta' }, { 'google-ads', 'Google Ads', 'google-ads' }
  export function paidMediaTabs(client: { paidMediaConfig: PaidMediaConfig | null; hiddenReports: readonly string[] }, audience: PaidAudience): { id: string | null; label: string }[]
  ```
  A v2 tab shows when its channel is in `channels`, it is in `PAID_MEDIA_V2_TABS` (built), and `hiddenReports` does not
  list its id; the Executive Summary always shows. A non-v2 client gets `visibleSubsections(PAID_MEDIA_SUBSECTIONS, hiddenReports)`.
  `PortalSidebarClient` gains `paidMediaTabs: { id: string | null; label: string }[]`, computed server-side, so the
  config never reaches the browser.

- [ ] **Step 1: Write the failing tests:**
  - `renaissance_unchanged`: `paidMediaConfig: null` gives exactly today's list for both audiences.
  - `colourpop_internal`: channels `['meta', 'google-ads', 'snapchat']` gives Executive Summary, Meta, Google Ads
    (Snapchat is not built in phase 1).
  - `hidden_tab`: `hiddenReports: ['google-ads']` drops Google Ads.
  - `internal_only_portal`: `internalOnly: true` gives today's list in the portal.
  - `export_pages`: `exportablePages` returns no `paid-media` page for a client with a config, and today's pages for
    Renaissance.
  - `portal_sidebar_client_has_no_config`: `toPortalSidebarClient(row)` has no `paidMediaConfig` key.
  - export route: a `paid-media` request for a client with a config answers 404 and logs `outcome=not-exportable`
    (extend `app/api/export/pdf/route.test.ts`).
- [ ] **Step 2: Run them.** `npx vitest run lib/paid-media/v2/tabs.test.ts lib/export app/api/export lib/portal`: FAIL.
- [ ] **Step 3: Implement** `tabs.ts`, then make both sidebars and `lib/export/pages.ts` call `paidMediaTabs` /
  `usesPaidMediaV2` instead of reading `PAID_MEDIA_SUBSECTIONS` directly. `ExportPagesClient` gains
  `paidMediaConfig?: PaidMediaConfig | null`.
- [ ] **Step 4: Run** the same tests and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-media): tab rule and internal-only gate`.

### Task A3: Comparison spans, granularity and freshness alignment

**Files:**
- Create: `lib/paid-media/v2/ranges.ts`, `lib/paid-media/v2/ranges.test.ts`

**Interfaces:**
- Consumes: `deriveCompareRange` (`lib/ga4/client.ts:54`), `resolveDateRange` (`lib/date-range.ts:43`).
- Produces:
  ```ts
  export interface Span { start: string; end: string }            // ISO dates, inclusive
  export interface PaidRanges { current: Span; previous: Span; previousYear: Span }
  export type Granularity = 'day' | 'week' | 'month'
  export function comparisonRanges(dateRange: string, compareRange: string | null): PaidRanges
  export function parseGranularity(v: string | undefined): Granularity        // default 'day'
  export function bucketStart(isoDate: string, g: Granularity): string        // week starts Monday
  export function alignToFresh(r: PaidRanges, freshThrough: string | null): PaidRanges & { truncated: boolean }
  ```
  `previous` is `deriveCompareRange(dateRange, compareRange)` unless `compareRange` is null or `'previous_year'`, then
  `deriveCompareRange(dateRange, 'previous_period')`. `previousYear` is `deriveCompareRange(dateRange, 'previous_year')`.
  `alignToFresh` cuts `current.end` to `freshThrough` and shortens both comparison spans by the same number of days from
  their ends; `freshThrough` before `current.start` leaves an empty span flagged `truncated`.

- [ ] **Step 1: Write the failing tests** with fixed dates (never today): `custom:2026-11-01,2026-11-30` with no
  compare gives previous `2026-10-02..2026-10-31` and previous year `2025-11-01..2025-11-30`; with `'previous_year'`
  the same; with `'custom:2026-09-01,2026-09-30'` previous is September; `bucketStart('2026-12-03','week')` is
  `'2026-11-30'`, `'month'` is `'2026-12-01'`; `alignToFresh` with fresh through `2026-11-27` gives current
  `..2026-11-27`, previous `..2026-10-28`, previous year `..2025-11-27`.
- [ ] **Step 2: Run them.** `npx vitest run lib/paid-media/v2/ranges.test.ts`: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-media): comparison spans and granularity`.

### Task A4: Metric maths and the definitions table

**Files:**
- Create: `lib/paid-media/v2/metrics.ts`, `lib/paid-media/v2/metrics.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface Parts {
    spend: number | null; impressions: number | null; clicks: number | null; linkClicks: number | null
    landingPageViews: number | null; addToCart: number | null; checkouts: number | null
    purchases: number | null; revenue: number | null; ncPurchases: number | null; ncRevenue: number | null
    platformPurchases: number | null; platformRevenue: number | null
  }
  export const EMPTY_PARTS: Parts                                  // every field null
  export function sumParts(rows: readonly Parts[]): Parts          // per field: null only if every row is null
  export function ratio(num: number | null, den: number | null, scale?: number): number | null  // null on null or 0 den
  export type MetricId = 'spend' | 'revenue' | 'purchases' | 'roas' | 'cpa' | 'nc_cpa' | 'nc_roas' | 'mer' | 'aov'
    | 'new_customers' | 'impressions' | 'reach' | 'cpm' | 'clicks' | 'ctr' | 'cpc' | 'landing_page_views'
    | 'add_to_cart' | 'checkouts' | 'cvr' | 'platform_purchases' | 'platform_revenue'
  export function metricValue(id: MetricId, p: Parts, extra?: { shopSales?: number | null; totalSpend?: number | null; newCustomers?: number | null; sessions?: number | null; orders?: number | null; reach?: number | null }, page?: 'summary' | 'channel'): number | null
  export interface MetricDef { id: MetricId; label: string; formula: string; source: string; format: 'money' | 'number' | 'ratio' | 'percent'; lowerIsBetter: boolean }
  export const METRIC_DEFINITIONS: Record<MetricId, MetricDef>
  ```
  Formulas, labels and sources copy the pilot spec's section 8 table verbatim (CVR: purchases ÷ landing page views on
  channel tabs, orders ÷ sessions on the Executive Summary; MER: shop total sales ÷ total paid spend).

- [ ] **Step 1: Write the failing tests:** `sumParts` of `{spend: 10, linkClicks: null}` and
  `{spend: 5, linkClicks: null}` is `{spend: 15, linkClicks: null}`; `ratio(50, 0)` is `null`; CPA with spend 100 and
  purchases 0 is `null`; ROAS over two days `(100/10, 300/90)` is `400/100 = 4`, not the mean of 10 and 3.33; CTR is
  `clicks / impressions`; CPM is `spend / impressions * 1000`; every `MetricId` has a definition.
- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them.** PASS.
- [ ] **Step 5: Commit** `feat(paid-media): metric maths and definitions`.

### Task A5: BigQuery reads

**Files:**
- Modify: `lib/bq/client.ts:37` (`params: Record<string, string | string[]>`, passing `types` for array params so an
  empty array is typed `['STRING']`)
- Create: `lib/bq/paid-media.ts`, `lib/bq/paid-media.read.test.ts` (mock `@/lib/cache` and `@/lib/bq/client` as
  `lib/bq/meta.read.test.ts` does)

**Interfaces:**
- Consumes: the marts and columns in the warehouse plan's Task 10, `martRef`, `bqRows`, `cached`, `martFreshThrough`.
- Produces (every function returns `[]` without querying when its id list is empty; every row's numbers are
  `number | null`):
  ```ts
  export type Level = 'campaign' | 'ad_set' | 'ad'
  export interface Drill { campaignId?: string; adSetId?: string }
  export interface DeliveryRow extends Pick<Parts, 'spend' | 'impressions' | 'clicks' | 'linkClicks' | 'landingPageViews' | 'addToCart' | 'checkouts' | 'platformPurchases' | 'platformRevenue'> {
    date?: string; channel: string; key?: string; name?: string; currency: string | null }
  export interface OutcomeRow extends Pick<Parts, 'purchases' | 'revenue' | 'ncPurchases' | 'ncRevenue'> { date?: string; channel: string; key?: string }
  export interface ShopRow { date: string; totalSales: number | null; orders: number | null; newCustomers: number | null; returningCustomers: number | null; sessions: number | null; currency: string | null }
  export interface SpendMirrorRow { date: string; channel: string; spend: number | null }
  export interface GeoRow { country: string | null; spend: number | null; impressions: number | null; clicks: number | null; platformPurchases: number | null; platformRevenue: number | null }

  export function readDeliveryDaily(accounts: string[], span: Span): Promise<DeliveryRow[]>                       // by date × channel
  export function readDeliveryBreakdown(accounts: string[], channel: PaidMediaChannel, span: Span, level: Level, drill: Drill): Promise<DeliveryRow[]>  // by level key
  export function readOutcomesDaily(source: 'triple_whale' | 'platform', keys: { shopId: string | null; accounts: string[] }, span: Span): Promise<OutcomeRow[]>
  export function readOutcomesBreakdown(source: 'triple_whale' | 'platform', keys: { shopId: string | null; accounts: string[] }, channel: PaidMediaChannel, span: Span, level: Level, drill: Drill): Promise<OutcomeRow[]>
  export function readShopDaily(source: 'triple_whale', shopId: string, span: Span): Promise<ShopRow[]>
  export function readSpendMirrorDaily(shopId: string, span: Span): Promise<SpendMirrorRow[]>
  export function readGeo(accounts: string[], channel: PaidMediaChannel, span: Span): Promise<GeoRow[]>
  export function readFirstDate(table: PaidMart, keys: string[]): Promise<string | null>   // earliest event_date for these ids
  export type PaidMart = 'mart_paid_channel_daily' | 'mart_paid_geo_daily' | 'mart_paid_outcomes_daily' | 'mart_shop_daily' | 'mart_tw_spend_daily'
  ```
  Each is `cached('bigquery', <name>, impl, { ttlSeconds: 3600, version: 'v1', extractTags })`. SQL uses only
  `@params`; ids, drill values and dates never enter the SQL text. Outcome reads filter `source = @source` and
  `shop_id = @shop` (Triple Whale) or `account_id IN UNNEST(@accounts)` (platform).

- [ ] **Step 1: Write the failing tests:**
  - `drill_is_scoped_to_accounts`: `readDeliveryBreakdown(['111'], 'meta', span, 'ad_set', { campaignId: '999' })` sends
    SQL containing `account_id IN UNNEST(@accounts)` and `campaign_id = @campaign`, with params
    `{ accounts: ['111'], campaign: '999', ... }`, and no `999` in the SQL text.
  - `empty_accounts_skip_bigquery`: `readDeliveryDaily([], span)` resolves `[]` and `bqRows` is not called.
  - `nulls_survive`: a mocked row with `link_clicks: null` maps to `linkClicks: null`.
  - `level_picks_columns`: `level: 'ad'` groups by `ad_id` and returns `key` = ad id, `name` = ad name.
  - `outcome_source_filter`: Triple Whale reads filter by `@shop`, platform reads by `@accounts`.
- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Implement.** Follow `lib/bq/meta.ts` for `cached` and `extractTags`.
- [ ] **Step 4: Run them, then** `npx vitest run lib/bq`. Expected: PASS (the `bqRows` change breaks no caller).
- [ ] **Step 5: Commit** `feat(bq): paid media mart reads`.

### Task A6: Goals, proration and pacing

**Files:**
- Create: `lib/paid-media/v2/goals.ts`, `lib/paid-media/v2/goals.test.ts`

**Interfaces:**
- Consumes: `paidMediaGoals` (A1), Drizzle `db`.
- Produces:
  ```ts
  export type GoalStatus = 'on_track' | 'watch' | 'off_track' | 'no_goal'
  export const WATCH_BAND = 0.10        // pilot default; O2 (the paid team) may change it
  export const PACING_BAND = 0.10       // pilot section 8: more than 10% over or under the linear pace
  export function getGoals(clientId: string, months: string[]): Promise<PaidMediaGoal[]>   // kind 'goal' only in phase 1
  export function prorate(goals: PaidMediaGoal[], metric: 'spend_budget', channel: string | null, span: Span): number | null
  export interface Pacing { month: string; budget: number | null; spend: number | null; expected: number | null; projected: number | null; status: 'on_pace' | 'over' | 'under' | 'no_budget'; spendShareOfRevenue: number | null; merGuardrail: number | null }
  export function pacing(month: string, through: string, budget: number | null, mtdSpend: number | null, mtdRevenue: number | null, merGoal: number | null): Pacing
  export function goalStatus(value: number | null, target: number | null, direction: 'higher' | 'lower'): GoalStatus
  ```
  Pacing is always the current month (the month of `through`), whatever range is selected (pilot 7.1).
  `expected = budget × daysThrough / daysInMonth`; `projected = mtdSpend / daysThrough × daysInMonth`.

- [ ] **Step 1: Write the failing tests:** budget 30,000 for November prorates to 10,000 for 2026-11-01..2026-11-10;
  a span over November and December sums both months' shares; no budget row gives `null`; pacing on 2026-11-15 with
  spend 18,000 against 30,000 is `over` (expected 15,000, 20% over); `goalStatus(3.0, 3.2, 'higher')` is `watch`,
  `(2.5, 3.2, 'higher')` is `off_track`, `(null, 3, 'higher')` is `no_goal`, `(40, null, 'lower')` is `no_goal`;
  a NULL channel goal applies to the whole client and a channel goal wins for that channel.
- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them.** PASS.
- [ ] **Step 5: Commit** `feat(paid-media): goals, proration and pacing`.

### Task A7: Loaders

**Files:**
- Create: `lib/paid-media/v2/data.ts`, `lib/paid-media/v2/data.test.ts` (mock `@/lib/bq/paid-media`)

**Interfaces:**
- Consumes: A1 to A5, A6 (`getGoals`, `prorate`, `pacing`, `goalStatus`), `metaAccount` (`lib/bq/meta.ts`).
- Produces:
  ```ts
  export interface Sourced<T> { value: T | null; reason?: string }   // reason set whenever value is null for a known cause
  export interface Compared { current: Sourced<number>; previous: Sourced<number>; previousYear: Sourced<number> }
  export interface Freshness { source: 'platform' | 'triple_whale'; through: string | null }
  export interface ExecSummary {
    kpis: Partial<Record<MetricId, Compared>>
    trend: { bucket: string; spend: number | null; revenue: number | null; purchases: number | null; roas: number | null; cpa: number | null }[]
    channels: { channel: string; label: string; via: 'platform' | 'triple_whale'; spend: number | null; revenue: number | null; purchases: number | null; cpa: number | null; aov: number | null; roas: number | null; shareOfSpend: number | null; status: GoalStatus; href: string | null }[]
    pacing: Pacing | null
    freshness: Freshness[]
    sources: { attribution: PaidMediaConfig['attributionSource']; shopTotals: PaidMediaConfig['shopTotalsSource'] }
  }
  export interface ChannelTab {
    channel: PaidMediaChannel
    empty: boolean                                   // no spend in the range
    kpis: Partial<Record<MetricId, Compared>>        // a metric null in all three spans is left out
    trend: { bucket: string; current: Parts; previous: Parts }[]
    breakdown: { level: Level | 'market'; rows: (Parts & { key: string | null; name: string; href: string | null })[]; unattributed: Parts | null }
    freshness: Freshness[]
  }
  export function paidAccounts(client: Client): Record<'meta' | 'google-ads', string[]>
  export function getExecSummary(client: Client, ranges: PaidRanges, grain: Granularity, today: string): Promise<ExecSummary>
  export function getChannelTab(client: Client, channel: 'meta' | 'google-ads', ranges: PaidRanges, grain: Granularity, view: { level: Level | 'market' } & Drill): Promise<ChannelTab>
  ```
  Rules the tests pin:
  - Accounts come from `metaConfig.metaAdAccountId` (through `metaAccount`) and `paidSearchConfig.googleAdsAccountId`.
  - `attributionSource: 'triple_whale'` with no `triplewhaleShopId`: outcome metrics are `{ value: null, reason: 'No Triple Whale shop set for this client' }`;
    with a shop but no rows in the span: `'No Triple Whale data for this range'`.
  - `shopTotalsSource: 'shopify'` in phase 1: MER, AOV and new customers null with `'Shop totals from Shopify are not connected yet'`.
  - A comparison span starting before `readFirstDate` for its source: null with `'History starts {date}'`.
  - Each source's freshness from `martFreshThrough`; spans aligned per source with `alignToFresh`.
  - D16: every `mart_tw_spend_daily` channel that is not a connector channel this client has (phase 1: `meta`,
    `google-ads`) adds a `via: 'triple_whale'` row and its spend to total paid spend, MER, blended ROAS and blended CPA.
  - Market view: rows from `readGeo`, outcomes platform-reported; `unattributed` = tab spend minus the country sum when
    positive (Google drops spend it cannot place).
  - Triple Whale outcomes join platform rows at the level in `TW_JOIN_LEVEL: Record<'meta' | 'google-ads', Level>`
    (default `'ad'`). A channel whose ids the warehouse probe found not to match Triple Whale's (warehouse Task 6) is
    set to `'campaign'`: deeper rows then show platform-reported outcomes, labelled.
  - Breakdown rows join outcomes on the level key; a row's `href` is the same page one level deeper
    (`?section=paid-media&subsection=<channel>&level=<next>&campaign=<id>`), null at ad level.

- [ ] **Step 1: Write the failing tests,** one per rule above, plus `colourpop_happy_path` (two channels, Triple Whale
  outcomes: total spend, revenue, ROAS, CPA and the channel table add up from the mocked rows).
- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Implement.** Run the reads for the three spans in parallel (`Promise.all`).
- [ ] **Step 4: Run them.** PASS.
- [ ] **Step 5: Commit** `feat(paid-media): Executive Summary and channel loaders`.

### Task A8: Executive Summary section

**Files:**
- Create: `components/report-sections/paid-media/v2/executive-summary.tsx` (RSC),
  `components/report-sections/paid-media/v2/kpi.tsx`, `trend-chart.tsx` (client), `granularity-toggle.tsx` (client, links
  only), `executive-summary.test.tsx`
- Modify: `lib/commentary/views.ts` (`CommentaryViewKey` :31, `COMMENTARY_VIEWS` :138)

**Interfaces:**
- Consumes: `getExecSummary` (A7), `METRIC_DEFINITIONS` (A4), `KpiCard` (`components/charts/kpi-card.tsx:27`),
  `DataTable`, `money`/`DASH` (`lib/paid-media/format.ts`), `DataDelayedNotice`, `SharedPartsHeader`.
- Produces: `ExecutiveSummaryReport({ clientSlug, dateRange, compareRange, grain }: { clientSlug: string; dateRange: string; compareRange: string | null; grain: Granularity })`.
  `PaidKpi({ def, value }: { def: MetricDef; value: Compared })` renders a `KpiCard` with the previous-period change as
  its delta and `subValue` "vs previous year: {change} ({value})", or "vs previous year: — ({reason})".
  Commentary keys `'paid-media:executive' | 'paid-media:meta' | 'paid-media:google-ads'`, owner `'Paid Media'`.

- [ ] **Step 1: Write the failing tests** (mock A7): the eleven KPI cards of pilot 7.1 render in order; a null KPI
  shows `—` and its reason in the tooltip; the channel table has one row per channel with a "via Triple Whale" label
  on mirror rows and a status chip; the pacing block shows the current month whatever `dateRange` is; one
  `DataDelayedNotice` per stale source; the commentary box renders with view key `'paid-media:executive'` (the
  channel tab test in A9 checks `'paid-media:meta'` the same way).
- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Implement.** Granularity is a link-based toggle writing `?grain=`; charts receive plain data only.
- [ ] **Step 4: Run** the tests and `npm run check:rsc`. PASS.
- [ ] **Step 5: Commit** `feat(paid-media): Executive Summary section`.

### Task A9: Channel tab (Meta, Google Ads)

**Files:**
- Create: `components/report-sections/paid-media/v2/channel-tab.tsx` (RSC), `breakdown-table.tsx`,
  `channel-tab.test.tsx`

**Interfaces:**
- Consumes: `getChannelTab` (A7), `PaidKpi` and `TrendChart` (A8), `readMetaMarts` (`lib/bq/meta.ts`) for Meta reach
  and frequency on preset ranges only.
- Produces: `ChannelTabReport({ clientSlug, channel, dateRange, compareRange, grain, level, campaignId, adSetId }: { clientSlug: string; channel: 'meta' | 'google-ads'; dateRange: string; compareRange: string | null; grain: Granularity; level: Level | 'market'; campaignId?: string; adSetId?: string })`.

- [ ] **Step 1: Write the failing tests:** KPI cards follow pilot 7.2's order and omit a metric the channel lacks (Google
  has no landing page views, add to cart or checkouts); reach is `—` for a custom range; an `empty` tab renders "No
  Meta spend in this range" and no table; the level switch links keep `dateRange`, `compareRange` and `grain`; market
  rows' outcome headers read "Purchases (platform-reported)" (D12) and an unattributed row shows when present;
  platform-reported purchases and revenue appear as labelled secondary cards (D6).
- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Implement.** Creative and product levels are not shown (creative is phase 2; product waits on O1).
- [ ] **Step 4: Run** the tests and `npm run check:rsc`. PASS.
- [ ] **Step 5: Commit** `feat(paid-media): channel tab with drill-down and market view`.

### Task A10: Definitions drawer

**Files:**
- Create: `components/report-sections/paid-media/v2/definitions.tsx` (RSC, a native `<details>` panel, no client JS),
  `definitions.test.tsx`

**Interfaces:**
- Consumes: `METRIC_DEFINITIONS`, the page's `sources` (A7).
- Produces: `Definitions({ metrics, sources }: { metrics: MetricId[]; sources: ExecSummary['sources'] })`, used by A8
  and A9.

- [ ] **Step 1: Write the failing test:** it lists each metric's label, formula and source; names the attribution
  model and window (`Triple Attribution`, 7 days) when the source is Triple Whale; says each platform's day is its own
  account's time zone (D14, product 12); explains "via Triple Whale" (D16) on the Executive Summary.
- [ ] **Step 2: Run it.** FAIL.
- [ ] **Step 3: Implement, and render it** in A8 and A9 beside the page header.
- [ ] **Step 4: Run it.** PASS.
- [ ] **Step 5: Commit** `feat(paid-media): definitions drawer`.

### Task A11: CSV download

**Files:**
- Create: `lib/csv.ts` (`csvCell(v: string): string`, `toCsv(header: string[], rows: string[][]): string`),
  `lib/csv.test.ts`
- Modify: `lib/organic-social/paid-sentiment/csv.ts` to import `csvCell` (its tests must still pass)
- Create: `app/api/paid-media/csv/route.ts`, `route.test.ts`
- Modify: A8 and A9 tables to show a "Download CSV" link

**Interfaces:**
- Consumes: A3, A7.
- Produces: `GET /api/paid-media/csv?client=<slug>&table=<channels|trend|breakdown>&dateRange=…&compareRange=…&grain=…&channel=…&level=…&campaign=…&adset=…`
  returning `text/csv` with a `Content-Disposition` filename `<client>-paid-media-<table>-<start>-<end>.csv`.
  Staff only in phase 1 (`isStaff` from the session, as `app/api/social-listening/paid/labels/route.ts` checks it);
  anyone else gets 403. Numbers are raw (no currency symbols); nulls are empty cells.

- [ ] **Step 1: Write the failing tests:** `csvCell('=SUM(A1)')` is `'=SUM(A1)` with a leading apostrophe; a comma
  quotes the cell; a non-staff session gets 403; a client without a config gets 404; the breakdown CSV for a drill-down
  has the same rows as the table.
- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and** `npx vitest run lib/organic-social/paid-sentiment`. PASS.
- [ ] **Step 5: Commit** `feat(paid-media): CSV download for each table`.

### Task A12: Route wiring

**Files:**
- Modify: `app/dashboard/[clientSlug]/reports/page.tsx` (`getReportComponent` :51-111, `PAID_MEDIA_SUBSECTION_NAMES`
  :135-139), `app/portal/[clientSlug]/reports/page.tsx` (:82-107)
- Test: extend the two pages' existing tests

**Interfaces:**
- Consumes: `usesPaidMediaV2` (A2), A3's parsers, A8, A9.
- Produces: `getReportComponent` gains one trailing optional argument
  `paid?: { v2: boolean; grain: Granularity; level: Level | 'market'; campaignId?: string; adSetId?: string }`, built in
  each page from the client row and `searchParams` (`grain`, `level`, `campaign`, `adset`). With `paid.v2`, `paid-media`
  renders `ExecutiveSummaryReport` (no subsection) or `ChannelTabReport` (`meta`, `google-ads`), each inside
  `ReportErrorBoundary` and `Suspense` with `SectionSkeleton`, as the other sections are. Any other subsection falls
  back to the Executive Summary. `PAID_MEDIA_SUBSECTION_NAMES` gains `'google-ads': 'Google Ads'`.

- [ ] **Step 1: Write the failing tests:** dashboard with a config client renders the v2 Executive Summary and the v2
  Meta tab; Renaissance renders today's components for the same URLs; the portal with `internalOnly: true` renders
  today's components; an unknown `level` value falls back to `campaign`.
- [ ] **Step 2: Run them.** FAIL.
- [ ] **Step 3: Implement.** The portal passes `usesPaidMediaV2(client, 'portal')`.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-media): route the new pages for configured clients`.

### Task A13: Check against the marts and in the browser

**Files:**
- Create: `scripts/paid-media-check.ts` (prints loader totals; reads the client slug and week from argv; commits no
  output)

- [ ] **Step 1: On the dev database only,** set ColourPop's `paid_media_config` to
  `{ "channels": ["meta", "google-ads"], "attributionSource": "triple_whale", "shopTotalsSource": "triple_whale", "internalOnly": true }`
  and enter one month's goals in Drizzle Studio. In staging and production, `google-ads` joins `channels` only once
  whoever runs ColourPop's search has confirmed its numbers belong in this view (O20). Staging and production wait for Paul's go.
- [ ] **Step 2: Run** `npx tsx scripts/paid-media-check.ts colourpop <the warehouse parity week>` and compare its
  totals with the warehouse parity note (warehouse Task 11). They must match to the cent; a difference is a loader bug.
- [ ] **Step 3: Open the pages** with the `run` skill: Executive Summary, Meta, Google Ads, a campaign → ad set → ad
  drill-down and back, the market view, the granularity toggle, a CSV, the definitions drawer, Renaissance's Paid
  Media unchanged, and ColourPop's portal (if it has users, O4) without the new tabs. No console or server errors.
- [ ] **Step 4: Commit** `chore(paid-media): loader check script`, then push and open the PR into `dev`.
