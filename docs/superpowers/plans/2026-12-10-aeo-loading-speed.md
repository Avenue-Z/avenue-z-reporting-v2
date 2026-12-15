# AEO Loading Speed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** AEO Overview v2 and Content Impact show each section as soon as its own data is in, and Profound's figures and Peec's
long page lists come from BigQuery where it can answer exactly.

**Architecture:** First the page: every request still starts once and at once, but each section waits only for its own. Then
the data: nightly Profound and Peec connectors in the warehouse repo store daily counts, and the app's fetchers ask one function
per provider for report rows, which reads BigQuery or the vendor and returns the same shape.

**Tech Stack:** Next.js 16 (RSC, Suspense), TypeScript, Vitest; Python 3 connectors on Cloud Run, BigQuery, dbt 1.9, pytest.

**Spec:** `docs/superpowers/specs/2026-12-10-aeo-loading-speed-design.md`

## Global Constraints

- PRs 0, 0b, 1, 2, 4 and 6 go to this repo's `dev`; PRs 3 and 5 go to `Avenue-Z/data-warehouse` `dev`. Each has its own review. Never push to `main` or `staging`.
- Only PRs 0 and 0b may change a number a client sees, with one exception: where Peec's list is cut short today (the page shows
  `--` or "Partial data for this period"), PR 6 shows the whole figure.
- The `[content-impact]`, `[aeo]` and `[aeo-kpis]` log lines keep their text. `--`, "None" and `0` keep their meanings.
- Old layouts (v1 Overview) make the same requests and render the same.
- Every `Suspense` fallback carries `data-export-pending=""`, so the PDF waits for it.
- Each vendor request is made once per page. Profound allows three in flight per key; Peec allows 200 requests a minute per
  project, shared by staging, production and the connector.
- A range is served from BigQuery only when, for every day in it, the rows being read match the count recorded for that day
  (spec 6.2). An empty day is on record with `0` rows; a day that never loaded is not on record; a day whose count is NULL is
  unverified. Counts are compared with `is distinct from`, never `!=`, which skips NULLs. The check runs in the statement
  that returns the figures. Its result is never cached, returned or looked up on its own.
- When BigQuery cannot answer exactly, the request goes to the vendor and one `bq_fallback` line is logged with `served: 'live'`.
- Warehouse: no prod write without Paul's yes; no `lookback_days` project var; daily counts in raw, never rates; pulls at most
  31 days a chunk; nightly 35 days, weekly 120; secrets granted by Paul by hand, never logged.
- Both repos: no client figures in code, fixtures, PRs or docs. This one is public.
- Local scripts need `TZ=UTC CACHE_DISABLE=1`. Dashboard scripts run with `npx tsx --env-file=.env.local`.
- A new test file must match `vitest.config.ts` `include`. Every path below already does.

## Review Focus

1. 1 January: the year to date has no finished day. The page shows its other sections and an empty trend, not an error. (Task 1)
2. "This month" opened on the 1st: no finished day yet, so empty states rather than a load error. (Task 1)
3. One Content Impact request fails or hangs: only the sections that use it show `--` or wait. (Task 4)
4. A custom range that starts before 13 March 2026: the vendor answers, never a short BigQuery total. (Task 10)
5. Last night's pull failed, or one day in the middle of the range never loaded: the vendor answers; no day is silently
   missing. A day that loaded with nothing to report does not count as missing. (Tasks 7, 8, 10, 12, 13 and 14)

---

# PR 0: Profound's last day

Branch `fix/profound-end-date`. Ships alone and first: it changes numbers clients see. **It must be live before 1 January 2027.**

Checked live 10 Dec 2026: `/v1/reports/visibility` and `/v1/reports/citations` leave out `end_date`, refuse an end date after
today, and refuse a start equal to the end (both 422). `/v2/reports/sentiment` and the answer stream include the end date.
**"Today" is US Eastern:** Profound reads a date as midnight Eastern, so it refuses the UTC date until then (checked live 11 Dec).
On 1 January the year-to-date request starts and ends the same day, so both `getProfoundOverview` and `getProfoundVisibilityV2`
would fail whole, old and new Overview alike.

### Task 1: One helper for the report window

> **Built: PR #747** (review record #748). Three things changed from the steps below. `today` defaults to `profoundToday()`, the
> US Eastern date. `profoundReportWindows(main, compare, today?)` returns `{ current, prior }` with equal numbers of finished
> days, and the four fetchers with a comparison use it. Cited Sources returns the empty result, and sends nothing, when the
> range has no finished day.

**Files:**
- Create: `lib/profound/report-window.ts`
- Modify: `lib/profound/client.ts` (lines 522 to 540), `visibility-v2.ts`, `models-v2.ts`, `topics-prompts-v2.ts`,
  `cited-urls.ts` (`fetchCategories` only)
- Test: `lib/profound/report-window.test.ts`, `overview-compare.test.ts`, `visibility-v2.test.ts`, `models-v2.test.ts`,
  `topics-prompts-v2.test.ts`, `cited-urls.test.ts`

**Interfaces:**
- Produces: `profoundReportWindow(range: { startDate: string; endDate: string }, today?: string): { start_date: string; end_date: string } | null`.
  Takes an inclusive range. Null means the range holds no finished day: the caller uses `[]` and sends nothing.

**Edge cases** (re-check each line before the first test; the final list goes in the commit body)

Subject: the report dates in the five fetchers, the range helpers that feed them, and `profoundPost` / `profoundPostAll`.

| # | Category | What breaks | Where | Disposition |
|---|---|---|---|---|
| 1 | external failure | 422 when start equals end: a one-day range, and 1 January's year to date, fail the whole Overview | `client.ts:530`, `visibility-v2.ts:112` | fix |
| 2 | external failure | 422 for an end date after today, which "end plus one day" would send for a range ending today | new helper | fix |
| 3 | external failure | Timeout, 429 and non-200 | `client.ts:79-110` | decline: already handled there |
| 4 | operator visibility | A Profound error logs path and body text but not the client, on the v2 fetchers | `client.ts:101` | file |
| 5 | bounds | One more day of rows per request; `profoundPostAll` stops at 50,000 and warns | `report-rows.ts:24` | decline |
| 6 | input boundary | A custom range in the future or reversed | `parseDateRange` | fix: null, so no request |
| 7 | state | Cached entries hold the short range for up to an hour | each fetcher's `version` | fix: bump |
| 8 | security | None identified | | |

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
- [ ] **Step 3: Implement.** `today` defaults to the current US Eastern date. The year to date becomes the range
  1 January to today through the same helper, which sends what it sends now on every other day. Bump every changed fetcher's
  cache `version` with a one-line reason.
- [ ] **Step 4: Run** `npx vitest run lib/profound components/report-sections/peec-ai components/report-sections/profound-ai`
  and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Check live**, read-only: one script compares `getProfoundVisibilityV2` for a 7-day range with the sum of its
  seven single days. Expected: the same mention counts. Put "7 of 7 days" in the PR, no figures.
- [ ] **Step 6: Commit** `fix(profound): include the last day of the range`. Push, open the PR, check CI. Say in the PR that
  Profound figures move slightly on production, and that Melena should hear first.

---

# PR 0b: Peec's lists, read whole

Branch `fix/peec-whole-lists`. Ships alone: it changes numbers on the v1 Overview, on old dates too. It is also the cheapest
speed-up here.

Checked live 10 Dec 2026: the yearly trend request reads 500 rows at a time and stops at 10,000. Avenue Z has 16,168, so its
trend gets 213 of 344 days. One page of 10,000 takes 1 to 2 s; the small pages take 6 to 10 s and return the same rows. The
per-prompt request stops at 5,000 rows (Avenue Z has 20,727; a second client is under 10,000). Production sends the same requests.

### Task 2: Bigger pages and no silent cut

> **Built: PR #749** (review record #750). `fetchAllRows` does not log; its callers do, naming the client. The prompt cut did not
> lose any prompt's figures: it dropped rows without a mention, so some prompts read too high. Those rows also come without
> their position fields, so `withMeasuresFilled` fills them wherever brand rows are added up.

**Files:**
- Modify: `lib/peec/client.ts` (`fetchAllRows`, and the two `prompt_id` requests in `getPeecOverviewImpl`), `lib/peec/visibility-v2.ts`
  (`YTD_MAX_ROWS`), `lib/peec/topics-prompts-v2.ts` (`PAGE_SIZE`)
- Test: `lib/peec/fetch-all-rows.test.ts`, `overview-compare.test.ts`, `visibility-v2.test.ts`, `topics-prompts-v2.test.ts`

**Interfaces:**
- Produces: `fetchAllRows(body, projectId?, maxRows = 100_000, pageSize = 10_000, signal?)`. It does not log. Each caller warns in
  the style the v2 fetchers use, naming the client. `getPeecOverviewImpl` gains
  `[peec] overview <trend|YTD trend|prompt|prior prompt> rows hit 100000 for <slug>; figures may be partial`.

**Edge cases** (re-check each line before the first test; the final list goes in the commit body)

Subject: `fetchAllRows`, its callers, `peecPost` / `peecRequest`, and what `getPeecOverviewImpl` does with the rows.

| # | Category | What breaks | Where | Disposition |
|---|---|---|---|---|
| 1 | bounds | The trend stops at 10,000 rows with no word of it | `client.ts:520` | fix |
| 2 | bounds | The prompt rows stop at 5,000, current and prior | `client.ts:663`, `:683` | fix |
| 3 | operator visibility | v1 never says a list was cut | `client.ts:687` | fix: warn, naming the client |
| 4 | bounds | The result could pass the cache's 2 MB limit | `getPeecOverview` | fix: measured in Step 5 |
| 5 | bounds | Domains stop at 5,000, queries at 2,000, domains by model at 10,000 | `client.ts:656`, `:664`, `:675` | file: other figures, not this PR |
| 6 | external failure | 429, timeout, a failed page | `peecRequest` | decline: already retried there; a failed page still rejects |
| 7 | input boundary | `page.data` missing is read as no rows | `client.ts:536` | decline: unchanged |
| 8 | state | Rows can move between pages mid-read; 20 times fewer pages makes it rarer | `fetchAllRows` | decline: 0 rows differed, checked live |
| 9 | state | Cached entries hold the short lists for up to an hour | `getOverview` `version` | fix: bump |
| 10 | security | None identified | | |

- [ ] **Step 1: Write the failing tests**

```ts
// 16,168 rows: two requests, offsets 0 and 10,000, every row returned.
// Exactly 10,000 rows: a second request, which returns none, and no warning.
// More than maxRows: stops at maxRows. From getPeecOverview, that warns once, naming the client; a whole list warns never.
// getPeecOverview: the client's prompt on row 5,001 is in trackedPrompts with its figures, current and prior.
// getPeecOverview: a trend of 344 days x 47 brands gives 344 points in dailyVisibility.
// visibility v2: the same trend is whole, in two requests.
```

- [ ] **Step 2: Run** `npx vitest run lib/peec`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement.** Set `YTD_MAX_ROWS` to 50,000 and topics' `PAGE_SIZE` to 10,000. Bump `getOverview`'s cache version.
- [ ] **Step 4: Run** `npx vitest run lib/peec components/report-sections` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Check live**, read-only, for Avenue Z and Renaissance: trend days equal the days elapsed since each one's first day
  this year; the overview result stays under 1.5 MB as JSON (the cache stops at 2 MB); `getPeecVisibilityV2` cold in about 3 to
  6 s, against 7 to 16 s.
- [ ] **Step 6: Commit** `fix(peec): read the trend and prompt lists whole`. Push, open the PR, check CI. Say in the PR which charts
  move and for whom, with no figures.

---

# PR 1: Content Impact by section

Branch `perf/content-impact-sections`. The cosmetic plan's PR 4 builds on these files.

### Task 3: Pin the page, then move the requests out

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

### Task 4: Each section waits for its own data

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

### Task 5: Sections 02 to 05 stop waiting for the overview request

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

### Task 6: Warm staging every hour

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

### Task 7: The connector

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
| `profound_api_days` | none: one row per day of the pull, last in `TABLES` and in what `pull` returns | `ANSWERS_ROWS, MENTIONS_ROWS, CITATIONS_ROWS` |

- `_write_tables` writes the tables in the order `pull` returns them, each in its own transaction, so a run that stops part way
  leaves no new days row. The counts are the rows `pull` returns for that day.
- `CLIENTS_QUERY` gains `profound_category_id`; `accounts()["profound"]` lists each category once.

- [ ] **Step 1: Write the failing tests**

```python
# Day D is asked for as start_date D, end_date D + 1.
# A pull for 3 days sends each request per day; a page of 10,000 rows is followed by offset 10,000.
# Columns are named from info.query, which Profound returns in alphabetical order: a fixture with reversed metrics still loads right.
# info.query missing: raises. Rows received != info.total_rows: raises, nothing returned for that chunk.
# The same key twice in one day (for example one prompt_id, model, asset_name): raises, naming the table and day, not the brand.
# A day with answers rows but no citations: allowed. A finished day with no answers row: raises.
# profound_api_days: last in the result; one row per day of the window; counts equal the rows returned for that day; a day with
#   answers and no citations has CITATIONS_ROWS 0. No count is ever None.
# executions, mentions_count or count null or missing in a row: raises. average_position may be null.
# Through `main` with a fake client: the citations write raises, so nothing is written to profound_api_days.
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

### Task 8: dbt models

**Files:**
- Create: `dbt/models/sources/_profound_api__sources.yml`, `staging/profound/stg_profound_{answers,mentions,citations,days}.sql`,
  `core/profound/fct_profound_{answers,mentions,citations}.sql`,
  `marts/profound/mart_profound_{answers,mentions,citations,days}.sql`, and each folder's `__models.yml`
- Test: dbt unit tests in `staging/profound/_profound__unit_tests.yml`, data tests in the `__models.yml` files

**Interfaces:**
- Produces, read by the app: every mart has `ACCOUNT_ID` (the category id), `event_date`, and
  - `mart_profound_answers`: `prompt_id, prompt, topic, model, executions`
  - `mart_profound_mentions`: `prompt_id, topic, model, asset_name, mentions, position_sum` (`average_position × mentions`, null
    when Profound gave no position). `topic` comes from the day's answers row.
  - `mart_profound_citations`: `model, hostname, citations`
  - `mart_profound_days`: `answers_rows, mentions_rows, citations_rows`. One row per account and day the connector recorded, with
    its counts as recorded. It does not judge whether a day is complete: each read does (Task 10). So the three marts keep raw's
    grain, one row per raw row.

- [ ] **Step 1: Write the failing tests**: unique and not-null on each mart's key, `mart_profound_days` included; not-null on
  `executions`, `mentions`, `citations` and the three `_rows` columns; every mention row has an answers row for the
  same day, prompt and model; `mentions <= executions`; a unit test that a re-pulled day replaces, not adds to, the old one.
  A data test that, for every account and day in `mart_profound_days`, each mart holds exactly the recorded number of rows (none =
  `0`), compared with `is distinct from`, and that no mart has a day that isn't recorded: it fails the nightly build, so the
  alert fires. Unit tests for it: a day with `citations_rows` 0 and no citation rows passes; a day that says 5 mentions where the
  mart holds 4 fails; a day with `citations_rows` NULL fails, with or without citation rows.
- [ ] **Step 2: Run** `dbt build --select tag:profound --target dev`. Expected: FAIL, models missing.
- [ ] **Step 3: Implement** like the LinkedIn models: incremental `insert_overwrite` by `event_date`, `lookback_start(35)`, tag
  `profound`, marts as tables (the app's reader sees only `marts`).
- [ ] **Step 4: Run** it again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(profound): staging, core and marts`

### Task 9: Schedules, alerts, history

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
- [ ] **Step 6: Fill history** from 2026-03-13 for Avenue Z, pausing the triggers first as the runbook says. Check that
  `mart_profound_days` has every day from then to yesterday, with no gap, and that the data test of Task 8 passes. Then resume the trigger and wait for three clean nights.

---

# PR 4: the app reads Profound from BigQuery

Branch `feat/aeo-profound-bq`. Needs PR 0 and PR 3's tables.

### Task 10: One switch point, same rows

**Files:**
- Create: `lib/bq/coverage.ts`, `lib/bq/profound.ts`, `lib/profound/report-source.ts`, `scripts/bq-coverage-check.ts`
- Modify: `lib/bq/backend.ts` (`BqSource` and `FLAG` gain `profound: 'DATA_BACKEND_PROFOUND'`), `lib/bq/errors.ts`
  (`BqFallbackReason` gains `'gap'`), `lib/profound/visibility-v2.ts`, `models-v2.ts`,
  `topics-prompts-v2.ts`, `.env.example`
- Test: `lib/bq/coverage.test.ts`, `lib/bq/profound.test.ts`, `lib/profound/report-source.test.ts`

**Interfaces:**
- Consumes: `profoundReportWindow`, `profoundReportWindows`, `profoundToday`, `profoundPostAll`, `bqRows`, `martRef`,
  `BqUnavailable`, `logBqFallback`, `mart_profound_days`. Not `assertCovers`: it looks only at the newest day, in its
  own cached query. (The ad sources keep using it; their gap is #785.)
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

// lib/bq/coverage.ts, used by both providers. The only way either reader reaches a data mart.
/** `marts`: every data mart the report reads, with the days column that records its row count. `report`: a SELECT over the CTEs
 *  `f_<name>`, each already cut to @account, @start and @end. One statement, shaped as below. `ref` is for the check script. */
export function coveredSql(q: { days: string; marts: Record<string, { table: string; recorded: string }>; report: string }, ref?: (table: string) => string): string
/** The report's rows, [] when a complete range has none. Throws BqUnavailable: 'unsupported' when no day is recorded or bad_day is
 *  before first_day, 'stale' when it is after last_day, else 'gap'. The message names bad_day. No row at all is no verdict: 'error'. */
export function coveredRows(rows: Record<string, unknown>[]): Record<string, unknown>[]
```

The statement, for one data mart (tried on BigQuery 15 Dec with made-up inline rows, with one and with two marts, on the cases of
Step 5):

```sql
with f_mentions as (select * from <mart> where ACCOUNT_ID = @account and event_date between date(@start) and date(@end)),
days as (select * from <days mart> where ACCOUNT_ID = @account),
coverage as (
  select
    (select cast(min(event_date) as string) from days) as first_day,
    (select cast(max(event_date) as string) from days) as last_day,
    (select cast(min(day) as string)
       from unnest(generate_date_array(date(@start), date(@end))) as day
       left join days as d on d.event_date = day
       left join (select event_date, count(*) as n from f_mentions group by event_date) as m on m.event_date = day  -- one per mart
      where d.mentions_rows is distinct from ifnull(m.n, 0)) as bad_day                                            -- or … per mart
),
report as (<report>)
select c.first_day, c.last_day, c.bad_day, r.*
from (select *, bad_day is null as covered from coverage) as c
left join (select *, true as is_row from report) as r on r.is_row = c.covered
```

`is distinct from` catches a day with no record and a day whose count is NULL: both differ from every number, 0 included. With
`!=` a NULL count passes, and the trial returned a total that was a day short.

It always returns at least one row. With a bad day, that row carries the day and no figures. With a complete range and nothing to
report, `is_row` is null. A CTE must not share a name with a column (`mentions`), or BigQuery reads the name as the whole row.

| Kind | Marts it reads, so checks |
|---|---|
| `brands`, `topicCells` | answers, mentions |
| `promptRuns` | answers |
| `assetPrompts` | mentions |
| `citations` | citations |

- [ ] **Step 1: Write the failing tests**

```ts
// coveredRows: bad_day 2026-12-09 between first_day and last_day: 'gap', message names it. Before first_day, or first_day null:
//   'unsupported'. After last_day: 'stale'. Complete with is_row null: []. The verdict columns never reach the caller.
//   No rows from BigQuery: throws 'error', never [].
// coveredSql: every mart in `marts` is counted and compared; the counted CTE is the one the report selects from; a report that
//   names a mart not in `marts` throws. Every count is compared with `is distinct from`; the SQL holds no `!=`.
// Warm cache across a rebuild, through profoundReport, for every kind, with lib/cache on and not stubbed (as in
//   reach.cache.test.ts) and a fake warehouse behind bqRows that holds recorded counts and fact rows and answers the statement from both:
//     1. 8 to 10 December loaded. The range is read from BigQuery, and every other kind is read too, so all caches are warm.
//     2. A rebuild drops the 9th's fact rows. The day record still has the 9th.
//     3. The same read again: the vendor is asked for the whole range and its rows are returned; one bq_fallback line, reason
//        'gap', naming 2026-12-09, served 'live'. No figure from step 2's marts is returned.
//     4. The 9th is loaded again: BigQuery answers.
//   bqRows is called exactly once per read, and every call holds both the days mart and the data mart: no separate lookup.
// Interior gap through profoundReport, for every kind: the marts hold rows for 8 and 10 December and the days mart lacks the 9th.
//   The vendor is asked for the whole range and its rows are returned; one bq_fallback line, reason 'gap', served 'live'.
// The 9th recorded with citations_rows 0 and no citation rows on it: BigQuery answers, and the vendor is not called.
// The 9th recorded with a NULL count, for every kind and each count it checks, its facts missing and then present: the vendor
//   answers, reason 'gap', naming the 9th. A NULL in a count the kind doesn't check changes nothing.
// A gap in the comparison range only: that request goes to the vendor; the current range is still read from BigQuery.
// Vendor path: each kind sends exactly the body its fetcher sends today (copied from the current tests), through profoundReportWindow.
// Switch off, or client not in BQ_CLIENTS: bqRows is never called. Mart holds nothing for the category: vendor, 'unsupported'.
// Range starts 2026-03-12 for a category held from 2026-03-13: vendor, one bq_fallback line, reason 'unsupported', served 'live'.
// Mart newest day is 2026-12-08, range ends 2026-12-09: vendor, reason 'stale'.
// The fetchers pass windows cut by profoundReportWindows, so current and prior hold equal numbers of days from either source.
// A day is Profound's, US Eastern: at 02:43 UTC on 11 Dec, "today" is 10 Dec for both sources.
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
- [ ] **Step 3: Implement.** `readProfoundMart` is `coveredRows(await bqRows(coveredSql(…), …))` for every kind, uncached. The fetchers' own
  page caches hold figures that were checked when they were read, as they hold the vendor's today. The three v2 fetchers call
  `profoundReport` in place of `profoundPostAll`; nothing after that changes. Numbers come back as numbers: `bqRows` may give
  strings for large integers. `getProfoundOverview`, sentiment and cited URLs stay on the vendor.
- [ ] **Step 4: Run** it and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Run the real SQL.** `scripts/bq-coverage-check.ts profound` sends every kind's own statement to BigQuery with `ref`
  swapped for made-up inline rows, so it reads no table and needs no new access. For each kind: complete; the 9th recorded but
  its rows gone; the 9th not recorded; the 9th recorded as empty; the 9th's count NULL, its rows gone and then present, once per
  count the kind checks; one row short; all days empty; a start before the first day; an end after the last. Expected: figures for
  the complete and empty cases, and the right reason and day for the rest. CI has no
  BigQuery key, so paste the output in the PR.
- [ ] **Step 6: Commit** `feat(aeo): Profound report rows can come from BigQuery, off by default`

### Task 11: Prove it, then switch on

**Files:**
- Modify: `scripts/bq-shadow-compare.ts`

- [ ] **Step 1: Add the source `profound`**: `getProfoundVisibilityV2`, `getProfoundModelsV2`, `getProfoundTopicsPromptsV2` on
  `last_7_days`, `last_30_days`, `last_90_days`, `last_month` and one single day, each with previous period and no comparison. The
  script already exits non-zero on a fallback, which for a range ending before today means the marts are short.
- [ ] **Step 2: Run** `scripts/bq-coverage-check.ts profound` again, then
  `TZ=UTC CACHE_DISABLE=1 npx tsx --env-file=.env.local scripts/bq-shadow-compare.ts avenue-z profound`.
  Expected: exit 0. One known kind of difference is a share of voice off by under 0.1 points, reported as `TIE`. Investigate
  anything else before going on.
- [ ] **Step 3: Measure** sections 02 to 04 cold. Expected: 2 to 4 s each, against 12 to 40 s.
- [ ] **Step 4: Commit** `test(aeo): compare Profound from BigQuery with the vendor`. Push, open the PR, check CI.
- [ ] **Step 5: Switch on, with Paul's yes each time**, staging first: `DATA_BACKEND_PROFOUND=bq`, with `avenue-z` already in or
  added to `BQ_CLIENTS`. Adding a client there also turns on any ad source already set to `bq`, so check which it has first.
  Watch for `bq_fallback` with `source=profound` for three days, then production. Switching back is removing the variable.

---

# PR 5: Peec connector and tables (`Avenue-Z/data-warehouse`)

Branch `feat/peec-connector` off `dev`. Same skills and patterns as PR 3, and it reuses PR 3's `x-api-key` redirect rule: if
Peec goes first, that change moves here. Two tables only, because only Peec's page lists are slow (spec, section 3).

### Task 12: The connector

**Files:**
- Create: `src/app/connectors/peec/__init__.py`, `src/app/connectors/peec/FIELDS.md`, `tests/acceptance/DW-<n>/test_peec_connector.py`,
  `tests/acceptance/DW-<n>/fixtures/*.json` (made-up sites only)
- Modify: `src/app/connectors/_shared/accounts.py`, `contract.yaml`

**Interfaces:**
- Produces: `TABLES`, `kind="daily"`, `account_column="PROJECT_ID"`, `date_column="DATE"`, and the same `pull` signature as Task 7:

| Table | Request (one day, `POST /reports/urls`) | Columns besides `PROJECT_ID`, `DATE` |
|---|---|---|
| `peec_api_pages` | no dimensions | `URL, TITLE, CLASSIFICATION, RETRIEVAL_COUNT, CITATION_COUNT` |
| `peec_api_page_prompts` | `prompt_id, model_channel_id, model_id` | `URL, PROMPT_ID, MODEL_CHANNEL_ID, MODEL_ID, RETRIEVAL_COUNT, CITATION_COUNT, MENTIONED_BRAND_IDS` (sorted, comma-joined) |
| `peec_api_days` | none: one row per day of the pull, last, as `profound_api_days` in Task 7 | `PAGES_ROWS, PAGE_PROMPTS_ROWS` |

- `CLIENTS_QUERY` gains `peec_customer_project_id`; `accounts()["peec"]` lists each project once.

- [ ] **Step 1: Write the failing tests**

```python
# Day D is asked for as start_date D, end_date D (Peec includes the end date, unlike Profound).
# 10,000 rows on a page: offset 10,000 follows. The same key on two pages: the day is read again once; repeated again, raises.
# The two tables must agree: per page, page_prompts' counts add up to pages' counts. A difference raises, naming the day only.
# peec_api_days: last in the result; one row per day of the window; counts equal the rows returned for that day. A day Peec
#   answers with no pages at all: allowed, and both counts are 0, never None. A day that raises leaves no days row.
# retrieval_count or citation_count null or missing in a row: raises.
# A null classification or title is kept as null. mentioned_brands missing or []: ''.
# An answer naming another project than the one asked for, or a 403: raises. Nothing is written for that project.
# 429 waits Retry-After, else X-RateLimit-Reset; 401 raises at once; a non-JSON 200 raises.
# The key comes from PEEC_AI_CUSTOMER_TOKEN and is absent from every log record, exception and cross-host redirect.
# accounts(): null, '' and a duplicate peec_customer_project_id.
```

- [ ] **Step 2: Run** `pytest tests/acceptance/DW-<n> -q`. Expected: FAIL.
- [ ] **Step 3: Implement.** One request at a time, so a pull stays far under 200 requests a minute. `/reports/urls` gives no total
  row count, which is why the two tables check each other. Record in `FIELDS.md` whether a response names its project; if it
  doesn't, drop that half of the test and say so there.
- [ ] **Step 4: Run** `pytest -q` and `scripts/local-ci.sh`. Expected: PASS.
- [ ] **Step 5: Dry run** one day for Renaissance and Avenue Z. Expected: row counts in the log, no write.
- [ ] **Step 6: Commit** `feat(peec): daily pages and pages by prompt and model`

### Task 13: Models, schedules, alerts, history

**Files:**
- Create: `dbt/models/sources/_peec_api__sources.yml`, `staging/peec/stg_peec_{pages,page_prompts,days}.sql`,
  `core/peec/fct_peec_{pages,page_prompts}.sql`, `marts/peec/mart_peec_{pages,page_prompts,days}.sql`, each folder's `__models.yml`,
  `staging/peec/_peec__unit_tests.yml`, `scripts/alert_policy_connector_peec.yaml`
- Modify: the same scripts, runbook, note and tests as Task 9

**Interfaces:**
- Produces, read by the app: `mart_peec_pages` (`ACCOUNT_ID, event_date, url, title, classification, retrieval_count,
  citation_count`) and `mart_peec_page_prompts` (`ACCOUNT_ID, event_date, url, prompt_id, model_channel_id, model_id,
  retrieval_count, citation_count, mentioned_brand_ids`). Both cluster by `ACCOUNT_ID`. And `mart_peec_days` (`ACCOUNT_ID,
  event_date, pages_rows, page_prompts_rows`): the recorded counts, as `mart_profound_days` in Task 8.

- [ ] **Step 1: Write the failing tests**: unique and not-null on each key, `mart_peec_days` included; not-null on
  `retrieval_count`, `citation_count`, `pages_rows` and `page_prompts_rows`; every `page_prompts` page is in `pages` that day, with
  equal counts; a re-pulled day replaces the old one; Task 8's data test on the recorded counts, and its unit tests, for
  these two marts, plus a day with `0` and `0` and no rows in either mart, which passes; job `peec-pull`, trigger `0 6 * * *` UTC, secret `peec-customer-token`,
  created paused; a Sunday `peec-pull-deep` (`--days 120`) that passes the no-overlap rules; `tag:peec` in both builds.
- [ ] **Step 2: Run** `dbt build --select tag:peec --target dev` and the three script tests. Expected: FAIL.
- [ ] **Step 3: Implement** as in Tasks 8 and 9, then run again. Expected: PASS.
- [ ] **Step 4: Commit** `feat(peec): models, schedules and alerts`. Push, open the PR into `dev`, check CI.
- [ ] **Step 5: Paul, by hand, after it reaches `main`:** create the `peec-customer-token` secret and its grant, check the Neon
  read-only role can read `clients.peec_customer_project_id`, run the deploy script. **Each needs Paul's yes.**
- [ ] **Step 6: Fill history.** First list the production clients that have a Peec project (read-only) and show Paul. Then, per client,
  find its first day with one `brands` by `date` request and fill from there: 2026-01-22 for Renaissance, 2025-03-28 for
  Avenue Z (both checked 10 Dec: pages exist from that day). Check that `mart_peec_days` has every day since,
  with no gap, and that the data test passes, then resume the trigger and wait for three clean nights.

---

# PR 6: the app reads Peec's page lists from BigQuery

Branch `feat/aeo-peec-bq`. Needs PR 5's tables, and `lib/bq/coverage.ts`, `scripts/bq-coverage-check.ts` and the `'gap'` reason from
Task 10. If Peec goes first, they are built here, with their tests.

### Task 14: One switch point, same rows

**Files:**
- Create: `lib/bq/peec.ts`, `lib/peec/page-source.ts`
- Modify: `lib/bq/backend.ts` (`peec: 'DATA_BACKEND_PEEC'`), `lib/peec/coverage-projection.ts` (its walk), `lib/peec/url-citations.ts`
  (`getOwnedUrlCitationsImpl`'s two walks), `lib/peec/cited-urls.ts` (the pages walk), `.env.example`, `vitest.config.ts` (add the new test)
- Test: `lib/bq/peec.test.ts`, `lib/peec/page-source.test.ts`

**Interfaces:**
- Consumes: `fetchAllPagesChecked`, `walkReportingDuplicates`, `bqRows`, `martRef`, `coveredSql`, `coveredRows`, `BqUnavailable`,
  `logBqFallback`, `mart_peec_days`.
- Produces:

```ts
export type PeecScope = { slug: string | undefined; projectId: string | undefined }
export type PeecPageGrain = 'page' | 'page-model' | 'page-prompt-model'
/** One walk's result for an inclusive range, in the shape walkReportingDuplicates returns today. */
export function peecPageRows(scope: PeecScope, range: { startDate: string; endDate: string }, grain: PeecPageGrain, label: string): Promise<{ rows: ApiUrlRow[]; complete: boolean; duplicateRows: number }>
/** Throws BqUnavailable when it cannot answer. */
export function readPeecPages(scope: { slug: string; projectId: string }, range: { startDate: string; endDate: string }, grain: PeecPageGrain): Promise<ApiUrlRow[]>
```

- [ ] **Step 1: Write the failing tests**

```ts
// Vendor path: each grain sends the dimensions its caller sends today (none; model_channel_id + model_id; prompt_id + model_id).
// Switch off, client not in BQ_CLIENTS, or no slug: bqRows is never called.
// Warm cache across a rebuild, for every grain: Task 10's four steps, with a fake warehouse holding pages and page prompts. At step
//   3 the vendor walks the whole range; nothing from the short marts is returned and `complete` is the walk's own. Once with the
//   9th dropped from both marts, and once from page_prompts only: a grain that reads page_prompts goes to the vendor, one that
//   reads only pages is still whole and stays on BigQuery. One bqRows call per read, holding the days mart and the data marts.
// Interior gap, for every grain: the marts hold rows for 8 and 10 December and mart_peec_days lacks the 9th. The vendor walks the
//   whole range and its result is returned, its own `complete` and `duplicateRows` included; one line, reason 'gap'.
// The 9th recorded with 0 and 0 and no pages on it: BigQuery answers with complete true, and the vendor is not called.
// The 9th recorded with a NULL count, for every grain and each count it checks, its rows missing and then present: the vendor
//   walks, reason 'gap', naming the 9th. page_prompts_rows NULL changes nothing for a grain that reads only pages.
// Start after end: bqRows is never called and the vendor answers as today. The statement would find no day to fault and report a
//   complete, empty range. (Profound never gets there: profoundReportWindow already answers [] for it.)
// Range starts before the first day on record, or none is: vendor, 'unsupported'. Ends after the newest day: 'stale'.
//   Ends today: vendor. bqRows rejects: 'error'. Each logs one bq_fallback line with served 'live'.
// BigQuery path: complete true, duplicateRows 0.
// Counts add up over the days. citation_rate and citation_avg = citation_count / retrieval_count, 0 when retrieval_count is 0.
// classification and title: the newest day's value; title skips nulls.
// mentioned_brands: every id seen on any day in the range, as [{ id }].
// Order: retrieval_count descending, then url ascending, as Peec returns them.
// An address with a quote, a newline, a tab, '|' or an emoji survives the packing.
// coverage-projection, owned citations and cited-urls tests pass unchanged with the switch off.
```

- [ ] **Step 2: Run** `npx vitest run lib/bq lib/peec`. Expected: FAIL.
- [ ] **Step 3: Implement.** `readPeecPages` goes through `coveredSql` and `coveredRows` as in Task 10, naming every mart its grain reads, so
  `complete: true` always means every day is in the rows returned. `report` returns the rows
  packed: group them into 64 buckets of `to_json_string(array_agg(struct(…)))` and unpack in the app, then sort there. Packed,
  50,570 test rows took 1.7 s; plain rows took 4 s. Coverage's tag, domain, brand and `getUrlCitations` requests stay on Peec: each is one page of about 1 s. So do topics, models, brands and the trend.
- [ ] **Step 4: Run** it and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Run the real SQL**: `scripts/bq-coverage-check.ts peec`, every grain, the cases of Task 10 Step 5. Paste the output
  in the PR.
- [ ] **Step 6: Commit** `feat(aeo): Peec page lists can come from BigQuery, off by default`

### Task 15: Prove it, then switch on

**Files:**
- Modify: `scripts/bq-shadow-compare.ts`

- [ ] **Step 1: Add the source `peec`**: `getCoverageProjection`, `getOwnedUrlCitations` and `getPeecCitedUrls` on the ranges of
  Task 11. Print the live walk's `complete` and `duplicateRows` beside each result.
- [ ] **Step 2: Run** `scripts/bq-coverage-check.ts peec` again, then
  `TZ=UTC CACHE_DISABLE=1 npx tsx --env-file=.env.local scripts/bq-shadow-compare.ts renaissance peec`, then
  `avenue-z`. Expected: no difference on a range whose live walk was complete with 0 repeated rows. Otherwise at most
  `duplicateRows` pages may differ, always with BigQuery holding the extra row: check three of them against a one-day Peec
  request. Investigate anything else before going on.
- [ ] **Step 3: Measure** coverage cold with a comparison. Expected: under 5 s at 30 days (9 to 14 s before) and under 8 s at 90 days
  (24 to 30 s), with `complete: true` for Renaissance.
- [ ] **Step 4: Check memory**: the 90-day Content Impact render stays under the function's limit on a preview deployment.
- [ ] **Step 5: Commit** `test(aeo): compare Peec from BigQuery with the vendor`. Push, open the PR, check CI.
- [ ] **Step 6: Switch on, with Paul's yes each time**, staging first: `DATA_BACKEND_PEEC=bq`, one client at a time through
  `BQ_CLIENTS`, with the same warning as Task 11. Watch `bq_fallback` with `source=peec` for three days, then production.
