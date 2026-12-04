# Code Review Record — `feat/aeo-v2-slice2-visibility` (PR #587)

**Feature under review:** PR #587, `feat(aeo-v2): slice 2, 02 Visibility vs Competitors (trend chart, brand table)`

**Diff range reviewed:** `f8976c1b..b012c53c` on `feat/aeo-v2-slice2-visibility`, reviewed as the net diff `git diff f8976c1b b012c53c` (62 files). `f8976c1b` is the merge base with `dev`, which already holds slice 1 (#532), so the range is slice 2's own commits plus the `origin/dev` merge resolution (`f496686a`, 7 conflicts). It also carries the Track A plan commit `51be2d61` (plans for slices 2, 3 and 5, docs only). The `hasPrior` must-fix (`3613749e`) and the planted-bug test commit (`b012c53c`) are included. No unrelated code.

**Fix range** after Thomas's review: `b012c53c..93a3b34b`, the `origin/dev` merge with PR 534 (`55b0427a`) and five fix commits (§6). **Round 2 range** after Thomas's second review: `93a3b34b..31867bf8`, two `origin/dev` merges (`af619dbc`, `31867bf8`), the parser move for PR 606 (`d9574297`) and three fix commits (§6, round 2). **Round 3 range** after Thomas's third review: `31867bf8..058cf7d3`, two `origin/dev` merges (`71fadb48`, reviewed; `058cf7d3`) and two fix commits (§6, round 3). §1–§4 describe `b012c53c` unless a line says otherwise. **Round 4 range** after Thomas's fourth review: `058cf7d3..85e80b91`, one fix commit (§6, round 4).

**Design and plan:** `docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md` (sections 6 "02", 5.3, 7 and 10), `docs/superpowers/plans/2026-11-25-aeo-overview-v2-slice-2-visibility.md` (Tasks 1–9).

**Reviewers:** Paul wrote this record. Thomas reviewed PR #587 and this record on GitHub on 2 Dec 2026, after it was first committed; his corrections are folded in below (findings 11–14, the qualified §1 YTD trend row, client brand, null rules and trend bands, and §5). He reviewed both again on 3 Dec 2026 at `93a3b34b`; that round adds findings 15–17 and the PR 606 interaction (§5, §6 round 2). He reviewed both a third time on 3 Dec 2026 at `71fadb48`; that round adds finding 18 and asks for 17 on this branch now that PR 606 is in `dev` (§6, round 3). Finding 19 was found while fixing #589's round 3 finding. He reviewed both a fourth time on 3 Dec 2026 at `058cf7d3`; that round confirms finding 19 on the fetch path and it is fixed (§6, round 4).

**This document changes no code.**

| Area | Files |
|---|---|
| Shared v2 data | `lib/aeo/v2/` (`types.ts`, `visibility.ts`, `you.ts`, `used-as-source.ts`), `lib/aeo/bucket.ts` (exports `bucketKey`) |
| Peec fetchers | `lib/peec/visibility-v2.ts`, `lib/peec/roster.ts`, `lib/peec/client.ts` (exports, `fetchAllRows` `maxRows`, `normalizeSource` hoisted, `hasPrior`) |
| Profound fetchers | `lib/profound/visibility-v2.ts`, `lib/profound/report-rows.ts`, `lib/profound/assets.ts`, `lib/profound/client.ts` (`profoundGet`, `hasPrior`) |
| Parts and UI | `components/report-sections/peec-ai/parts/{visibility-chart.v2,brand-rankings.v2}.tsx`, `parts/registry.ts`, `parts/export-layout.ts`, `v2/{brand-trend-chart,brand-table,visibility-v2-section,brand-table-section,brand-colors,trend-selection,trend-shading}.tsx/.ts`, `v2/compare.ts` (`periodWindows`), `v2/sections.ts`, `sortable-table.tsx` (`pinnedRow`) |
| Pages and export | `app/dashboard/[clientSlug]/reports/page.tsx`, `app/portal/[clientSlug]/reports/page.tsx`, `components/export-pdf-button.tsx`, `lib/export/request.ts`, `lib/export/bulk.ts` |
| Docs | `components/report-sections/peec-ai/MAINTAINING.md` (slice 2 staging recipe), the three Track A plans |
| Tests | 24 new or extended test files, 2 new golden snapshots, 5 `vitest.config.ts` allowlist lines |

---

## §1 How it works

Slice 2 adds **two new part versions**, `visibility-chart@2` and `brand-rankings@2`, mapped to section **02** in `V2_PART_SECTIONS`. v1 parts, `getPeecOverview` / `getProfoundOverview` behaviour and their cache keys are unchanged (the only v1 change is the additive `hasPrior` flag, below). A client sees slice 2 only when its `report_section_config['peec-ai']` pins the two versions.

**One fetch per render.** Each part's `render` is synchronous and returns an async server child behind `Suspense` and `ReportErrorBoundary`, so a failure blanks only that card. Both children call `getVisibilityV2(provider, clientSlug, dateRange, compareMode)` (`lib/aeo/v2/visibility.ts`), wrapped in React `cache()`. It dispatches to a cached fetcher per provider (`cached(…, { version: 'v1' })`, default 1 h TTL), keyed by `(clientSlug, dateRange, compareMode)`.

**Tenant config fails closed.** No env fallback: Peec throws without `clients.peec_customer_project_id`, Profound without `profound_category_id` or with zero tracked assets. The thrown error becomes the card's error state.

### Peec (Renaissance)

| Figure | Endpoint | Formula and filter | Window |
|---|---|---|---|
| Roster (names, `is_own`, `domains`) | `GET /brands?limit=1000` | as returned; cached 24 h | none |
| Visibility | `POST /reports/brands` (no dimensions) | Σ `visibility_count` / Σ `visibility_total` × 100 per brand id (`aggregateBrandRows` + `aggToMetrics`, the same math as v1's table) | current and prior |
| Share of voice | same call | mean of the rows' `share_of_voice` × 100 | current and prior |
| Used as a source % | `POST /reports/domains`, `limit: 10_000`, a single page at `b012c53c` (finding 14; paged up to 5 pages since `490ae8a4`) | brand's matching row (domain equal to, or a subdomain of, a roster domain; `www.` stripped): `retrieved_chat_count / total_chat_count` × 100. Several matching rows: distinct `chat.id`s from `/reports/domains` with `dimensions: ['chat_id']` and `domain in [...]`, paged 10,000 at a time up to 5 pages, divided by the window's `total_chat_count` | current and prior |
| YTD trend, per brand per day | `POST /reports/brands`, `dimensions: ['date']` | Σ count / Σ total × 100 per brand per day; days with no answers dropped. **Fetched for the year, but at `b012c53c` the chart drew only brands with a row in the selected window** (Thomas): with none the chart disappears; without the client's, its year line is dropped and the card says the client brand is not identified (finding 11; since `b2e46296` the series come from this trend) | 1 Jan (UTC) to today, 500-row pages up to 20,000 rows |

### Profound (Avenue Z)

| Figure | Endpoint | Formula and filter | Window |
|---|---|---|---|
| Roster (tracked assets) | `GET /v1/org/categories/{id}/assets` | name, `website`, `alternate_domains`, `is_owned`; cached 24 h | none |
| Visibility, Share of voice | `POST /v1/reports/visibility`, `dimensions: ['asset_name']`, `asset_name in <tracked>` | `visibility_score` × 100, `share_of_voice` × 100. Covers Visibility-type prompts only by construction; it rejects a prompt-type filter (live, 25 Nov) | current and prior |
| Citation share % (third column) | `POST /v1/reports/citations`, `dimensions: ['hostname']`, `analysis_type is visibility` | Σ `citation_share` × 100 over hostnames equal to, or under, the asset's website or alternate domains (hosts parsed with the URL API; no-dot hosts dropped) | current and prior |
| YTD trend, per brand per day | `POST /v1/reports/visibility`, `dimensions: ['date','asset_name']`, `date_interval: 'day'`, tracked filter | `visibility_score` × 100 per row. An asset with no row on a day has no point at `b012c53c` (finding 1); since `93a3b34b` it is 0 on every day some tracked asset has a row | 1 Jan to today, up to 50,000 rows |

Profound returns dimensions and metrics in **alphabetical** order. Every read goes through `profoundRows`, which names columns from the response's own `info.query` and throws if it is missing or the row lengths disagree. `profoundPostAll` pages 10,000 rows at a time and stops at `total_rows` or the cap.

Profound has no per-answer retrieval metric, so its third column is labelled **Citation share %** with its own tooltip, not "Used as a source %". It is a different number from v1's Citation Share KPI tile (all prompts, `clients.domain` exact match). `MAINTAINING.md` tells staging QA to expect the two to differ until slice 6.

### Null vs 0

| Case | Shows |
|---|---|
| Peec brand with no row in the prior window | prior `null` in **all three** columns, so every Δ is `–` ("No comparison data") |
| Profound tracked asset with no **current** row | Visibility and SoV **0** (no mentions; ruling M4), so the client can always be pinned, when the report has a row for another tracked asset. At `b012c53c` this held for an empty report too, so every brand printed 0.0% against real priors (finding 12, Thomas); since `bb31f72c` an empty report gives no rows and the table's empty state |
| Profound tracked asset with no **prior** row | prior `null` in all three columns, `–` (see finding 3) |
| Brand with no domains (Peec roster, Profound asset) | Used as a source / Citation share `–` |
| Window with no domain or citation rows at all | `–`, never a fabricated 0 |
| Domains configured but no matching row | 0 |
| Peec multi-row brand whose `chat_id` pull hit 50,000 rows | `–`, with a warning |
| Peec brand with no matching row when the domains pull hit 50,000 rows (since `490ae8a4`; at `b012c53c` one 10,000-row page, finding 14) | `–`, with a warning |

Δ cells are `value − prior` in **pts**, rounded half away from zero (`b9ec042e`, slice 1 finding 2). A brand new this period shows `–`, not `New`; spec 5.3 reserves `New` for prompts and URLs.

### The client brand

`resolveYou` (`lib/aeo/v2/you.ts`), shared by both providers:
- With `clients.peec_your_brand` set, that name is the only authority: the brand whose name matches it exactly (case and surrounding whitespace ignored, never a substring), else nobody, with a warning.
- Without it, the provider's own flag decides (Peec `is_own`, Profound `is_owned`).
- Several exact matches: the own-flagged one wins the tie, else the best-ranked by current visibility.

For Renaissance and Avenue Z this gives the same client as v1's substring rule.

Where the sections read it: at `b012c53c` both section components took the client from the selected window's rows (`v.brands.find((b) => b.isYou)`), so a client with no row this window read as "not identified" (finding 11). Since `b2e46296` the fetchers return `VisibilityV2.you`, resolved over every tracked brand (Peec: the roster plus any brand the reports name; Profound: the tracked assets), and the chart and the table both read it.

### Ranking, the pinned row, colours

- Rows are ranked by current Visibility, descending (`rank` 1..n). The table shows 10 rows, then "See all N rows".
- When the client ranks outside the visible page of the sorted, filtered rows, `SortableTable`'s new `pinnedRow` adds it as one extra row with its real rank, set apart by a dashed border. The same row prints in the PDF.
- Colours depend on the roster only, never on rank: the client gets `CHART_COLORS.primary`, and the others take one of 12 palette slots in name order. A brand outside the roster is grey (`#6B7280`). With 29 Peec brands, slots repeat (accepted, finding 9).

### The trend chart

- Lines follow the table's order. At `b012c53c` the series **were** the table's rows, so only brands with a row in the selected window drew (finding 11); since `b2e46296` they are the trend's brands, ranked ones in table order, then the rest by name. The default is the client plus the top 4 competitors by current visibility; at most 8 lines (client plus 7), with a cap message.
- Weekly by default. Daily, Weekly, Monthly and Quarterly buckets are the **unweighted mean of the daily percentages present** in the bucket (`bucketDaily`, the same as v1).
- **Show competitors** off draws the client's line alone, with the selected period shaded. The comparison period is shaded in a lighter tone, except when Show deltas is off or Compare is `none`. At `b012c53c` a band covers every bucket that any day of the window touches (`shadeRange`), **so the two bands can be identical** (Thomas): at Quarterly on 2 Dec 2026 with `last_30_days`, both are `left: 75%; width: 25%`, and the lighter comparison shading cannot be seen although the legend lists it (finding 13). Since `6d225a58` each band is placed by day within its buckets.
- With no client identified there is no client line: the switch is hidden, a muted line says so, and `aeoTrend=off` reads as the default.
- The model filter does not apply to section 02. Both cards say "Model filter not applied here: all models."

### The comparison window

`periodWindows` and both fetchers use `deriveCompareRange(dateRange, fetchCompareMode(compare))`:
- **Previous period** (default): the same number of days, ending the day before the selected start.
- **Previous Year:** the same dates a year earlier.
- **No Comparison:** fetches the previous period and hides every Δ column and the comparison band.

### URL and PDF state

| State | Carried by |
|---|---|
| Line selection | `?aeoTrend=` (`trend-selection.ts`): absent for the default; `off` for competitors off; otherwise up to 7 brand keys (`brandKey`: lowercase ASCII, hyphens), comma-separated |
| Granularity | not carried; local, and the PDF prints Weekly |
| Selection in a PDF | `exportableAeoTrend` (`/^(off|[a-z0-9-]{1,48}(,…){0,6})$/`) gates it on both pages. Single-page and bulk export carry it to the AEO Overview page only, and `parseExportRequest` rejects anything else. A hand-edited value prints the default chart |
| Show deltas off | `deltas=off` now reaches bulk export too (`d58591c1`; slice 1 finding 14). The Overview always exports through the bulk picker |

### `hasPrior` (must-fix, `3613749e`)

v1's `getPeecOverview` / `getProfoundOverview` give a brand or domain with **no prior row** a 0 delta (`prev = curr`). The fix leaves those numbers and every v1 golden unchanged. It adds an optional `hasPrior` on `BrandRanking` and `TopDomain` for both providers: `false` exactly when the prior row is missing, and `undefined` read as "has a prior" so cached entries need no version bump. Nothing reads it yet. Slice 6's KPI strip must show `–` when `hasPrior === false` (finding 8).

### How it reaches a client

`MAINTAINING.md` gives the slice 2 staging override:
- `versions: { visibility-chart: 2, brand-rankings: 2 }`;
- the full `order` down to `brand-rankings`;
- `hidden: competitor-visibility, competitor-gaps`.

It is applied by hand to the **staging Neon branch only**, merged into the existing override (slices 4 and 6 edit the same JSON). Production flips in slice 7.

---

## §2 Verification method

**(a) Planted bugs.** `work/mutate.py` applied one exact-string mutation at a time, ran the covering test set, then ran `git checkout -- <file>`. Lines are at `3613749e`. **35 planted** (30 from the hunt's own list, plus 5 part/section ctx mutations from the coordinator's slice 3 tip). **9 killed before; 26 survived.** Commit `b012c53c` (tests and two allowlist lines only, no source change) was then added, and **35 of 35 are killed after** (all 26 survivors re-run, each KILLED).

| # | file:line | mutation | covering test (fails on it) | before | after |
|---|---|---|---|---|---|
| 1 (P1) | `lib/peec/visibility-v2.ts:43` | brand with no prior row takes its current value as prior (v1 fabrication) | `lib/peec/visibility-v2.test.ts` | KILLED | KILLED (not re-run) |
| 2 (P4) | `lib/peec/visibility-v2.ts:135` | prior brands fetched over the current window | `lib/peec/visibility-v2.test.ts` | SURVIVED | KILLED |
| 3 (P5) | `lib/peec/visibility-v2.ts:126` | compareMode ignored (always previous period) | `lib/peec/visibility-v2.test.ts` | SURVIVED | KILLED |
| 4 (P6) | `lib/peec/visibility-v2.ts:138` | prior Used as a source computed over the current window | `lib/peec/visibility-v2.test.ts` | SURVIVED | KILLED |
| 5 (P7) | `lib/peec/visibility-v2.ts:130` | trend window starts at the picker, not 1 Jan | `lib/peec/visibility-v2.test.ts` | SURVIVED | KILLED |
| 6 (P13) | `lib/peec/visibility-v2.ts:89` | domains report limit 1,000 instead of 10,000 | `lib/peec/visibility-v2.test.ts` | SURVIVED | KILLED |
| 7 (P17) | `lib/peec/visibility-v2.ts:103` | per-answer pull not filtered to the brand domains | `lib/peec/visibility-v2.test.ts` | SURVIVED | KILLED |
| 8 (P19) | `lib/peec/client.ts:369` | fetchAllRows ignores maxRows (YTD trend truncated at 10,000) | `lib/peec/fetch-all-rows.test.ts` | SURVIVED | KILLED |
| 9 (P20) | `lib/peec/roster.ts:10` | roster drops Peec is_own | `lib/peec/roster.test.ts` | SURVIVED | KILLED |
| 10 (P21) | `lib/peec/roster.ts:10` | roster drops brand domains | `lib/peec/roster.test.ts` | SURVIVED | KILLED |
| 11 (U1) | `lib/aeo/v2/used-as-source.ts:28` | empty domains window gives 0 instead of null | `lib/aeo/v2/used-as-source.test.ts` | KILLED | KILLED (not re-run) |
| 12 (U3) | `lib/aeo/v2/used-as-source.ts:41` | multi-row brand summed instead of distinct answers | `lib/aeo/v2/used-as-source.test.ts`, `lib/peec/visibility-v2.test.ts` | KILLED | KILLED (not re-run) |
| 13 (Y1) | `lib/aeo/v2/you.ts:9` | client brand matched by substring | `lib/aeo/v2/you.test.ts`, `lib/peec/visibility-v2.test.ts`, `lib/profound/visibility-v2.test.ts` | KILLED | KILLED (not re-run) |
| 14 (R2) | `lib/profound/visibility-v2.ts:61` | citation share prior kept for a brand new this period | `lib/profound/visibility-v2.test.ts` | KILLED | KILLED (not re-run) |
| 15 (R4) | `lib/profound/visibility-v2.ts:111` | prior visibility fetched over the current window | `lib/profound/visibility-v2.test.ts` | SURVIVED | KILLED |
| 16 (R5) | `lib/profound/visibility-v2.ts:97` | compareMode ignored | `lib/profound/visibility-v2.test.ts` | SURVIVED | KILLED |
| 17 (R6) | `lib/profound/visibility-v2.ts:113` | prior citations fetched over the current window | `lib/profound/visibility-v2.test.ts` | SURVIVED | KILLED |
| 18 (R7) | `lib/profound/visibility-v2.ts:115` | YTD trend weekly instead of daily | `lib/profound/visibility-v2.test.ts` | SURVIVED | KILLED |
| 19 (R8) | `lib/profound/visibility-v2.ts:73` | trend keeps untracked brands | `lib/profound/visibility-v2.test.ts` | SURVIVED | KILLED |
| 20 (R12) | `lib/profound/assets.ts:24` | assets drop is_owned (you fallback) | `lib/profound/assets.test.ts` | SURVIVED | KILLED |
| 21 (C5) | `peec-ai/v2/brand-trend-chart.tsx:106` | selected-period band drawn over the comparison window | `peec-ai/v2/brand-trend-chart.test.tsx` | SURVIVED | KILLED |
| 22 (C6) | `peec-ai/v2/brand-trend-chart.tsx:109` | bands one bucket short | `peec-ai/v2/brand-trend-chart.test.tsx` | SURVIVED | KILLED |
| 23 (C12) | `peec-ai/v2/brand-table.tsx:68` | null prior shows 0.0 pts instead of – | `peec-ai/parts/brand-rankings.v2.golden.test.tsx`, `peec-ai/v2/brand-table.test.tsx` | KILLED | KILLED (not re-run) |
| 24 (C18) | `peec-ai/sortable-table.tsx:139` | client ranked 11th not pinned (off by one) | `peec-ai/v2/brand-table.test.tsx` | SURVIVED | KILLED |
| 25 (C21) | `peec-ai/v2/visibility-v2-section.tsx:39` | client key takes one of the 4 default competitor slots | `peec-ai/parts/visibility-chart.v2.golden.test.tsx` | SURVIVED | KILLED |
| 26 (C23) | `peec-ai/v2/brand-table-section.tsx:14` | table ignores the comparison selection | `peec-ai/parts/brand-rankings.v2.golden.test.tsx` | SURVIVED | KILLED |
| 27 (G1) | `peec-ai/parts/registry.ts:24` | brand-rankings@2 not registered | `peec-ai/parts/export-layout.test.ts` | KILLED | KILLED (not re-run) |
| 28 (G5) | `peec-ai/parts/export-layout.ts:8` | v2 chart wrapped whole in the PDF instead of its own block | `peec-ai/parts/export-layout.test.ts` | SURVIVED | KILLED |
| 29 (E4) | `lib/export/bulk.ts:58` | bulk export gives aeoTrend to every page | `lib/export/bulk.test.ts` | KILLED | KILLED (not re-run) |
| 30 (E7) | `app/portal/[clientSlug]/reports/page.tsx:368` | portal bulk export drops aeoTrend | `components/export/report-views.pages.test.tsx` | KILLED | KILLED (not re-run) |
| 31 (K1) | `peec-ai/parts/visibility-chart.v2.tsx:22` | chart part ignores ctx.compare | `peec-ai/parts/visibility-chart.v2.golden.test.tsx` | SURVIVED | KILLED |
| 32 (K2) | `peec-ai/parts/visibility-chart.v2.tsx:24` | chart part ignores the model filter | `peec-ai/parts/visibility-chart.v2.golden.test.tsx` | SURVIVED | KILLED |
| 33 (K3) | `peec-ai/parts/brand-rankings.v2.tsx:23` | table part ignores Show deltas off | `peec-ai/parts/brand-rankings.v2.golden.test.tsx` | SURVIVED | KILLED |
| 34 (K4) | `peec-ai/parts/brand-rankings.v2.tsx:22` | table part ignores ctx.compare | `peec-ai/parts/brand-rankings.v2.golden.test.tsx` | SURVIVED | KILLED |
| 35 (K5) | `peec-ai/v2/visibility-v2-section.tsx:42` | chart section ignores Show deltas off (comparison band drawn) | `peec-ai/parts/visibility-chart.v2.golden.test.tsx` | SURVIVED | KILLED |

What the hunt says about the suite:
- **Selection bias.** The mutations were picked after reading the tests, aimed at likely gaps, so 26 survivors overstates the weakness. Formulas, null rules, the client rule, registration and export plumbing were already covered.
- **The real gap was windows.** Every v2 fetcher test answered every window with the same data, and the part tests' shared ctx held the values a bug would hard-code. `b012c53c` answers each window with its own data and gives the parts a non-default ctx.
- **The `hasPrior` must-fix** is proven by its RED run: 4 of 4 new tests (`lib/peec/overview-has-prior.test.ts`, `lib/profound/overview-has-prior.test.ts`) failed on the unfixed code and pass on `3613749e`. The planned "`hasPrior` forced true" mutations were not re-run; the RED run stands in for them.
- **Not covered by the hunt:** `profoundGet` itself, the `[peec] domains report hit 10000 rows` warning, and the Profound YTD-ceiling warning.

**(b) Read-only live checks** (GET and report POSTs only, no vendor or database writes; 25–27 Nov):
- **Renaissance (Peec).** v2 Visibility equals v1's client row, **25.16%**, and Used as a source equals the domain row, **37.5%**. On 25 Oct–23 Nov the formula reproduced Peec: 3,294 / 8,981 = **36.68%**. Every Renaissance brand matches at most one domain row today, so the `chat_id` path is not exercised live. A `chat_id` pull for all 27 matched domains returned 13,012 rows in 2.6 s, each with `domain` and `chat.id`. YTD date × brand was about 9,500 rows, which is why the YTD cap rose to 20,000.
- **Avenue Z (Profound).** The visibility report returned all **4** tracked brands, with Avenue Z at **18.8%**.
- **Profound prompt scope (spec 7).** `/v1/reports/visibility` covers only the 75 Visibility prompts and rejects a type filter with a 422. `/v1/reports/citations` covers all 144 prompts unless filtered, and `analysis_type is visibility` returns exactly the 75.
- **Peec data issues seen in that run:** UnitedHealthcare's domain in Peec is `whalewisdom.com` (finding 2), and Peec's own `color` values collide (the reason they are not used).

**(c) `make check` at the PR head `b012c53c`:** exit 0. Typecheck clean, **529 files / 6,837 tests**, `check:rsc` passed, `next build` succeeded (run in a real checkout). For this record I re-ran the slice's focused set at `b012c53c` (`lib/aeo/v2 lib/peec lib/profound components/report-sections/peec-ai lib/export`): 78 files / 682 tests pass. No existing golden or snapshot changed; the two new `.snap` files are slice 2's own. Thomas's run at `b012c53c` matched: 529 files / 6,837 tests.

**(d) Review rounds during the build:**
- **Task by task:** a fresh implementer per plan task (1–9), each with a spec-and-quality review. Task 6 had one fix round (`serializeTrend(on, [])` reads as `off`, `ef753228`). Task 9, the registration and docs wiring of parts already reviewed, was left to the whole-branch review.
- **Whole-branch review, then fix waves:**
  - `4cddebad`: fail-closed tenant, one authoritative client brand, chat paging bounded to 5 pages.
  - `74fd90a9` (I1, I2, M4, M8): honest priors; Citation share null for an empty window; every tracked Profound asset listed at 0 when unmentioned; missing Profound config throws.
  - `f6a76f73`: UI minors.
  - `1b0efca2`: the staging order, and the two Citation share numbers.
- **Security review #3, on the fix wave:** `17c15877`. Exact-name tie-break by the own flag, Profound asset hosts parsed with the URL API (no-dot hosts dropped), and no empty trend without a client.
- **Slice 1 follow-ups landed here:** finding 2, places and points rounding half away from zero (`b9ec042e`), and finding 14, bulk export carrying `deltas` (`d58591c1`).
- **Merge and gap hunt:** `origin/dev` with #532 merged in (`f496686a`, a merge, not a rebase). Then the `hasPrior` must-fix (`3613749e`) and the gap hunt (`b012c53c`).

**(e) This review's own probes**, run as a throwaway test in the feature worktree (deleted after; `git status` clean):
- the real `getProfoundVisibilityV2`, with only the vendor call, assets, database and cache faked (findings 1 and 3);
- `brandKey` and `exportableAeoTrend` (finding 6).

**(f) Thomas's review** (2 Dec 2026, at `b012c53c`): `tsc --noEmit` and `check:rsc` passed; vitest in 4 shards, 529 files / 6,837 tests; `next build` passed at the PR 589 head, which contains this one; gitleaks over `f8976c1b..b012c53c`, 19 commits, no leaks. Findings 11–13 reproduced with temporary tests on the code (not committed); 14 from reading only, not run. Not verified by him: live Peec or Profound responses, this record's live figures and planted-bug tables, a real browser or PDF render, and staging.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 11 | ● **Major** | CONFIRMED | `components/report-sections/peec-ai/v2/visibility-v2-section.tsx:23-33`, `:39` | The year-to-date chart depends on the selected window. Its series come from `v.brands`, which holds only brands with a row in the current window; `v.trend` is just a lookup. With `brands: []` the chart returns null and a year of data disappears. With the client missing from the current window only, its year line is dropped, the competitors still draw, and the card says "Client brand not identified for this project.", which is false. Spec 6 "02" keeps this chart year to date. Reproduced with a full YTD trend. (Thomas) |
| 12 | ● **Major** | CONFIRMED | `lib/profound/visibility-v2.ts:46-64` | An empty Profound window prints every brand at 0.0%. With `current = []` and a prior row present, `buildProfoundBrandRows` returns the client ranked first at 0.0% visibility and 0.0% share of voice against priors of 10 and 2, so the table shows a drop that was never measured; ranks just follow the asset list. 0 for one unmentioned asset is right (M4); 0 for an empty report is not. When Profound returns an empty report is not verified. (Thomas) |
| 13 | ○ Small | CONFIRMED | `components/report-sections/peec-ai/v2/brand-trend-chart.tsx:106-109`, `v2/trend-shading.ts:11-29` | Both bands claim any bucket they touch. On 2 Dec 2026, `last_30_days`, competitors off, Quarterly: `comparison` and `period` have identical styles (`left: 75%; width: 25%`), so the comparison band cannot be seen although the legend lists both. Weekly was distinct in the same case. (Thomas) |
| 14 | ● | PLAUSIBLE | `lib/peec/visibility-v2.ts:89-91` | Used as a source reads one 10,000-row `/reports/domains` page and only warns when it is full, so on a long range a brand whose rows sit past the cut prints 0.0%, a number that looks measured. Code confirmed; whether a real window exceeds 10,000 domain rows is unverified. (Thomas, from reading; not run by him) |
| 15 | ○ Small | CONFIRMED | `components/report-sections/peec-ai/v2/brand-trend-chart.tsx:62` (at `93a3b34b`) | Left over from finding 11. The chart decides "client identified" from `series` (`series.find((s) => s.isYou)`), not from the resolved `you`, so a client that is resolved but has no year-to-date points still gets "Client brand not identified for this project." Rendered: one competitor line and that message. (Thomas, round 2) |
| 16 | ● | CONFIRMED | `lib/profound/report-rows.ts:1`; PR 606's `lib/profound/client.ts` | **Import cycle with PR 606.** `report-rows.ts` imports `profoundPost` from `./client`, and PR 606 makes `client.ts` import the parser from `report-rows.ts`. Each PR is green alone and the merge has no text conflict, but in the combined tree the tests that mock `./client` no longer reach `report-rows`, so the real call runs and fails on the missing token: 13 failing `lib/profound` and `profound-ai` tests with PR 606 + this PR (16 with #588, 19 with #589). Thomas proved the cause by pointing `client.ts` at a copy of the parser that imports nothing; every one of those failures went away. (Thomas, round 2) |
| 17 | ● | CONFIRMED | `lib/profound/overview-has-prior.test.ts:36` | The other 2 of those failures. The fixture answers with `info: {}` and columns in request order. With PR 606's by-name reader both tests reject ("response has no info.query"). It cannot be changed here first: this branch's positional reader would then misread a fixture in Profound's alphabetical order. It belongs to whichever of PR 606 and this stack lands second. (Thomas, round 2) |
| 18 | ● P2 | CONFIRMED | `components/report-sections/peec-ai/v2/brand-trend-chart.tsx:69` (at `71fadb48`) | **A saved filter can hide the only plotted data.** Round 2 made the competitor switch and the `aeoTrend=off` fallback follow `clientName`. With a resolved client, no client year-to-date points, competitor points and a saved `aeoTrend=off`, the chart draws zero lines. Reproduced with the chart test fixtures. (Thomas, round 3) |
| 19 | ● | CONFIRMED | `lib/peec/visibility-v2.ts:105-128` (at `058cf7d3`) | **A capped domains pull can still count a brand partly.** Round 2 dashes a brand the capped pull never reached, but a brand with some rows read and others past the cut (a second tracked domain, or a subdomain of one) gets a partial Used as a source figure that looks measured. Section 03 had the same hole, fixed there in round 3 (#589 record, finding 13). **Confirmed on the fetch path** (Thomas, round 4, local vendor fixtures): a five-page (capped) selected window read the client's root domain at 30% while a matching subdomain sat past the cut; against a complete 50% prior the table published 30% and a −20-point change. A matching row read only proves the brand was reached. **Fixed in `85e80b91`** (round 4). How often a real range reaches the cap is not verified. (Found fixing #589, round 3; confirmed by Thomas, round 4) |
| 1 | ● | PLAUSIBLE | `lib/profound/visibility-v2.ts:67-83`, `lib/aeo/bucket.ts:41-53` | The Profound trend has no point for a day without a row, and buckets average only the days present. If Profound omits an asset's zero-mention days (it lists only mentioned brands unfiltered; ruling M4 already reads a missing current row as 0), a weekly or monthly point overstates a low-visibility brand, and the chart disagrees with the table's 0-filled figure. Probe: one 70% day in a week reads **70%** on the chart against **10%** in the table. |
| 2 | ● | PLAUSIBLE | `lib/peec/roster.ts:10`, `lib/aeo/v2/used-as-source.ts:32-34` | Peec's brand domains are used verbatim. UnitedHealthcare's domain in Peec is `whalewisdom.com` (live, 25 Nov), so its Used as a source % reads **0.0%**, a number that looks measured. Code is right; Peec's config is not. Known since the plan; still open. |
| 3 | ● | CONFIRMED | `lib/profound/visibility-v2.ts:53-61`; v1 twin `lib/profound/client.ts:353` | Profound reads a missing **current** row as 0 mentions (ruling M4), but a missing **prior** row as "no prior". All three Δs show `–` for a tracked brand that went from 0 mentions to some, which is a real change: a hidden delta, never a wrong one. The same holds for `hasPrior` on the v1 Profound brand rankings, which slice 6 will read. Probe: iPullRank absent from the prior window gives `visibilityPrior: null`. |
| 4 | ○ | PLAUSIBLE | `lib/aeo/v2/used-as-source.ts:13` | Peec roster domains get no host check. Profound now drops a no-dot host (`17c15877`), but a Peec domain entered as `com` (or `www.com`) would match every `.com` row. Vendor-config trigger, unseen in live data. |
| 5 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/brand-colors.ts:16-25` (read at `brand-table.tsx:96`, `visibility-v2-section.tsx:29`) | `brandColors` returns a plain object, so a brand named `constructor` or `toString` reads an `Object.prototype` function instead of falling back to grey. **Fixed on the slice 3 branch** (`Map`); open at this head. |
| 6 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/brand-colors.ts:29-36`, `lib/export/request.ts:40` | `brandKey` keeps only ASCII letters and digits. Two non-Latin names both key to `''`, and `Acme, Inc.` / `Acme Inc` collide: one series, one checkbox, duplicate React keys. A key over 48 characters fails `exportableAeoTrend`, so the PDF silently prints the default lines while the page shows the user's choice. Probe: `brandKey('腾讯') === brandKey('百度') === ''`; a 50-character key returns `null`. No live roster is affected today. |
| 7 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/brand-trend-chart.tsx:106-108`, `v2/trend-shading.ts:11-29` | With **Previous Year**, the comparison window is always last year, before the chart's 1 January start, so the "Comparison period" shading the spec promises never draws (only a weekly bucket straddling New Year can catch it). In early January the selected-period band is clipped the same way. Nothing on screen says why. |
| 8 | ○ | CONFIRMED | `lib/peec/client.ts:141,160`, `lib/profound/client.ts:110,129` | `hasPrior` has no reader at this head. The v1 parts still on a v2 layout (`kpi-cards@1`, `winners-losers@1`, `domains-row@1`) still show a 0 change for a brand or domain new this period, as on v1 pages. Slice 6 is the named consumer. |
| 9 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/brand-colors.ts:3-6,22-24` | **Parked, accepted (ruling):** 12 palette slots over 29 Peec brands, so two drawn lines can share a colour; the legend names each line. |
| 10 | ○ | PLAUSIBLE | `lib/peec/visibility-v2.ts:136`, `lib/peec/client.ts:366` | Cost, not correctness. The Peec YTD trend is pulled in 500-row pages (about 20 sequential calls for 9,500 rows, 40 at the 20,000 cap). It sits inside a cache entry keyed by the picker window and comparison, so every new range or comparison re-pulls the whole year. A v2 page still also runs v1's own YTD pull for its remaining v1 parts. Latency unmeasured. |

Also open from the rulings and accepted as designed, not findings:
- **Fail closed:** a client that relied on the env brand gets no highlighted row.
- **M4:** a Profound outage on one asset would read 0, not an error.
- **Two Citation share figures** on a Profound client until slice 6, as documented in `MAINTAINING.md`.

---

## §4 Detail

**11. The year-to-date chart depends on the selected window (Thomas, Major).**
- *Mechanism:* `VisibilityV2Section` builds one series per row of `v.brands` (the current window's ranked rows) and looks each up in `v.trend`, and takes the client from the same rows (`v.brands.find((b) => b.isYou)`). A brand with a year of trend points but no row this window has no series. With no rows at all every series is empty and the section returns null; with only the client missing, `you` is null, so its line is dropped and `BrandTrendChart` prints "Client brand not identified for this project."
- *Thomas's probe:* a full YTD trend with `brands: []` (no chart), and with the client absent from the current window only (one competitor line, false message).
- *Fix (his suggestion):* build the series from `v.trend`, joined with `brands` for ordering, and resolve the client from the roster and the configured name, not from current-window rows. Fixed in `b2e46296` (§6).

**12. An empty Profound window prints every brand at 0.0% (Thomas, Major).**
- *Mechanism:* `buildProfoundBrandRows` lists every tracked asset and reads a missing current row as 0 (M4). With `current = []` that is every asset, so the table ranks them in asset-list order at 0.0% with real priors behind them, and every Δ shows a fall that was never measured.
- *Thomas's probe:* `current = []`, a prior row at visibility 10 and SoV 2: the client is ranked first at 0.0% / 0.0%.
- *Fix (his suggestion):* treat `current.length === 0` as no data. Fixed in `bb31f72c` (§6), slightly wider: a report with no row for **any** tracked asset gives no rows. When Profound actually returns an empty report is unverified.

**13. Identical Quarterly bands (Thomas, Small).**
- *Mechanism:* `shadeRange` returns whole bucket indexes, and both bands claim any bucket a day of their window touches. A 30-day window and its previous period both inside Q4 claim the same single column.
- *Fix:* place each band by day within its buckets. Fixed in `6d225a58` (§6).

**14. One 10,000-row domains page (Thomas, from reading).**
- *Mechanism:* `usedForWindow` reads `/reports/domains` once with `limit: 10_000` and only warns when the page is full. A brand whose matching rows sit past the cut has no row, and a matched domain with no row reads 0 by design, so it prints 0.0%.
- *Fix:* page it like the `chat_id` pull, and at the cap give a brand with no row in what was read `–`, not 0. Fixed in `490ae8a4` (§6).

**1. Profound trend: zero-mention days drop out of the average.** Fixed in `93a3b34b` with the zero-fill below, without the live call first (§6).
- *Mechanism:*
  - `buildTrend` pushes a point only for rows returned. `bucketDaily` divides each bucket's sum by the number of points present, not by the days in the bucket.
  - Peec returns a row for every brand every day: 29 brands × about 330 days ≈ the 9,500 YTD rows seen live.
  - Profound's unfiltered report lists only brands that were mentioned. If the filtered `date × asset_name` report also omits an asset's zero days, a competitor mentioned on one day in a week is drawn at that day's rate for the whole week.
- *Probe:* a week of Avenue Z rows at 10%, plus one iPullRank row at 70%. The chart's weekly point for iPullRank is 70%; the table, over the same week at 0 for missing rows, says 10%.
- *Fix:*
  - First, one read-only call: the YTD `date × asset_name` report for Avenue Z, comparing rows per asset with the days that have any row.
  - If zero days are missing, zero-fill each tracked asset on every day where **some** tracked asset has a row (a day with no runs at all stays a gap).
  - Add a test with a missing competitor day.

**2. UnitedHealthcare's Used as a source reads 0.**
- *Mechanism:* `brandDomainRows` matches the roster's `domains`, and Peec lists `whalewisdom.com` for UnitedHealthcare, which has no retrieval rows. A matched domain with no row gives 0 by design.
- *Fix:* correct the domain in Peec (Renaissance's project), then re-check the row. No code change, unless we want a staff-only flag for brands whose domains match no row in any window.

**3. Profound prior asymmetry.**
- *Mechanism:* `buildProfoundBrandRows` fills a missing current row with 0 but nulls every prior when `priorByName` has no row. Profound cannot tell "not tracked then" from "0 mentions"; the tracked list only says who is tracked now. Peec has no such case, because it returns a row per brand.
- *Options to decide together:*
  - (a) Treat a missing prior row as 0 for tracked assets, matching M4. A truly new asset would then show a jump from 0.
  - (b) Keep `–` and add a tooltip.
- Whatever is chosen should also govern how slice 6 reads `hasPrior` for Profound.

**4. Peec domain host check.**
- *Fix:* run Peec roster domains through the same host rule as `assetDomains`: drop a host with no dot or a leading dot, and strip `www.` first (the slice 3 version). Ideally one helper used by both providers. Add a test with `com` and `www.com`.

**5. Prototype keys in `brandColors`.**
- *Fix:* already made on the slice 3 branch (`Map`, `.get(name) ?? FALLBACK_COLOR`). Nothing to do here once slice 3 merges.

**6. `brandKey` collisions and the export cap.**
- *Fix:* fall back to a short stable hash of the name when `brandKey` is empty, or when two roster names collide (disambiguate in roster order). Raise or drop the 48-character cap in `AEO_TREND` to match the longest key the roster can produce.
- *Test:* two non-Latin names and one long name round-trip through `parseTrendParam` and `exportableAeoTrend`.

**7. Previous Year shading.**
- *Mechanism:* `shadeRange` shades only buckets on the year-to-date axis. Previous Year windows sit entirely before it.
- *Options to decide together:*
  - a muted note under the chart, "Comparison period is before this year";
  - or accept it silently (the spec keeps the chart year-to-date, with no extra fetch).

**8. `hasPrior` consumer.**
- *Fix (slice 6):* the KPI strip, and any v1 table still on a v2 layout, shows `–` with "No comparison data" when `hasPrior === false`. Remember finding 3 for Profound.

**9. Palette repeats.** No action (ruling). If it bites in QA, widen the palette or assign slots to the drawn lines first.

**10. YTD pull cost.**
- *Fix:*
  - page the YTD brands report at 5,000 rows (v1 already requests `limit: 5000` on `/reports/brands`);
  - and/or cache the YTD pull on its own, keyed by project and day, so a picker change reuses it.
- Measure a cold render on staging first.

---

## §5 Follow-ups

Fixes are tracked separately. None are applied in this document; the fixes from Thomas's review are on #587 (§6).

| Bucket | Items | Note |
|---|---|---|
| **Blocks the ship** | **11, 12, 16, 17** | 11 and 12: Thomas's two round 1 Majors, fixed on #587 in `b2e46296` and `bb31f72c` (§6). 16 and 17: this PR and PR 606 turn `dev` red together. 16 is fixed on #587 (`d9574297`, guarded by `53b430e0`); 17 is fixed on #587 in `43287638` (round 3), and PR 606 is now in `dev`. |
| Correctness | 1, 13, 14, 15 | Fixed on #587 (§6): 1 in `93a3b34b`, 13 in `6d225a58`, 14 in `490ae8a4`, 15 in `6a0e7e1e` (round 2), 18 in `894278b8` (round 3). 1 was the highest-value item of the first pass (it could draw Avenue Z's competitors too high on staging). |
| Needs a live call first | 2 | A Peec config fix, then re-check. |
| Decide together | 3, 7 | 3 also decides how slice 6 reads `hasPrior` for Profound. |
| Correctness, later slice | 8 | Slice 6. |
| Correctness | 19 | Section 02's twin of #589's finding 13, fixed on #587 in `85e80b91` (§6, round 4) with the same rule: a capped window measures no brand. |
| Cleanup | 4, 6, 10 | 4 rides with any Peec v2 change. 6 before a client with non-Latin or very long brand names. 10 after a staging timing. |
| Already fixed elsewhere | 5 | Slice 3 branch. |
| Accepted | 9 | Ruling. |

**Blocks the ship:** findings 11, 12, 16 and 17. 11 and 12 show a client something false when a window has little or no data: a year-to-date chart that vanishes or loses the client's line with a false "not identified" message, and an empty Profound report printed as measured 0.0% falls. (The earlier conclusion here, "none" block the ship, was wrong; corrected after Thomas's review.) Thomas's round 1 cases for 11 and 12 are fixed (§6). The false message could still appear for a client resolved with no year-to-date points; that remainder is finding 15, fixed in round 2. 16 and 17 turn `dev` red when this PR and PR 606 are both in; see "PR 606" below.

**PR 606.** Each is green alone, GitHub shows both as mergeable, and the merge has no text conflict, so nothing warns before `dev` goes red. Agreed with Track C: the pure parser now lives in `lib/profound/rows.ts`, which imports nothing; `report-rows.ts` imports and re-exports it; the file is byte-identical on both branches (blob `521be503`, `report-rows.ts` blob `5557f2e0`). PR 606's `client.ts` imports from `./rows`, so there is no cycle. `overview-has-prior.test.ts` (finding 17) is fixed by whichever lands second, in the change that brings the two together.

---

## §6 Resolution on #587

Fix range `b012c53c..93a3b34b` on `feat/aeo-v2-slice2-visibility`. `origin/dev` was merged in first (`55b0427a`, a merge, not a rebase, so the SHAs above still resolve).

| Finding | Commit | Change |
|---|---|---|
| merge | `55b0427a` | `origin/dev` at `87782413`, which holds PR 534 (`1b8e6e93`). Conflicts in 5 files, the ones Thomas named, resolved keeping both sides: both report pages destructure `snapshot` and `aeoTrend` and pass both to single-page and bulk export; `BulkRanges` / `bulkRequest` carry slice 2's `deltas` and `aeoTrend` (AEO Overview only) next to PR 534's `snapshot` (Technical Audit only); `bulk.test.ts` keeps both sets of tests; `lib/export/request.ts` keeps `AEO_TREND` / `exportableAeoTrend` and `SNAPSHOT`. |
| 11 | `b2e46296` | New `VisibilityV2.you` (`lib/aeo/v2/types.ts`), resolved over every tracked brand: Peec's roster plus any brand the current or YTD reports name, window-ranked brands first so the tie-break stays best-ranked; Profound's tracked assets. `VisibilityV2Section` builds its series from `v.trend` (window-ranked brands in table order, the rest by name), `isYou` is `name === v.you`, and the default competitors follow the series. `BrandTableV2Section` also colours from `v.you`, so the table and chart colours stay in step. Both fetchers' cache `version` bumped `v1` → `v2` (response shape change; covers the later commits). Both of Thomas's scenarios are tests. |
| 12 | `bb31f72c` | `buildProfoundBrandRows` returns `[]` when the current report has no row for any tracked asset; an unmentioned asset still reads 0 when the report has other rows. `BrandTableV2Section` no longer returns null for no rows, so the table shows "No brand rankings available.". Thomas's numbers (current `[]`, prior 10 / 2) are the test. |
| 13 | `6d225a58` | `shadeRange` returns `{ left, width }` in percent: each bucket is one equal column, and a window's first and last days sit at their position inside their bucket (25 Oct is 24/92 of the way through Q4), clamped to the chart; a day in a gap sits at the next bucket's edge. `bandStyle` uses the values directly. Test: 2 Dec 2026, `last_30_days`, Quarterly / Monthly / Weekly bands differ (Quarterly was RED with `left: 75%; width: 25%` for both). |
| 14 | `490ae8a4` | `usedForWindow` pages `/reports/domains` like the `chat_id` loop: `offset` steps of 10,000, at most 5 pages. At the cap it warns `[peec] domains report hit 50000 rows for <slug>; …`, and a brand with no row in what was read gets `null` (`–`), not 0. |
| 1 | `93a3b34b` | Profound's `buildTrend` gives every tracked asset a point on each measured day (a day any tracked asset has a row for), 0 where it has none; a day with no rows at all stays a gap. Test: one 70% day in a week of seven reads 10%, not 70%. Applied without the read-only call §4 asked for first: if Profound already returns zero rows, the fill changes nothing. |

**Verification at `93a3b34b`:** `make check` exits 0 (typecheck, 573 files / 7374 tests, check:rsc, `next build`), run in a real checkout on 2 Dec 2026.

**Still open, not fixed:**
- Declined: none. Thomas's four findings and the record's finding 1 are fixed.
- 2: Peec's config (UnitedHealthcare's domain), not code.
- 3 and 7: to decide together. With the new `shadeRange`, a Previous Year comparison band still never draws.
- 4, 6, 10: cleanup, per §5. 5 is fixed on the slice 3 branch. 8 is slice 6. 9 is accepted.
- Flat 0 lines: since `93a3b34b` a tracked Profound asset never mentioned all year draws a flat 0 line and appears in the legend, consistent with the table's 0. Thomas or Paul may prefer to drop assets with no row all year.
- Merging the other slices: `VisibilityV2.you` is required, so slice 3 and slice 5 fixtures that build a `VisibilityV2` literal need `you` when merged; and since `bb31f72c` an empty Profound report gives `brands: []`, which slice 3's matrix column order reads. The five slice branches also conflict with each other (mostly `v2/sections.ts`, `sections.test.ts`, `parts/registry.ts`), so each one landing after the first needs a hand merge and a fresh run (Thomas).
- Not verified: live Peec or Profound responses for the fixes (when Profound returns an empty report, whether a real window passes 10,000 domain rows), a real browser or PDF render, and staging.

### Round 2 (Thomas, 3 Dec 2026)

Round 2 range `93a3b34b..31867bf8`. `origin/dev` at `a4deef68` was merged in first (`af619dbc`, clean), and again at `49e135b8` last (`31867bf8`, clean), which brings `964ed849`, the 30 s timeout for the flaky `lib/technical-audit/store.test.ts` test.

| Finding | Commit | Change |
|---|---|---|
| merge | `af619dbc` | `origin/dev` at `a4deef68`. No conflicts. |
| merge | `31867bf8` | `origin/dev` at `49e135b8`. No conflicts. |
| 16 | `d9574297`, `0260fab2`, `53b430e0` | `profoundRows` and `ProfoundNamedRow` move into `lib/profound/rows.ts`, which imports nothing; `report-rows.ts` imports and re-exports them, so every existing import still works. `0260fab2` replaces both files with Track C's copies from PR 606 (`be5b856d`), so they are byte-identical with #606 (blobs `521be503` and `5557f2e0`; the swap rode in that commit, which is otherwise finding 15's first attempt). `53b430e0` adds `rows.imports.test.ts`, which fails if `rows.ts` ever imports anything (proved RED by adding an import of `./client`). |
| 17 | none | Left to whichever of PR 606 and this stack lands second, as agreed with Track C. Not changed here: this branch's positional reader would misread a fixture in Profound's order. Track C has the change ready: the fake answers with columns sorted by name and named in `info.query`. |
| 15 | `0260fab2`, `6a0e7e1e` | `BrandTrendChart` takes `clientName` (the section passes `VisibilityV2.you`). "Client brand not identified for this project." shows only when no client resolves. A resolved client with no points shows "No year-to-date data for <client> yet." and the competitor lines still draw. `0260fab2` committed the test before it passed; `6a0e7e1e` is the fix (a client series with empty points counts as no data). Thomas's case is the test. |

**Verification at `31867bf8`:** `make check` exits 0 (typecheck, 580 files / 7505 tests, check:rsc, `next build`), run in a real checkout on 3 Dec 2026.

**Still open after round 2:** 17 (above). Everything in the round 1 list below stands. Not verified: the PR 606 + this PR combination after the move (Track C is re-running it), live vendor responses, a real browser or PDF render, and staging.

### Round 3 (Thomas, 3 Dec 2026)

Round 3 range `31867bf8..058cf7d3`. Thomas reviewed `71fadb48`, the merge of `origin/dev` at `dfd26d81` (slice 4, PR 582), whose conflicts in `v2/sections.ts`, its test and `MAINTAINING.md` kept both sides.

| Finding | Commit | Change |
|---|---|---|
| 18 | `894278b8` | The chart now asks whether the client has a line it can draw (a client series with at least one bucket at the chosen granularity; unreadable dates bucket to nothing). That decides the Show competitors switch, the `aeoTrend=off` fallback, the client's legend entry and the PDF export summary. The status copy still follows `clientName`. Thomas's case is the test; three new tests in `brand-trend-chart.test.tsx`, all red before the fix. |
| 17 | `43287638` | The fake response carries `info: { query: { dimensions, metrics } }`, named in the same order as its existing cells, and a query with no rows echoes the names it asked for. The cells are unchanged, so one fixture passes with both readers: the positional one at `894278b8`, and PR 606's named one (a scratch merge of `origin/dev` at `9c5f2d2b`: `lib/profound` 123/123, against 2 failures with the old fixture). Track C's patch was not used: it sorts the cells by name, which the positional reader misreads. |
| merge | `058cf7d3` | `origin/dev` at `9c5f2d2b` (PRs 606, 607, 609, 617). One conflict: `compare.test.ts` keeps PR 609's static `deriveCompareRange` import next to this slice's `periodWindows`. `rows.ts` and `report-rows.ts` match `dev`; `client.ts` keeps PR 606's named reader plus this slice's additions. |

No snapshot changed. No v1 code touched.

**Verification at `058cf7d3`:** `make check` exits 0 (typecheck, 588 files / 7659 tests, check:rsc, `next build`), run in a real checkout on 3 Dec 2026. With PR 606 now in the tree, this is also the combination check.

**Still open after round 3:** 19 (above). Not verified: live vendor responses, a real browser or PDF render, and staging.

### Round 4 (Thomas, 3 Dec 2026)

Round 4 range `058cf7d3..85e80b91`. `origin/dev` had not moved (`9c5f2d2b`).

| Finding | Commit | Change |
|---|---|---|
| 19 | `85e80b91` | A window whose domains pull hits its cap now returns no Used as a source for any brand (null, so no change), before shares are derived or any `chat_id` rows are requested: #589's rule (`8b165dba`). Peec's `getVisibilityV2` cache `v2` → `v3`. Thomas's case is the test (`visibility-v2.test.ts`: capped selected window, root domain at 30% on page one, a matching subdomain past the cut, complete prior at 50% → `null` with the prior kept, no `chat_id` call); red before the fix. The round 1 cap test now expects `null` for a brand that was reached in a capped window too (it expected its partial 12). |

No snapshot changed. No v1 code touched.

**Verification at `85e80b91`:** `make check` exits 0 (typecheck, 588 files / 7660 tests, check:rsc, `next build`), run in a real checkout on 3 Dec 2026.

**Trade-off:** in a capped window every brand's Used as a source is a dash, including brands read in full, as in section 03. No real range has been seen to reach the cap.

**Next:** Thomas reviews the combined slice heads on an integration branch off `dev` (built by Track C) rather than this PR alone.

---

## §7 Build history

The decisions that shape the code, with what each costs if it is wrong:

| Decision | Cost if wrong |
|---|---|
| **Fail closed** in v2 fetchers: no `PEEC_AI_PROJECT_ID` / `PEEC_AI_YOUR_BRAND` env fallback | A client relying on the env brand gets no highlighted row. `PeecAIReport` renders Peec only with `peecCustomerProjectId`, so no live client loses data |
| **"You"** = configured exact name, else the vendor's own flag; ties to the own flag, then the best-ranked | Diverges from v1 only where v1's substring rule mislabels (e.g. "Allstate" vs "Allstate Benefits") |
| **Chat paging bounded** to 5 pages (50,000 rows); over that, distinct is unavailable and the cell shows `–` | A very large multi-row brand shows `–` |
| **I2:** Used as a source prior is null when the brand has no prior brand row | Hides a real retrieval prior for a newly tracked brand |
| **M4:** a tracked Profound asset missing from the current answer is 0 | An outage on one asset reads 0 (see finding 3 for the prior side) |
| **M8:** missing Profound category or assets throws | None for configured clients |
| **Asset hosts parsed with the URL API**; no-dot hosts dropped | None. The `www.<tld>` hole was parked to slice 3 and is fixed there |
| **No client identified:** `aeoTrend=off` reads as the default | The off view is unavailable without a client line, which it would not show anyway |
| **`serializeTrend` with an empty selection gives `off`;** unchecking the last competitor turns competitors off | One URL for one view |
| **12-colour palette**, fixed per brand by roster name order | Two drawn lines can share a colour (finding 9) |
| **`shadeRange` in its own pure file;** T7's expected weeks corrected to 2026-10-19 and 2026-11-23 via `bucketKey` | One test value |
| **Task 9** (registration and docs) reviewed in the whole-branch review instead of its own task review | A registration slip caught one step later. Registration is covered by mutation G1 |
| **`hasPrior`** is optional and additive, so no cache version bump | None for v1. Slice 6 must read it |
