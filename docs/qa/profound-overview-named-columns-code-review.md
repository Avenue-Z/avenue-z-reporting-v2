# Code Review Record — `fix/profound-overview-named-columns` (PR #__FIX_PR__)

**Feature under review:** PR #__FIX_PR__, `fix(profound): read overview report columns by name, not position`

**Diff range reviewed:** `87782413..ccf63c66`, two commits on `fix/profound-overview-named-columns`, branched from `dev` at `87782413`. No unrelated code.

**Origin:** Thomas's review of PR #583 (AEO v2 slice 6, KPI tiles). He fed the real v1 `getProfoundOverview` a response in Profound's real column order and got visibility 350 for a true 18 and position 0.18 for a true 3.5. The column order was confirmed live on 25 Nov 2026 (read-only checks for slices 2, 3 and 5).

**Reviewers:** Paul and Thomas, on PR #__FIX_PR__. An independent review of `47212e41` (2 Dec) found it correct and in scope, with one condition (empty answers, §2) and three minors (findings 9 to 11), addressed in `ccf63c66`.

**This document changes no code.**

| Area | Files |
|---|---|
| Reader | `lib/profound/report-rows.ts` (new; byte-identical to the copy on `feat/aeo-v2-slice2-visibility`, blob `24b64ab9`) |
| Overview fetcher | `lib/profound/client.ts` (`getProfoundOverview` and its helpers) |
| Tests | `lib/profound/overview-named-columns.test.ts` (new), `lib/profound/overview-compare.test.ts` (fixture now carries `info.query`) |

---

## §1 How it works

**Who this changes.** It changes what the v1 Profound Overview shows for **every Profound client** (Avenue Z today): the brand rankings, the KPI cards, the competitor averages, the per-model breakdown and the tracked prompts. Slice 6 (#583) depends on it: its KPI tiles read these numbers. Request bodies are unchanged, so Profound is asked exactly the same ten questions.

**The bug.** Profound returns a report's dimensions **and** metrics in alphabetical order, not the order requested, and states the order it used in `info.query.dimensions` / `info.query.metrics`. The Overview read metrics by position. For `BRAND_METRICS` (requested `visibility_score, share_of_voice, average_position`, returned `average_position, share_of_voice, visibility_score`) that made "visibility" `average_position × 100` and "position" `visibility_score`. Share of voice sits in the middle either way, so it was right by accident. Dimensions were already split by shape (a date, a dotted hostname), which worked, and are now read by name too.

**The fix.** Every response goes through `report(path, body)` (`client.ts:447`), which calls `profoundPost` with the unchanged body and then `namedRows` (`client.ts:229`):

- `profoundRows` (`report-rows.ts:20`) names each row's columns from the response's own `info.query`. It throws when `info.query` is missing or a row's length differs from it.
- `namedRows` also refuses a response whose `info.query` lacks a column the request asked for, so a renamed column can never read as 0.
- On either failure the Overview **rejects** (no numbers rather than wrong ones) and logs `[profound] overview client=<slug> <path> dimensions=<…> metrics=<…>: <message>`, column names only, no data values. `cached()` records the failure for health and does not cache it.
- Cache version `v5 → v6` (`client.ts:628`): v5 entries hold the misread values.

**Where each number comes from, by name.** All windows are as before: current = the page range, prior = the compare window, YTD = 1 Jan to today. Every request carries `pagination.limit: 2000` and no `order_by` (see finding 2).

| Overview field | Request (`/v1/reports/…`, dimensions) | Read |
|---|---|---|
| `brandRankings[].visibility / sov / position` | visibility, `asset_name`, current | `visibility_score × 100`, `share_of_voice × 100`, `average_position` |
| `…Delta` | same, prior window | current minus prior by `asset_name`; a brand absent from prior has delta 0 |
| `isYou` | | `asset_name` contains the client's `peec_your_brand` (case-insensitive) |
| `competitorAverages` | | mean over `brandRankings` rows that are not `isYou` |
| `llmBreakdown[]` | visibility, `model`, filtered to `asset_name is <brand>` | same three metrics by name; model through `normalizeModel` |
| `trackedPrompts[]` | visibility, `prompt`, filtered to the brand | same three metrics by name |
| `trackedPrompts[].group` | visibility, `prompt, topic` | `topic` where Profound has one (`provider`), else `categorizePrompt` (`inferred`) |
| `weeklyVisibility` / competitor | visibility, `date, asset_name`, current, `date_interval: day` | mean of `visibility_score × 100` per ISO week, client vs others |
| `dailyVisibility` / competitor | same, YTD | mean of `visibility_score × 100` per day |
| `topDomains[]` | citations, `hostname, citation_category`, current and prior | `citation_share × 100` and `count` summed per `hostname`; type from the highest-share row's `citation_category` |
| `totalCitations`, `yourBrandCitations` (and prior) | same | sum of `count`; own = rows whose `hostname` matches `clients.domain` (`urlJoinKey`) |
| `domainTypes[]` | citations, `citation_category` | `citation_share` per normalised type over the total |
| `periodChange` | the brand and domain rows above | `buildPeriodChange`, unchanged |

---

## §2 Verification method

- **RED first, executed.** With `report-rows.ts` added and `client.ts` still at `87782413`, `npx vitest run lib/profound/overview-named-columns.test.ts`: **5 failed, 3 passed**. The fixture answers every request as Profound does (columns sorted by name, `info.query` set). Failing: brand rankings (old code ranked the client first with visibility 350, position 0.18; the competitor 210 / 0.40), per-model breakdown, tracked prompts, and both "Overview rejects" cases. Passing on the old code, as expected: trend points and domain rows (the shape split already handled those dimensions, and their metrics are already alphabetical) and the `profoundRows` unit case (new code). So those two cases guard against regression, not this bug.
- **Empty answers, probed live (2 Dec, read-only).** The `model` and `prompt` requests are filtered to the client's brand, so they come back empty whenever `peec_your_brand` does not match a Profound asset name. If Profound left `info.query` off an empty answer, the whole Overview would now reject where before only those two tables were empty. Probe: the `model` request's body plus `filters: [{ field: 'asset_name', operator: 'is', value: 'zz-no-such-brand' }]` returned `data` [] with `info` keys `total_rows, query`, and `info.query` naming `dimensions ["model"]` and the three metrics. So no code change; `ccf63c66` adds a test that an empty answer carrying `info.query` gives empty tables, not a rejection.
- **GREEN, executed at `47212e41`.** Same file: 8 of 8. `npx vitest run lib/profound components/report-sections/profound-ai components/report-sections/peec-ai`: 43 files / 264 tests passed. `npx tsc --noEmit -p .` clean. `npm run check:rsc` passes. No snapshot changed (no Profound v1 snapshot exists; v1 Peec goldens untouched, no file outside `lib/profound` changed).
- **At `ccf63c66`:** `npx vitest run lib/profound` 3 files / 44 tests passed (the named-columns file 9 of 9); `npx tsc --noEmit -p .` clean.
- **One flake seen, not this change.** A first run with `tsc` in parallel timed out `peec-ai/v2/compare.test.ts` "Content Impact treats compareRange none like a missing param" (cold import over the 5 s default) and a technical-audit export case (20 s). Both pass alone and in the clean full run. Slice 6 already gives the Content Impact case its own limit (`905ac6e6`).
- **Fixture change.** `overview-compare.test.ts` answered `{ info: {}, data: [] }`, which the fixed reader rejects. It now echoes `info.query` sorted by name, as Profound does. Its assertions (the date windows sent) are unchanged and pass on both commits.
- **Live check, read-only, 2 Dec 2026** (`CACHE_DISABLE=1`, fixed code, `getProfoundOverview('avenue-z', 'last_30_days')`, window 2 Nov to 1 Dec; report POSTs only):
  - `brandRankings` 2000 rows; **the client is still not identified** (finding 2). Top 3 by the corrected visibility: Obility 3.0%, Skale 2.05%, SAP 1.73%.
  - `llmBreakdown`: ChatGPT 29.97% / SOV 3.31% / position 5.22; Gemini 16.25 / 2.00 / 3.72; Gemini 11.24 / 1.27 / 5.62 (finding 4).
  - `trackedPrompts` 73; first three are AEO-agency prompts at 64.0%, 61.5%, 55.6% visibility, positions 5.69, 5.17, 4.74, topic from Profound.
  - `dailyVisibility` 187 points, first 2026-03-13 (34.4%), last 2026-12-01 (18.1%) (finding 3).
  - The rankings request sent alone: `info.query` reports `metrics ["average_position","share_of_voice","visibility_score"]` and **`order_by {"average_position":"desc"}`**, `total_rows` 4427, 2000 returned (positions 35.25 down to 7.5). The same request filtered to `asset_name is Avenue Z` returns visibility 0.1915, SOV 0.0219, position 4.85, so the client's true numbers are 19.2% / 2.2% / 4.85.
  - A probe with `order_by: { visibility_score: 'desc' }` (read-only) returns Avenue Z at index 5 (iPullRank, First Page Sage, Siege Media, OMNISCIENT, NoGood above it).
- **Before numbers live:** not re-run on `87782413`. From the code: the same 2000 rows would rank by `average_position × 100` (top "visibility" 3,525% for MoonPay), and the client would still be missing.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree or live) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED | `lib/profound/client.ts:306-312`, `:533-535`, `:552-554` (at `87782413`) | The Overview read Profound metrics by position while Profound returns them alphabetically: visibility and position swapped in the brand rankings, KPI cards, competitor averages, per-model breakdown and tracked prompts. **Fixed in this PR.** (Thomas, #583) |
| 2 | ● | CONFIRMED | `lib/profound/client.ts:436`, `:469-470` | The brand rankings requests send no `order_by`, so Profound sorts by `average_position` desc (its `info.query` says so) and the 2000-row page holds the 4,427 brands' worst-positioned tail. Avenue Z (position 4.85) is not in it: "Brand not identified", no KPI cards (`profound-ai/index.tsx:170`), competitor averages and the rankings table drawn from tail brands. Not caused by the positional read and not fixed here, because the fix changes the request. |
| 3 | ● | CONFIRMED | `lib/profound/client.ts:471`, `:479` | The weekly and YTD trend requests (`date, asset_name`, unfiltered) return 2000 of ~135k rows (25 Nov) with no `order_by`. Live: the client's YTD line starts 13 Mar, not 1 Jan, and the competitor line is a sample. |
| 4 | ● | CONFIRMED | `lib/profound/client.ts:171` | `normalizeModel` maps "Google AI Overviews" to Gemini, so the per-model breakdown shows two Gemini rows (live: 16.25% and 11.24%). |
| 5 | ● | PLAUSIBLE | `lib/profound/client.ts:328-370`, `:525-534` | `citation_share` looks like a share within the request's grouping, not of all citations: live, avenuez.com has 99.97% (the only `owned` host) and firstpagesage.com 73.84%, and the six domain types come out an equal 14% each. Unchanged by this PR (these columns were already in alphabetical order). Needs Profound's definition before a client reads "citation share". |
| 6 | ● | PLAUSIBLE | `components/report-sections/peec-ai/index.tsx:132`, `:144`, `:171` | The AEO page settles both overviews with `Promise.allSettled` and drops a rejected Profound overview with no log at that site; a Profound-only client then reads "No AEO provider is configured for this client." This PR makes rejection the answer to an unnameable response, so it is more reachable. The `[profound] overview` log and `cached()`'s health record are the signal today. |
| 7 | ○ | CONFIRMED | `lib/profound/sentiment-normalize.ts:102`, `:126`, `:131-133` | The sentiment reader names metrics from `info.query` but takes dimensions by position, and falls back to an assumed `['negative','occurrences','positive']` when `info.query` is missing. Right today (`model` < `theme` alphabetically, and the fallback is alphabetical), so no wrong number. It also calls `/v1/reports/sentiment`, which returns 422 for dates from 9 Jul 2026 (25 Nov check). Not touched here. |
| 8 | ○ | CONFIRMED | `lib/profound/report-rows.ts:1`, `lib/profound/client.ts:7` | `report-rows.ts` imports `profoundPost` from `./client`, and `client.ts` now imports `profoundRows` from `./report-rows`: a circular import. Safe (both use the other only at call time; tests and the live run pass), but kept only so the file stays byte-identical to slice 2's. |
| 9 | ○ | CONFIRMED | `lib/profound/client.ts:447-455` | The failure log named the dimensions but not the metrics, so a "lacks requested column" failure on a metric could not be matched to its request from the log alone. **Fixed in `ccf63c66`:** the log names both (names only). (Independent review) |
| 10 | ○ | CONFIRMED | `lib/peec/synopsis.ts:120-132` | Raised as: the AI synopsis cache (`v2-glean`, TTL 3600) can serve text written from the misread numbers for up to an hour after deploy. Checked: it cannot, because Next's `unstable_cache` keys every entry on `${fixedKey}-${JSON.stringify(args)}` (`next/dist/server/web/spec-extension/unstable-cache.js:77`), and the args include the overview `data`, which changes with this fix. What is wrong is the comment at `synopsis.ts:120-124`, which says the wrapper keys on the primitive args only. (Independent review) |
| 11 | ○ | CONFIRMED | `lib/profound/sentiment-normalize.ts:102`, `:131-133` | Same as finding 7, raised independently: the sentiment reader still takes dimensions by position, correct today only because `model` and `model, theme` are already alphabetical. (Independent review) |

---

## §4 Detail

**1. Positional reads (fixed).** *Mechanism:* `row.metrics[0..2]` assumed request order. *Fix (this PR):* `report()` + `namedRows` read every column by name and reject an unnameable response; cache `v6`. Tests: `overview-named-columns.test.ts`, one case per area plus three failure cases.

**2. Rankings miss the client.** *Mechanism:* no `order_by`, so Profound's default (`average_position` desc, the alphabetically first metric) decides which 2000 of 4,427 brands come back. When this started is not known (it depends on when the unfiltered brand list passed 2000). *Fix (own PR):* either `order_by: { visibility_score: 'desc' }` on both brand requests (probe: client at index 5), or filter both to the category's tracked assets (`GET /v1/org/categories/{id}/assets`, 4 for Avenue Z), which also makes the competitor averages mean "tracked competitors". The second matches what the table is for; decide together. Either changes the request, so bump the cache version again.

**3. Trend rows cut at 2000.** *Fix:* filter the daily requests to the tracked assets, or page with `profoundPostAll` (slice 2's reader). The competitor line should be the tracked competitors, not a sample of every brand.

**4. Two Gemini rows.** *Fix:* map "Google AI Overviews" to the shared `Google` model (as `PROFOUND_MODEL_BY_AEO` in `sentiment-normalize.ts` already does), with a test.

**5. Citation share's meaning.** *Fix:* one read-only probe comparing `citation_share` with and without `citation_category` in the grouping, then either label it or compute share from `count` over the total.

**6. Silent drop on the AEO page.** *Fix:* log the rejected reason in `PeecAIReport` with the client, and show an error card for a configured provider that failed instead of "No AEO provider is configured".

**7. Sentiment reader.** *Fix:* read dimensions by name through `profoundRows` when the tab moves to `/v2/reports/sentiment`.

**9. Log names.** Fixed; the test asserts `metrics=visibility_score,share_of_voice,average_position` in the log line.

**10. Synopsis cache.** *Fix:* correct the comment (the key includes `data`, so each distinct overview gets its own synopsis, and a Glean call). No stale-hour risk from this PR.

**11.** See 7.

**8. Circular import.** *Fix:* when slice 2 and this PR are both on `dev`, move `profoundPost` (and its types) to its own module and import it from both.

---

## §5 Follow-ups

Fixes are tracked separately. None are applied here.

| Bucket | Items | Note |
|---|---|---|
| **Blocks the ship** | none | Finding 1 is the fix. Without it, slice 6 (#583) shows visibility and position from each other's columns. |
| Correctness | 2, 3, 4 | **2 is the highest value:** with this PR alone, Avenue Z's v1 Profound Overview still has no KPI cards and a rankings table of tail brands, now with the right column in each cell. |
| Needs a live call first | 5 | One read-only probe. |
| Decide together | 2 (order vs tracked-asset filter), 6 | |
| Cleanup | 7, 8, 10, 11 | 8 once slice 2 has landed; 11 with 7. 9 is fixed here. |
