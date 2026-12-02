# Code Review Record — `feat/aeo-v2-slice5-models` (PR #589)

**Feature under review:** PR #589, `feat(aeo-v2): slice 5, 03 Performance by AI Model (gauges)`

**Diff range reviewed:** `3fc469c9..4fc31e1e` on `feat/aeo-v2-slice5-models`, the net diff `git diff 3fc469c9 4fc31e1e` (39 files, +2,129 / −36). The branch carries slice 2 (#587) and slice 3 (#588) until they merge; `3fc469c9` is the slice 3 head it was last merged from, and `4fc31e1e^2 = 3fc469c9`, so the net diff is slice 5's own work: ten slice 5 commits (`afb944d4` … `51f7f602`), two gap-hunt test commits (`622d5c48`, `c228aa20`) and two merges of slice 3 (`b9923693`, `4fc31e1e`). No unrelated code.

**Design and plan:** `docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md` (on `dev`; sections 6 "03", 5.2, 5.3, 7, 9 Q3, 10) and `docs/superpowers/plans/2026-11-25-aeo-overview-v2-slice-5-models.md` (on the feature branch).

**Reviewers:** Paul wrote this record; Thomas reviews PR #589 and this record on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| Fetchers | `lib/peec/models-v2.ts`, `lib/profound/models-v2.ts` (new); `lib/aeo/v2/models.ts` (the loader), `lib/aeo/v2/mean.ts`, `lib/profound/used-as-source.ts` (new, shared with section 02); `lib/aeo/v2/types.ts`, `lib/aeo/v2/used-as-source.ts` (`distinctAnswersByBrandModel`), `lib/profound/visibility-v2.ts` (helpers moved out: `rankAssets`, `usedAsSource`) |
| Gauges and part | `components/report-sections/peec-ai/v2/` (`gauge.tsx`, `gauge-metric.ts`, `model-gauge-grid.tsx`, `models-section.tsx`), `parts/llm-breakdown.v2.tsx`, `parts/registry.ts`, `parts/export-layout.ts`, `v2/sections.ts` |
| Slice 3 file touched | `v2/topic-matrix.tsx`: the Matrix view buttons get `role="group" aria-label="Matrix view"` (`51f7f602`); its golden changes by that attribute only |
| Pages and export | `app/dashboard/[clientSlug]/reports/page.tsx`, `app/portal/[clientSlug]/reports/page.tsx`, `components/export-pdf-button.tsx`, `lib/export/request.ts`, `lib/export/bulk.ts` (`aeoGauge`) |
| Docs and config | `components/report-sections/peec-ai/MAINTAINING.md` (slice 5 staging recipe), `vitest.config.ts` (adds `lib/peec/models-v2.test.ts` to the include allowlist) |
| Tests | new `lib/peec/models-v2.test.ts`, `lib/profound/models-v2.test.ts`, `lib/aeo/v2/models.test.ts`, `v2/gauge.test.tsx`, `v2/model-gauge-grid.test.tsx`, `parts/llm-breakdown.v2.golden.test.tsx` (+ snapshot); extended `used-as-source.test.ts`, `export-layout.test.ts`, `sections.test.ts`, `topic-matrix.test.tsx`, `lib/export/{bulk,request}.test.ts`, `components/export/report-views.pages.test.tsx` |

---

## §1 How it works

Section **03 · Performance by AI Model** of the v2 AEO Overview ships as part **`llm-breakdown@2`**, mapped to section `03` in `V2_PART_SECTIONS`. It replaces the v1 model table (`llm-breakdown@1`, unchanged) on a client whose layout pins it. It draws **one speedometer per AI model**, each on a true 0–100% scale (Tina, Q3), share of voice included, with three metrics behind a switch: **Visibility**, **Share of voice**, **Used as a source** (named **Citation share** on Profound).

**The part.** `render` returns `ModelsSection` (server) inside `Suspense` + `ReportErrorBoundary` ("performance by AI model"), so a failure blanks this card only. `ModelsSection` calls `getModelsV2(provider, clientSlug, dateRange ?? 'last_30_days', fetchCompareMode(compare))`, a React-`cache`d dispatcher to one cached fetcher per vendor (`cached(…, 'getModelsV2', { version: 'v1', healthCritical: false })`). No `clientSlug` renders nothing. Every v2 fetcher fails closed: no `peecCustomerProjectId` / `profoundCategoryId` (no env fallback) or no Profound assets throws, and the error card shows.

### Peec (Renaissance): where each number comes from

All prompts (spec 7). Two windows, each with the same calls:

| Call | Body | Used for |
|---|---|---|
| `GET /brands` (`getPeecRoster`) | once | brand names, `is_own`, each brand's `domains[]` |
| `POST /reports/brands` | `dimensions: ['model_channel_id','model_id']`, `limit: 2000` (warns at 2,000 rows) | Visibility, Share of voice, the client's models, the "you" ranking |
| `POST /reports/domains` | same dimensions, `limit: 10000`, paged by `offset` up to 5 pages (50,000 rows, warns) | Used as a source |
| `POST /reports/domains` (only when a brand matches several domain rows on a model) | `dimensions: ['chat_id', …model dims]`, `filters: [{ field: 'domain', operator: 'in', values: <the matched domains> }]`, same paging | distinct answers for that brand |

- **Model bucket:** each row's `model.id`, else `model_channel.id`, through `normalizeSource` to one of `AEO_MODELS` (ChatGPT, Perplexity, Gemini, Claude, Copilot, Google; `Google` shows as "Google AI Overview"). Rows that map to none are dropped.
- **Visibility** = Σ `visibility_count` / Σ `visibility_total` × 100 over the brand's rows in the bucket.
- **Share of voice** = mean of the rows' `share_of_voice` × 100 (v1's rule; see finding 1 for a bucket with two raw models).
- **Used as a source %** = answers that retrieved one of the brand's domains / the bucket's answers. Domain rows are merged per bucket first (`bucketShareRows`): `retrieved_chat_count` summed per domain across raw models, and the bucket's answers = each raw model's `total_chat_count` taken once. A row is the brand's when its domain equals, or is a subdomain of, one of the brand's `/brands` domains (the brand table's rule, slice 2).
  - one matching row: `retrieved_chat_count / answers`;
  - several: distinct `chat_id`s over those domains on that model / answers. If the `chat_id` pull hits its cap, the figure is null (warned), never a sum.
- **Null vs 0:** a brand with no domains configured, or a model with no domain rows at all, reads null (`–`, empty arc); domains configured but no matching row reads 0.
- **Which models get a gauge:** the `AEO_MODELS` in order where the client has a brand row with `visibility_total > 0` in the current window.

### Profound (Avenue Z): where each number comes from

Visibility-type prompts only (spec 7): the visibility report covers only them by construction, and the citations calls add `analysis_type is visibility` (`visibilityPromptsOnly`).

| Call | Body | Used for |
|---|---|---|
| `GET /v1/org/categories/{id}/assets` | once | the tracked assets (name, website, alternate domains, `is_owned`) |
| `POST /v1/reports/visibility` × 2 windows | `metrics: ['visibility_score','share_of_voice']`, `dimensions: ['model','asset_name']`, `asset_name in <tracked>` | Visibility, Share of voice |
| `POST /v1/reports/citations` × 2 windows | `metrics: ['citation_share']`, `dimensions: ['model','hostname']`, visibility prompts | Citation share |
| `POST /v1/reports/visibility`, current window | `dimensions: ['asset_name']`, same filter | the "you" ranking, the same call section 02 ranks by (`rankAssets`) |

- Rows are read by name from `info.query` (Profound returns dimensions and metrics alphabetically), paged 10,000 at a time.
- **Model bucket:** `profoundModel`: `ChatGPT`; `Google AI Overviews` → `Google`; `Google Gemini` → `Gemini` (v1 merges these two into Gemini; v2 shows two gauges). Unmapped names are dropped with one warning. When two raw names land in one bucket, only the alphabetically first over all four row sets is kept (warned; finding 3).
- **Visibility** = `visibility_score` × 100 (= mentions / executions). **Share of voice** = `share_of_voice` × 100.
- **Citation share** = Σ `citation_share` × 100 over the model's hostnames that equal, or are subdomains of, the asset's domains. `citation_share` is the share **within that model**. Null when the asset has no domain or the model has no citation rows.
- **Which models get a gauge:** every model where any tracked asset has a visibility row. A tracked asset with no row there (the client included) reads **0**, not null.

### Rules shared by both vendors

- **The client ("you"):** `resolveYou`. A configured `peecYourBrand` (used for both vendors) is the only authority when set: exact name, case and whitespace insensitive, never a substring. Without one, the vendor's own flag (`is_own` / `is_owned`) decides. Several matches: the own-flagged one, else the best-ranked by overall visibility. No match: no gauges (finding 5).
- **Competitor average:** the plain mean over the other tracked brands that have a value on that model (`mean`, nulls skipped, never weighted). Peec: Visibility and Share of voice over brands with a brand row; Used as a source over every other roster brand. Profound: every other tracked asset, an asset without a row counting 0. With no competitor value, no tick and "Competitor avg –".
- **Comparison window:** `deriveCompareRange(dateRange, fetchCompareMode(compare))`. Previous period is the same-length window ending the day before; previous year is the same dates a year earlier; No comparison fetches the previous period and hides every change line.
- **Prior value:** the same calls on the comparison window. `youPrior` is null when the client has no prior row on that model (Peec brand row, Profound visibility row), and that gate also covers the Used-as-a-source prior, so a missing comparison never reads as a change.
- **Change line:** `formatDelta(you − youPrior, 'pts')` + " vs previous period" / " vs same period last year", coloured by `deltaTone(…, 'higher', 'pts')` on the rounded value; "No comparison data" (muted) when either value is null.
- **Show deltas off** (`deltas=off`, or Compare to = No comparison) removes the change line from every gauge.
- **Gauge:** a 180° arc of radius 50 centred at (60, 60). Angle = −90° + value/100 × 180°, clamped to 0–100 for drawing only; the printed value is the real one. Fill in the model's colour, a white tick at the competitor average, and an empty arc for 0 or null.
- **Model filter (`models=`):** only the selected models get a gauge. Empty grid: "No data for the selected models." with a filter on, else "No AI model data for this period."

### URL, PDF and how it reaches a client

- **Metric switch:** `aeoGauge` = `sov` | `source`; Visibility is the default and removes the param. Unknown values read as Visibility. Switching calls `router.replace`, so the server re-renders the page from the cached fetchers with no new vendor call.
- **PDF:** the page puts `aeoGauge` in the single `serverExport` body and in `BulkRanges` (AEO Overview only; `bulkRequest` gives it to the AEO Overview page alone). `parseExportRequest` rejects any other value, and `exportPagePath` writes it back for the export page. In export mode the switch is replaced by "Metric shown: <metric>", kept with the first gauge. The layout is `'own'`: every gauge is its own unbreakable block.
- **Rollout:** nobody sees section 03 until their `report_section_config['peec-ai'].versions` pins `"llm-breakdown": 2`. The slice 5 recipe in `MAINTAINING.md` adds exactly that to the current staging override, with `order` unchanged, on staging Neon only. Production waits for the flip script (spec slice 7). v1's `llm-breakdown@1`, `getPeecOverview` and `getProfoundOverview` keep their behaviour and cache keys.

**Vendor calls per uncached render:** Peec 5 to 7 (roster; brands and domains per window; `chat_id` only for a multi-row brand). Profound 6 (assets, plus five reports, one of them repeating section 02's ranking call).

---

## §2 Verification method

### (a) Planted bugs

From the gap hunt (`622d5c48`, then `c228aa20`; both commits change test files only). One mutation at a time, run against the focused test files, then the file restored. Line numbers are on `b9923693`; the source is unchanged since then.

**Totals across both commits:**
- **39 planted / 18 killed before / 39 killed after.**
- Of the 21 not counted as killed before, 19 were run and survived.
- **W1** and **G11** were not run against the old tests; W1 is killed by reasoning, and G11 is likely killed by the golden snapshot.

**First pass (`622d5c48`): 34 planted, 18 killed before, 34 killed after.**

| # | file:line | mutation | covering test | before | after |
|---|---|---|---|---|---|
| P1 | lib/peec/models-v2.ts:40 | the visibility count is not summed across raw models in a bucket (`a.c =`) | models-v2.test: merges a domain across raw models that share one bucket | KILLED | KILLED |
| P2 | lib/peec/models-v2.ts:51 | SoV is the summed rows ×100 instead of the row mean | same | KILLED | KILLED |
| P3 | lib/peec/models-v2.ts:135 | `mine.t <= 0` → `< 0` (keeps a model the client has no answers on) | drops a model the client has no answers on… | KILLED | KILLED |
| P4 | lib/peec/models-v2.ts:67 | the bucket total sums per domain row instead of once per raw model (`Math.max` → `+`) | computes Used as a source per model… (+2) | KILLED | KILLED |
| P5 | lib/peec/models-v2.ts:66 | the raw-model key is constant (the bucket total comes from one raw model) | merges a domain across raw models… | KILLED | KILLED |
| P6 | lib/peec/models-v2.ts:65 | retrieved answers are not summed across raw models | merges a domain across raw models… | KILLED | KILLED |
| P7 | lib/peec/models-v2.ts:90 | the distinct count is read from the wrong model (`byModel.values().next().value`) | NEW: reads each model's own distinct count for a multi-row brand | SURVIVED | KILLED |
| P8 | lib/peec/models-v2.ts:94 | distinct answers are ignored (`undefined`) | uses distinct answers for a multi-row brand… | KILLED | KILLED |
| P9 | lib/peec/models-v2.ts:122 | the "you" ranking is ascending (the worst-ranked own brand wins) | NEW: with no configured brand, picks the best-ranked of several own brands | SURVIVED | KILLED |
| P10 | lib/peec/models-v2.ts:128 | the client counts in its own competitor average | uses the mean of row share of voice times 100 | KILLED | KILLED |
| P11 | lib/peec/models-v2.ts:130 | the Used as a source average covers brand-row brands, not the roster | NEW: averages Used as a source over every roster competitor… | SURVIVED | KILLED |
| P12 | lib/peec/models-v2.ts:138 | the prior is shown without a prior brand row (`youPrior: youPriorVal`) | NEW: has no Used as a source prior on a model with no prior brand row… | SURVIVED* | KILLED |
| P13 | lib/peec/models-v2.ts:145 | client Used as a source `?? null` → `?? 0` | stops chat_id paging at 5 pages and leaves the multi-row brand null | KILLED | KILLED |
| P14 | lib/peec/models-v2.ts:146 | the Used as a source prior is read from the current window | computes Used as a source per model… | KILLED | KILLED |
| P15 | lib/peec/models-v2.ts:147 | a competitor without domains enters the mean as 0 | computes Used as a source per model… | KILLED | KILLED |
| P16 | lib/peec/models-v2.ts:166 | the paging cap is off by one (`>=` → `>`) | stops chat_id paging at 5 pages… | KILLED | KILLED |
| P17 | lib/peec/models-v2.ts:203 | a capped chat_id pull is still used | stops chat_id paging at 5 pages… | KILLED | KILLED |
| P19 | lib/peec/models-v2.ts:216 | compareMode is ignored (always `previous_period`) | NEW: previous_year: the prior calls ask for the comparison window, and its rows become the prior | SURVIVED | KILLED |
| P24 | lib/peec/models-v2.ts:213 | the configured client brand is ignored (`yourBrand = ''`) | NEW: resolves you from the configured client brand, not the Peec own flag | SURVIVED | KILLED |
| L1 | lib/aeo/v2/models.ts:9 | the loader dispatches to the wrong vendor (`!==`) | NEW lib/aeo/v2/models.test.ts (both tests) | SURVIVED | KILLED |
| F6 | lib/profound/models-v2.ts:117 | a client with no row on a model with data reads `null`, not 0 | NEW: reads 0, not null, for the client on a model where only a competitor has a row | SURVIVED | KILLED |
| F9 | lib/profound/models-v2.ts:128 | the citation prior is shown without a prior visibility row | NEW: has no citation prior on a model with no prior visibility row… | SURVIVED | KILLED |
| F12 | lib/profound/models-v2.ts:148 | compareMode is ignored (always `previous_period`) | NEW: previous_year: model calls ask for the current and the comparison window… | SURVIVED | KILLED |
| S1 | lib/profound/used-as-source.ts:18 | subdomain citations are not credited (`sites.includes(h)`) | visibility-v2.test: buildProfoundBrandRows sums citation share over matching hostnames | KILLED | KILLED |
| G3 | components/report-sections/peec-ai/v2/gauge.tsx:56 | the change is colored backwards (`'lower'`) | gauge.test: shows a falling change in the bad tone; llm-breakdown@2 golden | KILLED | KILLED |
| G7 | components/report-sections/peec-ai/v2/gauge.tsx:45 | the fill arc is always drawn to 100% | llm-breakdown@2 golden (snapshot only) | KILLED | KILLED |
| MS3 | components/report-sections/peec-ai/v2/models-section.tsx:18 | the page date range is ignored (always `last_30_days`) | NEW: ModelsSection fetches the page date range, and the last 30 days when the page has none | SURVIVED | KILLED |
| MS6 | components/report-sections/peec-ai/v2/models-section.tsx:26 | the section ignores Show deltas (`showDeltas={true}`) | NEW: ModelsSection with Show deltas off draws no change line on any gauge | SURVIVED | KILLED |
| LB1 | components/report-sections/peec-ai/parts/llm-breakdown.v2.tsx:24 | the part drops the model filter (`models: null`) | NEW: the part carries a non-default ctx through: last year, deltas off, a model filter | SURVIVED | KILLED |
| LB2 | components/report-sections/peec-ai/parts/llm-breakdown.v2.tsx:23 | the part drops Show deltas (`showDeltas: true`) | same NEW test | SURVIVED | KILLED |
| LB3 | components/report-sections/peec-ai/parts/llm-breakdown.v2.tsx:22 | the part hard-codes `compare: 'previous_period'` | same NEW test, plus NEW: with deltas on and last year, the change line names the year-ago comparison | SURVIVED | KILLED |
| R3 | components/report-sections/peec-ai/parts/export-layout.ts:10 | `'llm-breakdown@2': 'own'` → `'block'` (the gauge grid becomes one unbreakable PDF block) | NEW export-layout.test: section 03 lays out its own blocks… | SURVIVED | KILLED |
| E6 | app/dashboard/[clientSlug]/reports/page.tsx:345 | the serverExport body drops aeoGauge | report-views.pages.test: dashboard: the Overview's export carries aeoGauge, for the single export and the bulk one | KILLED | KILLED |
| E10 | app/portal/[clientSlug]/reports/page.tsx:378 | the bulk ranges drop aeoGauge | report-views.pages.test: portal: the Overview's export carries aeoGauge… | KILLED | KILLED |

\* P12 was first recorded KILLED by an unrelated test, "warns when the model x brand call returns its limit", which timed out under heavy machine load (load average about 56). A clean re-run SURVIVED, so it is counted as a survivor.

**Follow-up (`c228aa20`).**

| # | file:line | mutation | covering test | before | after |
|---|---|---|---|---|---|
| G7 | components/report-sections/peec-ai/v2/gauge.tsx:45 | the fill arc is always drawn to 100% | NEW: ModelGauge fill arc (25 / 50 / 80) | KILLED (golden snapshot only) | KILLED (explicit assertion) |
| G11 | components/report-sections/peec-ai/v2/gauge.tsx:39 | the fill is not in the model colour (`'#FFFFFF'`) | NEW: ModelGauge fill arc | not run against the old tests (the golden snapshot holds the stroke) | KILLED |
| W1 | lib/peec/models-v2.ts:185 | the row-limit warning uses `>` instead of `>=` | warns when the model x brand call returns its limit (now cheap rows, 20 s timeout) | KILLED by reasoning, not run: the old test also sent exactly 2,000 rows | KILLED |
| W2 | lib/peec/models-v2.ts:185 | the warning fires at `BRAND_LIMIT - 1` | NEW: does not warn below the model x brand limit | SURVIVED | KILLED |
| P21 | lib/peec/models-v2.ts:200 | the chat_id call has no domain filter | NEW: the chat_id call filters to the multi-row domains and pages by offset | SURVIVED | KILLED |
| P22 | lib/peec/models-v2.ts:162 | paging always asks for `offset: 0` | same NEW test | SURVIVED | KILLED |

G7 is re-pinned, not re-counted.

`c228aa20` also made the 2,000-row limit test steady: it reuses one row object and has a 20 s timeout. That test had produced P12's false kill under load.

**Not covered by this pass.** The first runner pass stopped after P17, when its process exited. These mutations were never run:
- P18, P20 and P23: `chat_id` gating, prior = current window, paging offsets. P21 and P22 were run later.
- most Profound fetcher mutations;
- the remaining gauge, grid and gauge-metric mutations;
- the request and bulk validators.

The gap report says that, from reading the tests, most look covered. It is an open gap, not a result.

S1 (subdomain credit in `lib/profound/used-as-source.ts`) is guarded only by section 02's `visibility-v2.test.ts`. The helper is shared, so that one test covers both sections.

### (b) Read-only live checks

**Re-run for this record on 2 Dec 2026** at `4fc31e1e`:
- a throwaway `tsx` script in a scratchpad, run from the feature worktree with `CACHE_DISABLE=1` and the dev `.env.local`;
- vendor report reads and a dev DB `clients` read only, no writes;
- `git status` clean afterwards;
- window `last_30_days` = 2 Nov to 1 Dec 2026, previous period 2 Oct to 31 Oct.

Renaissance (Peec), `getPeecModelsV2` against v1's `getPeecOverview(...).llmBreakdown`:

| Model | Visibility (prior, comp. avg) | Share of voice (prior, comp. avg) | Used as a source (prior, comp. avg) | v1 vis / SoV / own-domain retrieved |
|---|---|---|---|---|
| ChatGPT | 18.77 (18.83, 21.35) | 3.27 (4.09, 3.45) | 30.30 (23.60, 7.88) | 18.77 / 3.27 / 30.30 |
| Gemini | 14.97 (9.40, 23.54) | 1.75 (1.35, 3.51) | 20.53 (9.60, 1.19) | 14.97 / 1.75 / 20.53 |
| Google AI Overview | 44.24 (41.44, 16.78) | 7.90 (8.96, 3.29) | 66.25 (59.14, 3.71) | 44.24 / 7.90 / 66.25 |

- Three gauges, and the client's three figures equal v1's model table to two decimals on every model.
- Used as a source agrees with v1's own-domain figure because Renaissance matches a single domain row per model. So the `chat_id` (multi-row) path was **not** exercised live.

Avenue Z (Profound), `getProfoundModelsV2`, `usedAsSourceBasis: 'citations'`:

| Model | Visibility (prior, comp. avg) | Share of voice (prior, comp. avg) | Citation share (prior, comp. avg) |
|---|---|---|---|
| ChatGPT | 29.97 (26.61, 39.35) | 3.31 (3.38, 4.35) | 3.94 (2.38, 2.76) |
| Gemini | 11.24 (7.41, 32.52) | 1.27 (0.95, 3.66) | 0.47 (0.61, 1.62) |
| Google AI Overview | 16.25 (18.21, 25.42) | 2.00 (2.31, 3.13) | 0.41 (0.64, 0.38) |

- Three gauges, with Google AI Overviews apart from Gemini.
- The competitor averages run over First Page Sage, iPullRank and OMNISCIENT.

The vendor facts the build relied on (live, 25 Nov 2026, plan "Vendor facts"):
- Peec model × brand is 87 rows (29 brands × 3 raw models), and model × domain is 7,010 rows (one page).
- Profound citations by model × hostname is 3,555 rows, and `citation_share` is per model.
- Profound returns metrics in alphabetical order.

### (c) `make check` at the PR head

`make check` at `4fc31e1e`, run in a real checkout, exits 0:
- typecheck clean;
- 543 test files / 7,076 tests;
- `check:rsc` passed (the worktree is not under `.claude/`, so it scanned the tree);
- `next build` succeeded.

Every new test file appears in the run's log, including `lib/peec/models-v2.test.ts`, which the vitest allowlist would otherwise skip. Lint is not part of `make check`.

### (d) Review rounds during the build

- **Process:** built task by task (plan Tasks 1–5), with a fresh implementer and a spec-and-quality review per task. Slice 5's fetchers follow the slices 2 and 3 security rulings: fail closed, `resolveYou` in rank order, `Map` keys, bounded paging, null priors.
- **Task reviews:**
  - Task 1 (Peec fetcher) and Task 2 (Profound fetcher and loader) came back clean.
  - Gauge test strengthening was parked to the final fix wave, because Task 4 was committing in the same worktree.
- **Final review, then one fix wave:**
  - `8c999a9b`: merge raw Peec models per bucket before Used as a source; warn at the 2,000-row brand limit.
  - `b3f9cc7f`: one raw Profound model per bucket; section 02's ranking for "you"; shared `mean.ts` and `profound/used-as-source.ts`.
  - `3a9bcddc`: the empty line by cause; the metric buttons in a named group.
  - `e8b4e936`: the `ModelsV2` doc per vendor; gauge tests for an empty fill and the tick endpoints.
  - `51f7f602`: the Matrix view button group, in slice 3's file.
- **Merges:**
  - `b9923693` brought in slice 3 with `origin/dev` (slice 1 landed).
  - `4fc31e1e` brought in slice 3's hasPrior must-fix and its test gaps.
  - Both were checked by the full `make check` above.
- **Gap hunt:** `622d5c48` and `c228aa20`, test files only (§2 a).
- **No v1 or slice 2 snapshot changed.** The only snapshot edits are the new `llm-breakdown.v2` golden and slice 3's topic-matrix golden, which changes by the group attribute only (hand-edited, no `-u`).

### Probes for this record

Throwaway `tsx` scripts in a scratchpad, run from the feature worktree and calling the real build functions on synthetic rows. Nothing in the worktree changed.
- `buildPeecModels` with a configured brand that matches nothing gives `{"models":[]}` and logs `no tracked brand is named "Acme Inc"` (finding 5).
- Two raw Google models in one Peec bucket: visibility 90/900 + 1/100 pools to 9.1%. Share of voice at 30% and 1% averages to 15.5%, against 27.1% weighted by answers (finding 1).
- A Peec raw model with answers but no domain rows: Used as a source reads 40% over a 200-answer bucket, where 20% is right (finding 2).
- Profound prior rows under `Perplexity`, current rows under `Perplexity Pro`: the Perplexity gauge disappears, and only ChatGPT is drawn (finding 3).

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | PLAUSIBLE | `lib/peec/models-v2.ts:42-43`, `:51` | In a Peec bucket that holds two raw models (Google AI Overview and AI Mode both normalise to `Google`), Share of voice is the unweighted mean of the raw rows, while Visibility pools the counts. A small raw model counts as much as a large one, for the client and for the competitor average. The gauge is also labelled "Google AI Overview" while it includes AI Mode. Not triggered today: Renaissance has three raw models in three buckets. |
| 2 | ● | PLAUSIBLE (parked) | `lib/peec/models-v2.ts:66-67`, `:73` | A Peec bucket's answer count comes from domain rows only. A raw model with answers but no domain rows adds nothing to the denominator, so a merged bucket's Used as a source is over the other raw model's answers alone and reads high (probe: 40% where 20% is right). Parked in the build rulings. |
| 3 | ● | PLAUSIBLE (parked) | `lib/profound/models-v2.ts:72-81` | Profound keeps one raw model per bucket, the alphabetically first over all four row sets. If a vendor renames a model between windows and the old name sorts first, the current window's rows are dropped and the model's gauge disappears (probe: Perplexity → Perplexity Pro). The log warns. A genuine second raw model in a bucket is also ignored. Parked in the build rulings; Avenue Z has three raw models in three buckets. |
| 4 | ○ | PLAUSIBLE | `lib/peec/models-v2.ts:29-30`, `:36-37`, `:115-123` | A Peec model outside `AEO_MODELS` (`normalizeSource` returns null) is dropped with no log, where Profound warns (`warnUnmapped`). A project tracking such a model gets no gauge, against spec 6/03 "one speedometer per AI model the client tracks". The same drop makes section 03's Peec "you" ranking use mapped models only, while section 02 ranks over all models, so with several own or name matches the two sections could pick different brands. Renaissance tracks three mapped models. |
| 5 | ○ | CONFIRMED | `lib/peec/models-v2.ts:124`, `lib/profound/models-v2.ts:104`, `components/report-sections/peec-ai/v2/model-gauge-grid.tsx:45` | When the configured client brand matches no tracked brand, both fetchers return no models, and the grid says "No AI model data for this period.": a data gap, not the configuration error it is. Section 02 still draws its table, with no highlighted row. The only signal is the server log. |
| 6 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/gauge.tsx:57` | The change line reads "-3.1 pts vs previous period" (`formatDelta`, as the plan's Global Constraints specify), while spec 6/03's example reads "↓ 3.1 pts vs previous period". A wording choice to settle before staging QA compares the page to the spec. |

---

## §4 Detail

**1. Share of voice in a merged Peec bucket.**

*Mechanism:*
- `aggregate` keeps `sovSum` and `sovRows` per brand × bucket, and `sovOf` returns their mean. Each raw model's row counts once, whatever its answer volume.
- Visibility in the same bucket sums `visibility_count` and `visibility_total`, so the two metrics pool differently.
- v1's model table uses the same mean, so v2 still matches v1. The question is whether either is the bucket's share of voice.
- Probe: 30% on 900 answers and 1% on 100 answers gives 15.5%; weighted by answers it is 27.1%.

*Fix:* weight each row's share of voice by its mentions if Peec's brand rows carry a mention count; otherwise by `visibility_total`. A live call first, to see which fields the model × brand rows hold. Alternatively, decide that AI Mode is its own model and stop merging it into "Google AI Overview". That also fixes the label.

**2. Peec bucket denominator.**

*Mechanism:* `bucketShareRows` builds `totals` from `/reports/domains` rows only. A raw model that answered but retrieved no domain in the window has no row, so its answers are missing from `totalAnswers`.

*Fix:* take each raw model's answer count from a call that always has a row per answering model, for example `visibility_total` on the client's brand row (that is the model's answers in Peec's brand report). Check live that it equals `total_chat_count` first. Only matters once a project has two raw models in one bucket.

**3. Profound raw model per bucket.**

*Mechanism:* `oneRawModelPerBucket` collects raw names over current and prior visibility and citation rows, keeps the sorted-first name per bucket, and filters every set to it. Profound gives no counts per model × asset, so two fractions cannot be combined. That part of the ruling stands. But the kept name is chosen without regard to the window it came from.

*Fix:* choose the kept name from the current window's visibility rows, and fall back to the prior's only when the current window has none. A renamed model then keeps its gauge and only loses its prior. Add a test with a rename between windows.

**4. Unmapped Peec models.**

*Mechanism:* `modelOf` returns null for any id `normalizeSource` does not recognise, and `aggregate` and `bucketShareRows` skip those rows without a log. Profound's fetcher logs `unmapped models dropped`.

*Fix:* one warning per fetch naming the unmapped raw ids, as Profound does. Whether to add a model to `AEO_MODELS` is a product decision for when a client tracks one.

**5. A misconfigured client brand.**

*Mechanism:* `resolveYou` returns null and logs `no tracked brand is named "…"`. Both builders then return `{ models: [] }`. `ModelGaugeGrid` only knows whether a filter is on, so it prints the no-data line.

*Fix:* carry the cause in `ModelsV2` (for example `you: null` or `reason: 'no-client-brand'`), and word the empty line from it. Something like "The client's brand isn't among the tracked brands" for staff; clients can keep the neutral line.

**6. Change line wording.**

*Mechanism:* `formatDelta(…, 'pts')` prints a signed number, the same format as every Δ column (spec 5.3).

*Fix, if the spec wins:* an arrow form for pts on the gauge only (`↓ 3.1 pts`), keeping the sign and the tone rule. If the plan wins, correct the spec's example. Decide with the mockup in hand.

---

## §5 Follow-ups

Fixes are tracked separately. None are applied here.

| Bucket | Items | Note |
|---|---|---|
| **Blocks the ship** | none | Every finding needs a trigger neither live client has (1–4), or is wording (5, 6). Both clients' numbers check out live (§2 b). |
| Correctness | 3 | **Highest value.** It is the one a vendor can trigger without us changing any configuration (a rename), and it removes a whole gauge. Cheap and testable. |
| Needs a live call first | 1, 2 | Both turn on what Peec's model × brand rows carry. Settle them together, with a project that tracks AI Mode, before any client has two raw Google models. |
| Decide together | 6, and the AI Mode label in 1 | Paul and Tina, against the mockup. |
| Cleanup | 4, 5 | Logging and an empty line. Can ride with slice 6 or the flip. |
| Tests | the unrun mutations (§2 a) | Finish the planted-bug pass: P18, P20, P23, the Profound fetcher, the gauge, grid and gauge-metric files, and the request and bulk validators. |
| Outside this range | v1's Profound `normalizeModel` merges Google AI Overviews into Gemini | The plan's "follow-up to file, not fix here". v1 only; it leaves with the flip. |

**Blocks the ship:** nothing. PR #589 can merge into `dev` once #587 and #588 are in and CI is green. The staging check from its test plan then follows on `staging`: section 03 between 02 and 04, three gauges each for Renaissance and Avenue Z, the switch updates the URL and the gauges, Show deltas off removes every change line, and a PDF with `aeoGauge=sov` prints the share of voice gauges.

---

## §6 Build history

The decisions that shape this code, from the build rulings, each with what it costs if wrong.

| Decision | Cost if wrong |
|---|---|
| Slice 5 fetchers follow the slices 2–3 security rulings: fail closed with no env fallback, `resolveYou` in rank order, bounded paging, null priors. | None for configured clients. |
| `aeoGauge` also goes through `BulkRanges` / `bulkRequest`, on the AEO Overview only. | None. |
| Peec competitor Used as a source is averaged over every roster brand; Visibility and Share of voice over brands with brand rows. The populations are identical in live data. | None today. |
| Profound draws a gauge for every model with tracked-asset answers, and the client reads 0 there without a row, as Peec does (a row with answers and zero mentions). | None. |
| Profound zero-fills competitors with no row, while Peec has a row for every brand. | None in practice. |
| The Used-as-a-source prior is gated on the client's prior row, on both vendors. | A missing delta, never a wrong one. |
| Peec merges raw-model domain rows per bucket (retrieved summed, per-raw-model totals summed). Profound keeps the first raw name per bucket, with a warning, because it has no counts to weight by. | Profound ignores a second raw model in a bucket (finding 3). |
| Profound ranks "you" by overall `visibility_score`, the same call as section 02. | One more Profound call per render. |
| Parked: Profound's kept name is chosen over all row sets, and Peec raw models with no domain rows add nothing to the denominator. | Rare, visible in logs (findings 2 and 3). |
| Warn when the Peec model × brand call returns its 2,000-row limit. | None. |
| Gauge test strengthening was parked to the final wave (`e8b4e936`), then pinned to the arc end-point (`c228aa20`). | Weak gauge tests for one step. |
| Slice 3's topic-matrix golden may change for the Matrix view group attribute only, hand-edited with no `-u`. The protected goldens are v1's. | None. |
