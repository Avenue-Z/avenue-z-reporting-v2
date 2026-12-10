# AEO Loading Speed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** AEO Overview v2 and Content Impact show each section as soon as its own data is in, and Profound's figures come from
BigQuery where it can answer exactly.

**Architecture:** First the page: every request still starts once and at once, but each section waits only for its own. Then
the data: a nightly Profound connector in the warehouse repo stores daily counts, and the app's Profound v2 fetchers ask one
function for report rows, which reads BigQuery or the vendor and returns the same shape.

**Tech Stack:** Next.js 16 (RSC, Suspense), TypeScript, Vitest; Python 3 connectors on Cloud Run, BigQuery, dbt 1.9, pytest.

**Spec:** `docs/superpowers/specs/2026-12-10-aeo-loading-speed-design.md`

## Global Constraints

- PRs 0, 1, 2 and 4 go to this repo's `dev`; PR 3 goes to `Avenue-Z/data-warehouse` `dev`. Each has its own review. Never push to `main` or `staging`.
- Only PR 0 may change a number a client sees.
- The `[content-impact]`, `[aeo]` and `[aeo-kpis]` log lines keep their text. `--`, "None" and `0` keep their meanings.
- Old layouts (v1 Overview) make the same requests and render the same.
- Every `Suspense` fallback carries `data-export-pending=""`, so the PDF waits for it.
- Each vendor request is made once per page. Profound allows three in flight per key.
- When BigQuery cannot answer exactly, the request goes to the vendor and one `bq_fallback` line is logged with `served: 'live'`.
- Warehouse: no prod write without Paul's yes; no `lookback_days` project var; daily counts in raw, never rates; pulls at most
  31 days a chunk; nightly 35 days, weekly 120; secrets granted by Paul by hand, never logged.
- Both repos: no client figures in code, fixtures, PRs or docs. This one is public.
- Local scripts need `TZ=UTC CACHE_DISABLE=1`. Dashboard scripts run with `npx tsx --env-file=.env.local`.
- A new test file must match `vitest.config.ts` `include`. Every path below already does.

## Review Focus

1. 1 January: the year to date has no finished day. The page shows its other sections and an empty trend, not an error. (Task 1)
2. "This month" opened on the 1st: no finished day yet, so empty states rather than a load error. (Task 1)
3. One Content Impact request fails or hangs: only the sections that use it show `--` or wait. (Task 3)
4. A custom range that starts before 13 March 2026: the vendor answers, never a short BigQuery total. (Task 9)
5. Last night's pull failed: yesterday's figures come from the vendor; no day is silently missing. (Task 9)

---

# PR 0: Profound's last day

Branch `fix/profound-end-date`. Ships alone and first: it changes numbers clients see. **It must be live before 1 January 2027.**

Checked live 10 Dec 2026: `/v1/reports/visibility` and `/v1/reports/citations` leave out `end_date`, refuse an end date after
today, and refuse a start equal to the end (both 422). `/v2/reports/sentiment` and the answer stream include the end date.
On 1 January the year-to-date request starts and ends the same day, so both `getProfoundOverview` and `getProfoundVisibilityV2`
would fail whole, old and new Overview alike.

### Task 1: One helper for the report window

**Files:**
- Create: `lib/profound/report-window.ts`
- Modify: `lib/profound/client.ts` (lines 522 to 540), `visibility-v2.ts`, `models-v2.ts`, `topics-prompts-v2.ts`,
  `cited-urls.ts` (`fetchCategories` only)
- Test: `lib/profound/report-window.test.ts`, `overview-compare.test.ts`, `visibility-v2.test.ts`, `models-v2.test.ts`,
  `topics-prompts-v2.test.ts`, `cited-urls.test.ts`

**Interfaces:**
- Produces: `profoundReportWindow(range: { startDate: string; endDate: string }, today?: string): { start_date: string; end_date: string } | null`.
  Takes an inclusive range. Null means the range holds no finished day: the caller uses `[]` and sends nothing.

- [ ] **Step 1: Write the failing tests**

```ts
const w = (s: string, e: string) => profoundReportWindow({ startDate: s, endDate: e }, '2026-12-10')
expect(w('2026-11-10', '2026-12-09')).toEqual({ start_date: '2026-11-10', end_date: '2026-12-10' })
expect(w('2026-12-07', '2026-12-07')).toEqual({ start_date: '2026-12-07', end_date: '2026-12-08' }) // one day works
expect(w('2026-12-01', '2026-12-10')).toEqual({ start_date: '2026-12-01', end_date: '2026-12-10' }) // never after today
expect(w('2026-12-01', '2026-12-31')).toEqual({ start_date: '2026-12-01', end_date: '2026-12-10' })
expect(w('2026-12-10', '2026-12-10')).toBeNull() // today alone: no finished day
expect(w('2026-12-31', '2027-01-02')).toBeNull()
expect(profoundReportWindow({ startDate: '2026-02-28', endDate: '2026-02-28' }, '2026-12-10')?.end_date).toBe('2026-03-01')
// In each fetcher's test: a range ending 2026-12-07 sends end_date 2026-12-08 for both the current and prior window.
// On 2027-01-01 with last_30_days: getProfoundOverview and getProfoundVisibilityV2 resolve, no year-to-date request is sent,
//   and the trend is [].
// cited-urls: the answer stream still sends 2026-12-07; the category report sends 2026-12-08.
// sentiment.test.ts and sentiment-kpi.test.ts are unchanged and pass.
```

- [ ] **Step 2: Run** `npx vitest run lib/profound`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Work in UTC days; `today` defaults to the current UTC date. The year to date becomes the range
  1 January to today through the same helper, which sends what it sends now on every other day. Bump every changed fetcher's
  cache `version` with a one-line reason.
- [ ] **Step 4: Run** `npx vitest run lib/profound components/report-sections/peec-ai components/report-sections/profound-ai`
  and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Check live**, read-only: one script compares `getProfoundVisibilityV2` for a 7-day range with the sum of its
  seven single days. Expected: the same mention counts. Put "7 of 7 days" in the PR, no figures.
- [ ] **Step 6: Commit** `fix(profound): include the last day of the range`. Push, open the PR, check CI. Say in the PR that
  Profound figures move slightly on production, and that Melena should hear first.

---

# PR 1: Content Impact by section

Branch `perf/content-impact-sections`. The cosmetic plan's PR 4 builds on these files.

### Task 2: Pin the page, then move the requests out

**Files:**
- Create: `components/report-sections/peec-ai/content-impact-sections/requests.ts`
- Modify: `components/report-sections/peec-ai/content-impact.tsx`
- Test: `components/report-sections/peec-ai/content-impact.golden.test.tsx`, `content-impact-sections/requests.test.ts`

**Interfaces:**
- Produces:
  - `type Settled<T> = Promise<PromiseSettledResult<T>>`
  - `startContentImpact(input: { clientSlug: string; dateRange?: string; compareRange?: string; audience: ReportAudience }): ContentImpactRequests`
  - `ContentImpactRequests`: one `Settled<…>` field per request, each settled on creation so none can reject unhandled:
    `overview, calendar, calendarPages, perPath, perPathPrior, pathSource, pathSourcePrior, pathChannel, pathChannelPrior,
    traffic, trafficPrior, urlCitations, urlCitationsPrior, ownedCitations, coverage, coveragePrior, coverageGapsPrior,
    firstVisits, scatter, clientRow, session`; plus `mainDates`, `compareDates`, `mainIso`, `compareIso`.

- [ ] **Step 1: Pin today's output.** A golden of the settled page from mocked fetchers, in four cases: comparison off,
  comparison on, every fetcher rejecting, a client with no GA4 property. Run it on the unchanged file and commit it alone:
  `test(aeo): pin Content Impact before splitting it`.
- [ ] **Step 2: Write the failing test** in `content-impact-sections/requests.test.ts`: calling `startContentImpact` calls each
  fetcher exactly once with today's arguments; with no comparison, no prior fetcher is called except the prompt-gaps one; a
  rejecting fetcher gives a `rejected` result and no unhandled rejection.
- [ ] **Step 3: Run** `npx vitest run components/report-sections/peec-ai/content-impact-sections`. Expected: FAIL.
- [ ] **Step 4: Implement.** Move the request code as it is. `getAgentAnalytics` and the host × source query feed only the AI
  narrative, which is off (`SHOW_AI_NARRATIVE`): start them, and read the values the narrative needs, only when that flag is on.
- [ ] **Step 5: Run** it and the golden. Expected: PASS, golden unchanged.
- [ ] **Step 6: Commit** `refactor(aeo): Content Impact's requests in one place`

### Task 3: Each section waits for its own data

**Files:**
- Create in `content-impact-sections/`: `kpis.tsx`, `content.tsx`, `discovery.tsx`, `momentum.tsx`, `crawlers.tsx`, `gaps.tsx`,
  `cards.tsx` (`SectionCard`, `KpiCard`, `TimeToFirstCards`, `SectionSkeleton`)
- Modify: `content-impact.tsx`
- Test: `content-impact-sections/streaming.test.tsx`

**Interfaces:**
- Consumes: `ContentImpactRequests`.
- Produces async components, each taking `{ requests: ContentImpactRequests; … }` with only the extra props it needs, and
  each awaiting only these fields:

| Component | Awaits |
|---|---|
| `CitationShareTile` | `overview` |
| `PromptCoverageTile` | `coverage`, `coveragePrior`, `overview` |
| `AiReferralTile`, `OrganicTile` | `traffic`, `trafficPrior` |
| `ContentTableSection` | `calendar`, `calendarPages`, `ownedCitations`, `coverage`, `coveragePrior`, `overview`, `perPath`, `pathSource`, `pathChannel` and their priors |
| `DiscoverySection` | `calendar`, `calendarPages`, `firstVisits`, `clientRow` |
| `MomentumSection` | `pathSource`, `pathChannel`, `urlCitations` and their priors |
| `CrawlersSection` | `scatter` |
| `GapsSection` | `coverage`, `coveragePrior` or `coverageGapsPrior`, `overview`, `clientRow`, `session` |

- [ ] **Step 1: Write the failing tests** with fetchers held open by hand

```tsx
// Every fetcher pending: section titles and 9 [data-export-pending] placeholders are drawn.
// Resolve only the GA4 traffic request: both traffic tiles show values; the table is still pending.
// getCoverageProjection never resolves: Citation Share, both traffic tiles, timing, momentum and crawlers all finish.
// getPeecOverview rejects: Citation Share shows --; GA4 tiles, momentum and crawlers are unaffected; one log line, not one
//   per section that reads it.
// All settled: no [data-export-pending] left.
```

- [ ] **Step 2: Run** `npx vitest run components/report-sections/peec-ai/content-impact-sections`. Expected: FAIL.
- [ ] **Step 3: Implement.** Move each section's calculations into its component unchanged. Log a rejection once, where the
  request settles in `requests.ts`. Wrap each in `ReportErrorBoundary` and `Suspense`; placeholders keep the section's title and
  height so the page does not jump.
- [ ] **Step 4: Run** `npx vitest run components/report-sections/peec-ai` and the golden. Expected: PASS, golden unchanged.
- [ ] **Step 5: Measure**, cold, for Renaissance with `CACHE_DISABLE=1 PERF_LOG=1`: first section in about 3 s (22 s before), the
  whole page no slower than before. Export the PDF and compare it with one from `dev`. Put the timings in the PR.
- [ ] **Step 6: Commit** `perf(aeo): Content Impact sections load on their own`. Push, open the PR, check CI.

---

# PR 2: Overview sections start at once, and staging stays warm

Branch `perf/aeo-overview-start`.

### Task 4: Sections 02 to 05 stop waiting for the overview request

**Files:**
- Modify: `components/report-sections/peec-ai/index.tsx`, `ctx.ts`, `parts/kpi-cards.v2.tsx`,
  `v2/kpi-values.ts` (the only v2 code that reads `ctx.data` today)
- Test: `components/report-sections/peec-ai/v2/overview-start.test.tsx`, `provider-failure.test.tsx`

**Interfaces:**
- Produces: in a v2 layout `ProviderSection` takes `data: Promise<PromiseSettledResult<Overview>>` and only `kpi-cards@2`
  awaits it. `PeecCtx['data']` is `null` for every other v2 part. v1 keeps `data: Overview`.

- [ ] **Step 1: Write the failing tests**

```tsx
// v2, overview request pending: the calls behind sections 02 to 05 have been made, and their content draws.
// v2, overview request rejects: section 01 shows "Couldn't load AI visibility data. Try again in a few minutes."; 02 to 05 draw;
//   the '[aeo] peec overview failed' line is logged once.
// v2, both providers configured: both tabs are there from the start. Default tab Peec, as today when both load.
// v2, Peec's overview rejects and Profound's loads: Profound is the default tab, as provider-failure.test.tsx pins today.
// v1: provider-failure.test.tsx passes untouched, and no v2 fetcher is called.
// A client with an empty KPI strip, or one waiting only on the rank tile, behaves as its current tests say.
```

- [ ] **Step 2: Run** `npx vitest run components/report-sections/peec-ai`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement**, following `trackedFetch` in `index.tsx`. Tab order is the one thing that needs both overview
  results: keep tabs in fixed order and pass the default tab as a promise the tab strip reads, so the sections do not wait for it.
  If a v2 part outside section 01 turns out to read `ctx.data`, stop and report it: the design rests on none doing so.
- [ ] **Step 4: Run** it again. Expected: PASS; v1 goldens unchanged.
- [ ] **Step 5: Measure** cold, both providers: section 02 appears before section 01's tiles. Export the PDF.
- [ ] **Step 6: Commit** `perf(aeo): Overview sections no longer wait for the KPI request`

### Task 5: Warm staging every hour

**Files:**
- Create: `.github/workflows/cache-warm-staging.yml`
- Modify: `docs/runbooks/2026-07-08-staging-environment.md` (name the two GitHub secrets)

- [ ] **Step 1: Write the workflow.** `schedule: '40 * * * *'` and `workflow_dispatch`; one job, `timeout-minutes: 8`,
  `concurrency: cache-warm-staging`; `curl --max-time 320` (the route's own limit is 300 s) against
  `$STAGING_URL/api/cache-warm` with `STAGING_CRON_SECRET` from `env:`, no `--location-trusted`. A non-200 fails the job. Never
  print the body beyond `ok`, `total` and `failed`. GitHub runs both triggers only once the file is on
  the default branch (`main`), so staging stays cold until this is promoted.
- [ ] **Step 2: Check it** with `actionlint .github/workflows/cache-warm-staging.yml`. Expected: no errors.
- [ ] **Step 3: Ask Paul** to add the GitHub secrets `STAGING_URL` and `STAGING_CRON_SECRET`, and to confirm `CRON_SECRET` is set
  on staging. Claude does not handle the values.
- [ ] **Step 4: Commit** `ci: warm staging's cache hourly`. Push, open the PR, check CI.

---

# PR 3: Profound connector and tables (`Avenue-Z/data-warehouse`)

Branch `feat/profound-connector` off `dev`, in its own worktree. Skills: `yield:keeping-the-yield-sheet` (offer the Setup row
when building starts), `data-contract:authoring-data-contracts`, `process:edge-case-gate`. Follow
`src/app/connectors/linkedin/` for structure and `tests/acceptance/DW-<n>/` for tests; open the ticket first and use its number.

### Task 6: The connector

**Files:**
- Create: `src/app/connectors/profound/__init__.py`, `src/app/connectors/profound/FIELDS.md`,
  `tests/acceptance/DW-<n>/test_profound_connector.py`, `tests/acceptance/DW-<n>/fixtures/*.json` (made-up brands only)
- Modify: `src/app/connectors/_shared/accounts.py`, `src/app/connectors/_shared/http.py`, `contract.yaml`

**Interfaces:**
- Produces: `TABLES: list[RawTable]`, `kind="daily"`, `account_column="CATEGORY_ID"`, `date_column="DATE"`, and
  `pull(account, start, end, *, transport=None) -> dict[str, list[dict[str, Any]]]`:

| Table | Request (per day) | Columns besides `CATEGORY_ID`, `DATE` |
|---|---|---|
| `profound_api_answers` | visibility, `prompt_id, prompt, topic, model`, `executions` | `PROMPT_ID, PROMPT, TOPIC, MODEL, EXECUTIONS` |
| `profound_api_mentions` | visibility, `prompt_id, model, asset_name`, `mentions_count, average_position`, no brand filter | `PROMPT_ID, MODEL, ASSET_NAME, MENTIONS, AVERAGE_POSITION` |
| `profound_api_citations` | citations, `model, hostname`, `count`, `analysis_type is visibility` | `MODEL, HOSTNAME, CITATIONS` |

- `CLIENTS_QUERY` gains `profound_category_id`; `accounts()["profound"]` lists each category once.

- [ ] **Step 1: Write the failing tests**

```python
# Day D is asked for as start_date D, end_date D + 1.
# A pull for 3 days sends each request per day; a page of 10,000 rows is followed by offset 10,000.
# Columns are named from info.query, which Profound returns in alphabetical order: a fixture with reversed metrics still loads right.
# info.query missing: raises. Rows received != info.total_rows: raises, nothing returned for that chunk.
# The same key twice in one day (for example one prompt_id, model, asset_name): raises, naming the table and day, not the brand.
# A day with answers rows but no citations: allowed. A finished day with no answers row: raises.
# 429 waits Retry-After and retries; 401 raises at once; a non-JSON 200 raises.
# The key comes from PROFOUND_AI_ACCESS_TOKEN, is absent from every log record and exception text, and is not sent on a
#   redirect to another host.
# accounts(): null, '' and a duplicate profound_category_id.
```

- [ ] **Step 2: Run** `pytest tests/acceptance/DW-<n> -q`. Expected: FAIL.
- [ ] **Step 3: Implement.** One request at a time. `_shared/http.py` protects only `Authorization` on a redirect today; add
  `x-api-key` to the same rule. Keep the three connectors' tests green.
- [ ] **Step 4: Run** `pytest -q` and the repo's `scripts/local-ci.sh`. Expected: PASS.
- [ ] **Step 5: Dry run** one day for Avenue Z: `python -m app.connectors --source profound --project <dev project> --accounts <id> --start-date D --end-date D --dry-run`. Expected: row counts in the log, no write.
- [ ] **Step 6: Commit** `feat(profound): daily answers, mentions and citations`

### Task 7: dbt models

**Files:**
- Create: `dbt/models/sources/_profound_api__sources.yml`, `staging/profound/stg_profound_{answers,mentions,citations}.sql`,
  `core/profound/fct_profound_{answers,mentions,citations}.sql`, `marts/profound/mart_profound_{answers,mentions,citations}.sql`,
  and each folder's `__models.yml`
- Test: dbt unit tests in `staging/profound/_profound__unit_tests.yml`, data tests in the `__models.yml` files

**Interfaces:**
- Produces, read by the app: every mart has `ACCOUNT_ID` (the category id), `event_date`, and
  - `mart_profound_answers`: `prompt_id, prompt, topic, model, executions`
  - `mart_profound_mentions`: `prompt_id, topic, model, asset_name, mentions, position_sum` (`average_position × mentions`, null
    when Profound gave no position). `topic` comes from the day's answers row.
  - `mart_profound_citations`: `model, hostname, citations`

- [ ] **Step 1: Write the failing tests**: unique and not-null on each mart's key; every mention row has an answers row for the
  same day, prompt and model; `mentions <= executions`; a unit test that a re-pulled day replaces, not adds to, the old one.
- [ ] **Step 2: Run** `dbt build --select tag:profound --target dev`. Expected: FAIL, models missing.
- [ ] **Step 3: Implement** like the LinkedIn models: incremental `insert_overwrite` by `event_date`, `lookback_start(35)`, tag
  `profound`, marts as tables (the app's reader sees only `marts`).
- [ ] **Step 4: Run** it again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(profound): staging, core and marts`

### Task 8: Schedules, alerts, history

**Files:**
- Modify: `scripts/deploy_connector_jobs.sh`, `scripts/deploy_refresh_schedules.sh`, `docs/runbooks/connector-jobs.md`,
  `tests/test_deploy_connector_jobs_script.py`, `tests/test_deploy_refresh_schedules_script.py`,
  `tests/test_connector_alert_policies.py`, `docs/notes/2026-11-16-a2-connector-monitoring.md`
- Create: `scripts/alert_policy_connector_profound.yaml`

- [ ] **Step 1: Write the failing tests** in the three files above: job `profound-pull`, trigger `45 5 * * *` UTC, secret
  `profound-api-key`, created paused; a Sunday `profound-pull-deep` (`--days 120`) in a window where the three no-overlap rules
  still pass; `tag:profound` in the nightly and deep builds; the policy watches `profound-pull`.
- [ ] **Step 2: Run** `pytest tests/test_deploy_connector_jobs_script.py tests/test_deploy_refresh_schedules_script.py tests/test_connector_alert_policies.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement**, with a one-hour task timeout, then run again. Expected: PASS.
- [ ] **Step 4: Commit** `feat(profound): deploy, schedules and alerts`. Push, open the PR into `dev`, check CI.
- [ ] **Step 5: Paul, by hand, after it reaches `main`:** create the `profound-api-key` secret and its grant, check the Neon
  read-only role can read `clients.profound_category_id`, run the deploy script. **Each needs Paul's yes.**
- [ ] **Step 6: Fill history** from 2026-03-13 for Avenue Z, pausing the triggers first as the runbook says. Check 1 row per day
  in `mart_profound_answers` by day count, with no gap. Then resume the trigger and wait for three clean nights.

---

# PR 4: the app reads Profound from BigQuery

Branch `feat/aeo-profound-bq`. Needs PR 0 and PR 3's tables.

### Task 9: One switch point, same rows

**Files:**
- Create: `lib/bq/profound.ts`, `lib/profound/report-source.ts`
- Modify: `lib/bq/backend.ts` (`BqSource` and `FLAG` gain `profound: 'DATA_BACKEND_PROFOUND'`), `lib/profound/visibility-v2.ts`,
  `models-v2.ts`, `topics-prompts-v2.ts`, `.env.example`
- Test: `lib/bq/profound.test.ts`, `lib/profound/report-source.test.ts`

**Interfaces:**
- Consumes: `profoundReportWindow`, `profoundPostAll`, `bqRows`, `martRef`, `assertCovers`, `BqUnavailable`, `logBqFallback`.
- Produces:

```ts
export type ProfoundReport =
  | { kind: 'brands'; assets: string[]; by?: 'date' | 'model' }        // visibility_score, share_of_voice
  | { kind: 'topicCells'; assets: string[] }                           // topic, model, asset_name: mentions_count, executions
  | { kind: 'promptRuns' }                                             // prompt_id, prompt, topic, model: executions
  | { kind: 'assetPrompts'; asset: string }                            // prompt_id, model: mentions_count, average_position
  | { kind: 'citations'; by?: 'model' }                                // hostname: citation_share, count
export type ProfoundScope = { slug: string; categoryId: string }
/** Rows for an inclusive range, from BigQuery when it can answer exactly, else from Profound. */
export function profoundReport(scope: ProfoundScope, range: { startDate: string; endDate: string }, report: ProfoundReport, maxRows?: number): Promise<ProfoundNamedRow[]>
/** Throws BqUnavailable when it cannot answer. */
export function readProfoundMart(scope: ProfoundScope, range: { startDate: string; endDate: string }, report: ProfoundReport): Promise<ProfoundNamedRow[]>
export const PROFOUND_HISTORY_FROM: Record<string, string> // category id -> first day held; an unlisted category is never served from BigQuery
```

- [ ] **Step 1: Write the failing tests**

```ts
// Vendor path: each kind sends exactly the body its fetcher sends today (copied from the current tests), through profoundReportWindow.
// Switch off, or client not in BQ_CLIENTS: bqRows is never called.
// Range starts 2026-03-12 for a category held from 2026-03-13: vendor, one bq_fallback line, reason 'unsupported', served 'live'.
// Mart newest day is 2026-12-08, range ends 2026-12-09: vendor, reason 'stale'.
// Range ends today: the vendor answers (marts end yesterday). The year to date ends yesterday, so BigQuery answers it.
// bqRows rejects or times out: vendor, reason 'error'.
// A range with no finished day: [], and neither source is called.
// SQL formulas, against a fake bqRows that checks the parameters and returns fixture rows:
//   visibility_score = mentions / all executions in the group; share_of_voice = mentions / mentions of ALL brands, tracked or not
//   average_position = sum(position_sum) / sum(mentions that have a position), null with none
//   citation_share = mean over the models in the range of (hostname count / that model's count); with by 'model', that model's share
// A tracked brand with no mention has no row, as with Profound.
```

- [ ] **Step 2: Run** `npx vitest run lib/bq lib/profound`. Expected: FAIL.
- [ ] **Step 3: Implement.** The three v2 fetchers call `profoundReport` in place of `profoundPostAll`; nothing after that
  changes. Numbers come
  back as numbers: `bqRows` may give strings for large integers. `getProfoundOverview`, sentiment and cited URLs stay on the vendor.
- [ ] **Step 4: Run** it and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo): Profound report rows can come from BigQuery, off by default`

### Task 10: Prove it, then switch on

**Files:**
- Modify: `scripts/bq-shadow-compare.ts`

- [ ] **Step 1: Add the source `profound`**: `getProfoundVisibilityV2`, `getProfoundModelsV2`, `getProfoundTopicsPromptsV2` on
  `last_7_days`, `last_30_days`, `last_90_days`, `last_month` and one single day, each with previous period and no comparison. The
  script already exits non-zero on a fallback, which for a range ending before today means the marts are short.
- [ ] **Step 2: Run** `TZ=UTC CACHE_DISABLE=1 npx tsx --env-file=.env.local scripts/bq-shadow-compare.ts avenue-z profound`.
  Expected: exit 0. One known kind of difference is a share of voice off by under 0.1 points, reported as `TIE`. Investigate
  anything else before going on.
- [ ] **Step 3: Measure** sections 02 to 04 cold. Expected: 2 to 4 s each, against 12 to 40 s.
- [ ] **Step 4: Commit** `test(aeo): compare Profound from BigQuery with the vendor`. Push, open the PR, check CI.
- [ ] **Step 5: Switch on, with Paul's yes each time**, staging first: `DATA_BACKEND_PROFOUND=bq`, with `avenue-z` already in or
  added to `BQ_CLIENTS`. Adding a client there also turns on any ad source already set to `bq`, so check which it has first.
  Watch for `bq_fallback` with `source=profound` for three days, then production. Switching back is removing the variable.

---

# Stop: Paul decides on Peec

Content Impact and the Peec tab still ask Peec directly. Peec PRs 5 and 6 of the spec are not planned here on purpose: most
clients are moving to Profound, and one thing is still untested (whether pages by tag can be rebuilt from prompt tags). If a
client will stay on Peec, write their plan then, from spec 6.2 and this plan's Tasks 6 to 10.
