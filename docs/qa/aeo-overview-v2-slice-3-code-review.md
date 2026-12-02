# Code Review Record — `feat/aeo-v2-slice3-topics-prompts` (PR #588)

**Feature under review:** PR #588, `feat(aeo-v2): slice 3, 04 Topics & Prompts (topic matrix, Prompt Performance)`

**Diff range reviewed:** `b012c53c..3fc469c9` on `feat/aeo-v2-slice3-topics-prompts`: 13 commits plus two merges of slice 2 (`4aa0d2c5`, `3fc469c9`). Slice 3 branched from slice 2 at `17c15877`. `b012c53c` is slice 2's head (the second parent of `3fc469c9`), and the second parent of `4aa0d2c5` (`f496686a`) is its ancestor. So the net diff `git diff b012c53c 3fc469c9` (48 files, +3,416 / −54) is slice 3's own work. No unrelated code. Slice 2 itself is reviewed on #587.

**Design and plan:** `docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md` (sections 6 "04", 5.3, 7 and 10) and `docs/superpowers/plans/2026-11-25-aeo-overview-v2-slice-3-topics-prompts.md`.

**Reviewers:** Paul wrote this record; Thomas reviews PR #588 and this record on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| Fetchers and shapes | `lib/peec/topics-prompts-v2.ts`, `lib/profound/topics-prompts-v2.ts`, `lib/profound/models.ts`, `lib/aeo/v2/topics-prompts.ts` (shared loader), `lib/aeo/v2/types.ts` |
| Shared helpers touched | `lib/peec/client.ts` (`peecPromptTopic` and `categorizePrompt` hoisted out of the v1 impl unchanged; `fetchAllRows` gains `pageSize`, default 500), `lib/profound/assets.ts` (`hostOf` strips a leading `www.`, the parked slice 2 hole) |
| Aggregation and UI | `components/report-sections/peec-ai/v2/` (`topics.ts`, `matrix-mode.ts`, `topic-matrix.tsx`, `prompt-performance-table.tsx`, `topics-section.tsx`); `brand-colors.ts` returns a `Map` (with `brand-table.tsx` and `visibility-v2-section.tsx` updated); `delta.ts` exports `roundForUnit`; `delta-columns.tsx` exports `TONE_CLASS`; `sections.ts` maps both parts to `04`; `sortable-table.tsx` gains `exportBreakable` (default off) |
| Parts | `parts/topic-matrix.tsx`, `parts/prompt-performance.tsx`, `parts/registry.ts`, `parts/export-layout.ts` |
| Export and pages | `lib/export/request.ts`, `lib/export/bulk.ts`, `components/export-pdf-button.tsx`, `app/dashboard/[clientSlug]/reports/page.tsx`, `app/portal/[clientSlug]/reports/page.tsx` |
| Docs | `components/report-sections/peec-ai/MAINTAINING.md` (slice 3 staging recipe) |
| Tests | new: `lib/peec/topics-prompts-v2.test.ts`, `lib/profound/topics-prompts-v2.test.ts`, `lib/aeo/v2/topics-prompts.test.ts`, `v2/topics.test.ts`, `v2/topic-matrix.test.tsx`, `v2/prompt-performance-table.test.tsx`, two part goldens with snapshots; extended: `assets.test.ts`, `brand-colors.test.ts`, `brand-table.test.tsx`, `sections.test.ts`, `export-layout.test.ts`, `bulk.test.ts`, `request.test.ts`, `report-views.pages.test.tsx`; `vitest.config.ts` lists the new Peec test |

---

## §1 How it works

Slice 3 adds section **04 · Topics & Prompts** to the v2 AEO Overview as two new part ids. On screen, `topic-matrix@1` sits directly above `prompt-performance@1`, which replaces Biggest Winners / Losers. Both parts call one React-`cache`d loader, `getTopicsPromptsV2(provider, clientSlug, dateRange, compareMode)`, so one render fetches once. The loader sends the call to a cached fetcher per provider (`cached(…, { version: 'v2', healthCritical: false })`; v2 because the result gained `topicAnswers`). The fetchers keep counts **per model**, so each part applies the page's model filter itself by summing only the selected models. Neither part shows a "filter not applied" note.

**How a client gets it.** The section template is unchanged. A client sees section 04 only when its `report_section_config['peec-ai']` override adds both ids to `extraParts`, hides `winners-losers`, and orders the new ids right after `llm-breakdown` (the slice 3 recipe in `MAINTAINING.md`, applied to the **staging** Neon branch only). Every v1 layout, fetcher, cache key and golden is unchanged. No snapshot was updated.

### Where the numbers come from

**Peec** (`lib/peec/topics-prompts-v2.ts`)

| Input | Call |
|---|---|
| Brand rows per prompt and model | `POST /reports/brands`, `dimensions: ['prompt_id','model_channel_id','model_id']`, paged 5,000 rows at a time up to 50,000 (`fetchAllRows`), once for the current window and once for the comparison window. Hitting 50,000 logs a warning. v1 reads one 5,000-row page (223 of Renaissance's 300 prompt × model cells); v2 reads them all. |
| Prompt text and topic | `GET /prompts?limit=1000`, `GET /tags?limit=500`. Text = the message contents joined (v1's rule). |
| Roster own flags | `GET /brands` (`getPeecRoster`), used only by the client-brand rule below. |

- **Topic** = the prompt's first **subject** tag (intent and branded facet tags skipped), from `peecPromptTopic`, the one function v1 also uses (Paul's decision). A prompt v1 would place by keyword inference goes under **Other** in v2.
- **Model** = `normalizeSource(model.id ?? model_channel.id)`; rows with no known model are dropped.
- **Matrix mentions** per (topic, brand, model) = sum of `visibility_count`.
- **Topic answers** per (topic, model) = `visibility_total` counted **once** per prompt × model channel × model (every brand row of one prompt × model carries the same total), then summed over the topic's prompts.
- **Prompt stats** (the client only) per prompt and model: mentions = `visibility_count`, answers = `visibility_total`, `posSum` = `position_sum`, `posCount` = `position_count`. A prompt with no current rows is dropped. Its prior is `null` when the prompt has no rows at all in the comparison window.

**Profound** (`lib/profound/topics-prompts-v2.ts`). Every call is `POST /v1/reports/visibility` (`profoundPostAll`, 10,000-row pages, 50,000 cap), per window:

| Report | Dimensions / metrics / filter | Gives |
|---|---|---|
| cells | `['topic','model','asset_name']` / `mentions_count`, `executions` / `asset_name in` the tracked assets | matrix mentions per (topic, brand, model) |
| runs | `['prompt_id','prompt','topic','model']` / `executions` / none | answers per prompt × model, and per topic × model (summed) |
| you | `['prompt_id','model']` / `mentions_count`, `average_position` / `asset_name is <client>` | the client's mentions and position per prompt × model |

- Tracked assets: `GET /v1/org/categories/{id}/assets`.
- The visibility report covers only Visibility-type prompts by construction, so no prompt-type filter is sent (spec 7; live check 25 Nov: `/v1/reports/visibility` rejects one with a 422).
- A prompt × model where the client is never mentioned has no `you` row. Its answers still come from runs, and its mentions are 0.
- **Rank** inputs: `posSum = average_position × mentions_count`, `posCount = mentions_count`, counted only when `average_position` is a finite number.
- **Model** = `profoundModel`: `ChatGPT`, `Google AI Overviews` → Google (kept apart from Gemini, unlike v1's `normalizeModel`), `Google Gemini`/`Gemini` → Gemini; anything else is dropped with one warning per fetch.
- A null topic goes under **Other**. A prompt's prior is `null` when it has no prior runs row.

### The formulas (`components/report-sections/peec-ai/v2/topics.ts`)

| Figure | Formula | No data |
|---|---|---|
| Matrix cell (Competitors) | brand's mentions summed over the selected models ÷ the topic's answers summed over the same models × 100 | `–`, no fill, when the topic has no answers on the selection; **0.0%** when it has answers and the brand no mention |
| Matrix cell (Platforms) | the client's mentions on that model ÷ the topic's answers on that model × 100 | same rule, per model |
| Matrix hover Δ | current value − prior value, in pts, `"+x.x pts vs previous period"` (`compareSuffix`) | "No comparison data" when either value is null |
| Prompt Visibility | client mentions ÷ answers × 100, over the selected models | a prompt with no answers on the selection is dropped |
| Rank | `posSum ÷ posCount` over the selected models (a mention-weighted average position, not a mean of per-model ranks); one decimal | `–` when the client was never ranked |
| Rank Δ | prior rank − current rank, in places (+ = moved up), rounded half away from zero | `New` when the prompt had no answers in the comparison window on the selected models; `Newly ranked` / `No longer ranked` when it had answers in both windows and the client was ranked in only one |
| Visibility Δ | current − prior, in pts | `–` when there is no prior |

- **Rows of the matrix:** every topic with answers on the selection (not only topics where the client appears), sorted by the client's value high → low, then by name.
- **Columns:** the client first (outlined), then competitors in the brand table's visibility order (`getVisibilityV2().brands`, slice 2), then any brand the topic data has that the table lacks, by name. Competitors mode shows the client plus 7; **Show all brands** shows every one, scrolling sideways. Dot colors come from `brandColors` (slice 2).
- **Heatmap:** cyan fill from 8% opacity at 0 to 80% at 100; text turns near-black above 50% for contrast (a ruling, §6).
- **Chips** (Prompt Performance, deltas on, screen only): All / Gained / Lost / No change, from `promptChange`. Gained and Lost include Newly ranked and No longer ranked; New and never-ranked rows show under All only. Default sort is Rank Δ descending (Newly ranked above every gain, No longer ranked below every loss, New and no data last in both directions); 25 rows, then "See all".

### Page-wide rules applied here

- **The client brand.** `resolveYou` (slice 2): the client's configured brand name (`peecYourBrand`, also used for Profound) matched exactly, ignoring case and outer whitespace, never a substring. The provider's own flag decides only when no name is configured, and breaks a tie between exact matches. Among several, the best-ranked wins. No env fallback: a client with no Peec project or Profound category throws, and the part shows its error card. The matrix takes the **brand table's** client, so chart, table and matrix agree (Prompt Performance does not; finding 4).
- **Comparison window.** `fetchCompareMode(ctx.compare)`: Same period last year fetches last year's dates (`deriveCompareRange`); Previous period and No comparison fetch the previous period. No comparison hides every delta. The cache key is `(clientSlug, dateRange, compareMode)`.
- **Show deltas off.** No hover deltas in the matrix. Prompt Performance has no Rank Δ or Δ columns and no chips, and sorts by Rank ascending (never-ranked last).
- **URL and PDF state.** The matrix mode is `?aeoMatrix=` (`platforms` or `all`; the default Competitors removes the param; anything else, including `PLATFORMS`, reads as the default). Writing it keeps every other param. The single PDF (`serverExport` body) and the bulk export (AEO Overview page only) carry it; `parseExportRequest` rejects any other value; the export page's matrix reads it back from its URL.
- **PDF layout.**
  - The matrix prints the current mode with a line naming it (`Competitors · top 8 brands`, `All brands`, `Platforms`). With every brand it prints tables of 10 brand columns, each its own unbreakable block, the topic column repeated.
  - Prompt Performance with deltas prints two tables, **the 12 biggest gains and the 12 biggest losses** (Paul), ordered by the same Rank Δ accessor the screen sorts by. With deltas off it prints the first 25 rows by Rank. The screen table is unchanged.
- **Prompt text is visible to clients** (Paul, 27 Nov). An automated security review suggested hiding it for the `client` audience. Not applied: the D-15 rule gates only the competitor-gap table, v1 Winners/Losers already shows clients their tracked prompts, and spec 6/04 asks for full prompt text.

---

## §2 Verification method

**(a) Planted bugs.** From the slice 3 test-gap hunt (feature worktree, base `4aa0d2c5`; the tests it added are commit `251473e0`). 35 mutations planted one at a time in slice 3's own source files, each restored with `git checkout -- <file>` before the next, each run against the test files that cover its file (M01 against all 14 slice 3 test files). Only test files are in the commit; no snapshot was updated and no source file changed.

| # | file:line | mutation | covering test | before | after |
|---|---|---|---|---|---|
| M01 | lib/peec/topics-prompts-v2.ts:30 | a cell's mentions are overwritten by each row instead of summed | peec `sums a cell over every prompt in the topic, mentions and answers` (new) | SURVIVED | KILLED |
| M02 | lib/peec/topics-prompts-v2.ts:49 | topic answers counted once per brand row (prompt × model dedupe removed) | peec `counts each topic x model total once per prompt x model…` | KILLED | KILLED |
| M03 | lib/peec/topics-prompts-v2.ts:48 | the answers dedupe key leaves out the model id | peec `counts each topic x model total once…` | KILLED | KILLED |
| M04 | lib/peec/topics-prompts-v2.ts:103 | an inferred topic is kept instead of going to Other | peec `assigns topics: the first subject tag, else Other` | KILLED | KILLED |
| M05 | lib/peec/topics-prompts-v2.ts:116 | prior is null when the client has no prior row, not when the prompt has none (marks a prompt New wrongly) | peec `a prompt with prior rows but none for the client has an empty prior, not null` (new) | SURVIVED | KILLED |
| M06 | lib/peec/topics-prompts-v2.ts:83 | posCount taken from visibility_count instead of position_count | peec `takes the position count from position_count, not the mention count` (new) | SURVIVED | KILLED |
| M07 | lib/peec/topics-prompts-v2.ts:115 | a prompt with no current rows is kept | peec `drops a prompt with no current rows` | KILLED | KILLED |
| M08 | lib/peec/topics-prompts-v2.ts:146 | the prior rows are fetched with the current window's dates | peec `fetches the comparison window, not the current one, as the prior rows` (new) | SURVIVED | KILLED |
| M09 | lib/peec/topics-prompts-v2.ts:145 | the current fetch drops PAGE_SIZE (back to 500-row pages) | peec `pages both windows … with the large caps` | KILLED | KILLED |
| M10 | lib/peec/topics-prompts-v2.ts:139 | dimensions drop `model_id` | peec `pages both windows by prompt, model channel and model…` | KILLED | KILLED |
| M11 | lib/peec/topics-prompts-v2.ts:68 | the client-brand tie-break ranks brands ascending | peec `resolves you over brands in visibility-rank order…` | KILLED | KILLED |
| M12 | lib/profound/topics-prompts-v2.ts:16 | an untopiced row gets topic '' instead of Other | profound `puts a null topic under Other…` | KILLED | KILLED |
| M13 | lib/profound/topics-prompts-v2.ts:25 | cells for untracked assets are kept | profound `sums cells, drops untracked assets and unmapped models` | KILLED | KILLED |
| M14 | lib/profound/topics-prompts-v2.ts:87 | posSum not weighted by mentions | profound `has null prior … and weights position by mentions` | KILLED | KILLED |
| M15 | lib/profound/topics-prompts-v2.ts:86 | a non-finite average_position is counted | profound `counts a position only when average_position is a finite number` | KILLED | KILLED |
| M16 | lib/profound/topics-prompts-v2.ts:121 | no prior runs gives `{}` instead of null | profound `has null prior for a prompt with no prior runs…` | KILLED | KILLED |
| M17 | lib/profound/topics-prompts-v2.ts:127 | topic answers summed from the asset cells (× brands) instead of the runs report | profound `sums the runs report executions by topic and model…` | KILLED | KILLED |
| M18 | lib/profound/topics-prompts-v2.ts:159 | the prior runs report uses the current window | profound `asks for every report on both windows…` (new) | SURVIVED | KILLED |
| M19 | lib/profound/topics-prompts-v2.ts:155 | the client rows are filtered by the configured brand string, not the resolved asset | profound `filters the client rows by the best-ranked of several owned assets` | KILLED | KILLED |
| M20 | lib/profound/models.ts:8 | Google AI Overviews mapped to Gemini | profound `maps names, keeping Google AI Overviews apart from Gemini` | KILLED | KILLED |
| M21 | lib/profound/topics-prompts-v2.ts:61 | assets ranked ascending for the client-brand rule | profound `resolves you over assets in visibility-rank order…` | KILLED | KILLED |
| M22 | lib/aeo/v2/topics-prompts.ts:9 | loader dispatch swapped (Peec → Profound fetcher) | `lib/aeo/v2/topics-prompts.test.ts` (new file, 2 tests) | SURVIVED | KILLED |
| M23 | components/report-sections/peec-ai/v2/topics.ts:6 | visPct returns 0 instead of null with no answers | topics `visPct is null without answers` | KILLED | KILLED |
| M24 | components/report-sections/peec-ai/v2/topics.ts:37 | model filter not applied to the denominator (topic answers) | topics `recomputes from the selected models only` / review probe | KILLED | KILLED |
| M25 | components/report-sections/peec-ai/v2/topics.ts:43 | model filter not applied to the mentions | topics `recomputes from the selected models only` | KILLED | KILLED |
| M26 | components/report-sections/peec-ai/v2/topics.ts:51 | a cell with no answers is 0 instead of null | topics `Platforms: 0 … null when it has no answers` | KILLED | KILLED |
| M27 | components/report-sections/peec-ai/v2/topics.ts:60 | matrix delta sign flipped (prior − value) | topics `sums all models when null…` (delta 20) | KILLED | KILLED |
| M40 | components/report-sections/peec-ai/v2/topics.ts:132 | rank = posSum / mentions instead of posSum / posCount | topics `rank divides the position sum by the position count, not by the mentions` (new) | SURVIVED | KILLED |
| M44 | components/report-sections/peec-ai/v2/topic-matrix.tsx:22 | heatmap text turns near-black at exactly 50% (`>=`) | topic-matrix `the text flips at 50: 50 is white, 50.1 near-black` | KILLED | KILLED |
| M61 | components/report-sections/peec-ai/v2/prompt-performance-table.tsx:139 | PDF lists the smallest losses first instead of the 12 biggest | table `export prints the 12 biggest gains and the 12 biggest losses…` | KILLED | KILLED |
| M67 | components/report-sections/peec-ai/v2/prompt-performance-table.tsx:109 | visibility Δ tone inverted (`betterWhen: 'lower'`) | `prompt-performance@1 golden` (snapshot) | KILLED | KILLED |
| M71 | components/report-sections/peec-ai/v2/topics-section.tsx:89 | Prompt Performance hard-codes `previous_period` (ignores the comparison window) | prompt golden `previous year is the window the loader fetches` (new) | SURVIVED | KILLED |
| M80 | components/report-sections/peec-ai/parts/prompt-performance.tsx:24 | the part passes `models: null` (drops the model filter) | prompt golden `the part passes the page model filter, Show deltas and comparison through unchanged` (new) | SURVIVED | KILLED |
| M84 | lib/export/bulk.ts:60 | bulk export sends aeoMatrix to every page, not only the AEO Overview | bulk `only the AEO Overview page takes aeoMatrix` | KILLED | KILLED |
| M86 | app/portal/[clientSlug]/reports/page.tsx:350 | portal single (serverExport) body drops aeoMatrix | pages `portal: the Overview's export carries aeoMatrix, for the single export and the bulk one` | KILLED | KILLED |

Totals: **35 planted, 26 killed before, 35 killed after.** A wider pass prepared 91 mutations, but its run was cut off; only the 35 above have recorded results and only they are claimed.

The hunt's concerns, carried here:
- The fixture ctx (`FIXTURE_PEEC_CTX`: `models: null`, `showDeltas: true`, `previous_period`) holds the same values a passthrough bug would hard-code. That is why M71 and M80 survived. Slices 2 and 5 parts that test passthrough with the fixture probably share the blind spot (outside this range).
- Peec fixtures had `position_count == visibility_count` and the client in every prior prompt, which hid M05, M06 and M40. The new tests separate them.
- `fetchAllRows`'s `pageSize` is not tested directly (finding 5).

**(b) Read-only live checks.**
- At build time (PR #588 test plan): Renaissance (Peec) has 300 prompt × model cells and 29 brands, with **0** prompts on an inferred topic. Avenue Z (Profound) has 75 prompts and 32 cells, with **0** untopiced prompts. So today neither client gets an **Other** row.
- Vendor facts the design rests on (25 Nov, `track-a-live-checks-2026-11-25.md` and the plan):
  - Peec prompt × model × brand comes to 8,700 rows for Renaissance (100 prompts × 3 models × 29 brands); v1's single 5,000-row page sees 223 of its 300 cells.
  - Profound returns dimensions and metrics in alphabetical order, named from `info.query`; `visibility_score = mentions_count / executions` exactly (iPullRank, Gemini, AI Search: 1,811 / 2,368 = 0.7648).
  - The unfiltered runs report's executions are per-prompt runs (174 = 3 × 58), not multiplied by brands. That is why answers come from runs and not from the client's own rows.
  - Summing Profound mentions and executions over models reproduces its own `['topic','asset_name']` figure to within 0.31 pts. The matrix uses the summed form everywhere so the model filter works and cells agree with each other.
- No live call was made for this record.

**(c) `make check` at `3fc469c9`:** exit 0. Typecheck clean, **537 test files / 6,971 tests**, `check:rsc` passed, `next build` succeeded. For this record the eight slice 3 test files were re-run at the head: 8 files / 115 tests passed.

**(d) Review rounds during the build.**
- Built task by task (six tasks), each with a spec-and-quality review. One security-rulings pass bound every v2 fetcher to slice 2's fail-closed tenant and `resolveYou` rules, overriding the plan's v1-copy text.
- Whole-branch review, then a final fix wave:
  - `0340b00f`: every matrix cell divides by the topic's total answers (new `topicAnswers`), because Profound omits a zero-mention row and dividing by a brand's own cells overstated visibility. Rows became every topic with answers. Inferred Peec and null Profound topics went to Other.
  - `f183fc7e`: Prompt Performance shows Newly ranked / No longer ranked instead of "no data" when the client entered or left the answers, counted as Gained / Lost.
  - `b8fc13bf`: section 04 pages cleanly in the PDF (matrix laid out by its own blocks, chunks of 10 brands, the mode line inside the last block, Prompt Performance split between rows).
- Re-review: approved except export paging, fixed in a last small round, verified by diff read and focused tests.
- Paul's PDF decision: `2a5d74ca` and `98758ddd` (12 biggest gains and losses, pinned by a test).
- Test-gap hunt: `251473e0` (part (a) above).
- Two merges of slice 2: `4aa0d2c5` (slice 2 with `origin/dev`; conflicts in both report pages, `MAINTAINING.md`, `delta.ts`, `bulk.ts`, `bulk.test.ts`) and `3fc469c9` (slice 2's hasPrior must-fix and test gaps; conflicts in three test files).

**(e) This review's own probes.** A throwaway `tsx` script in the session scratchpad, run against the feature worktree's pure builders (`buildPeecTopicsPrompts`, `buildPeecBrandRows`, `buildProfoundTopicsPrompts`, `topicMatrix`, `promptPerformanceRows`) with a dummy `DATABASE_URL` and `CACHE_DISABLE=1`. No network, no database, nothing written in the worktree. The output is quoted under findings 1–3 in §4. Planting finding 5's bug to prove it was not run (the edit to the feature worktree was declined), so finding 5 rests on reading the tests.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED | `components/report-sections/peec-ai/v2/topics.ts:54`, `:86` | A Peec brand with **no row at all** in the comparison window (a competitor tracked only from this period) reads prior **0**, so its matrix hover shows its whole value as a gain (`+40.0 pts`). The brand table on the same page shows `–` for the same brand (`lib/peec/visibility-v2.ts:52`). |
| 2 | ● | CONFIRMED | `lib/profound/topics-prompts-v2.ts:155`, `:78-89`; `components/report-sections/peec-ai/v2/topics-section.tsx:90-91` | Profound, client brand not resolved (configured name matches no tracked asset): the matrix shows its empty card, but Prompt Performance lists **every prompt at 0.0% visibility with a 0.0 pts Δ**, figures that look real. Peec in the same case shows the empty card. |
| 3 | ● | PLAUSIBLE | `lib/profound/topics-prompts-v2.ts:71`, `:79-80` | Profound adds the client's mentions for a prompt × model to **every** runs row of that prompt × model. If the runs report splits one prompt × model into two rows (the prompt text or topic changed inside the window), mentions are counted twice: visibility 137.9% in the probe. A second raw model name mapping to the same model (e.g. `Gemini` beside `Google Gemini`) overwrites `youBy` instead of summing. |
| 4 | ○ | PLAUSIBLE | `components/report-sections/peec-ai/v2/topics-section.tsx:46`, `:89-90` | The matrix uses the brand table's client (`getVisibilityV2`), Prompt Performance the topics fetcher's own (`data.you`). The two resolve with the same rule but rank over different rows, so they differ only when several brands match the configured name. Then the two cards in one section describe different brands. |
| 5 | ○ | CONFIRMED | `lib/peec/client.ts:367`; `lib/peec/fetch-all-rows.test.ts:34` | Test gap: no test runs the real paging loop with a `pageSize`. The only real-loop test asserts the 500 default, and the topics fetcher test mocks `fetchAllRows`. Ignoring `pageSize` (back to 500) passes every test and turns Renaissance's 2 calls per window into 18. |
| 6 | ○ | CONFIRMED | `lib/profound/topics-prompts-v2.ts:96-100` | **Parked (ruling):** an unmapped Profound model is dropped with a warning only. Avenue Z's three models all map; a future client's extra model would be missing on screen without a note. |
| 7 | ○ | CONFIRMED | `lib/peec/client.ts:502`, `:522` | **Deferred (plan follow-up, outside this diff):** v1 Winners/Losers still builds from one 5,000-row page (223 of Renaissance's 300 cells). Slice 3 hides it on v2 layouts; v1 layouts keep the partial lists until the flip. |

---

## §4 Detail

**1. Brand with no prior row reads prior 0.**
- *Mechanism:* `topicValue` returns `share(sum(mentions), sum(answers))`. A brand missing from `cellsPrior` sums to 0 mentions over a prior topic that has answers, so the prior value is 0, not null, and `diff` returns the full current value. The 0 rule is right for a brand that was tracked and not mentioned (Peec gives every tracked brand a row on every prompt × model) and for Profound, which omits zero-mention rows. It is wrong for a Peec brand with no row anywhere in the comparison window: it wasn't tracked then. Slice 2's brand table makes exactly that call ("A brand with no prior row is new this period: no prior in any column"), so the matrix and the table disagree on one page.
- *Probe output* (one prompt, Renaissance and Guardian in both windows, NewCo only in the current one):
  ```
  P1 matrix NewCo cell: {"value":40,"delta":40}
  P1 slice-2 brand table NewCo: {"visibility":40,"visibilityPrior":null}
  ```
- *Related, same root:* for the client itself, a prompt that had prior rows but none for the client gets `prior: {}` from the builder, but `promptPerformanceRows` (`topics.ts:139-140`) turns zero prior answers into `null`, so the row shows `New`. M05's test pins the builder's `{}`, a distinction nothing downstream shows. It only matters if the client brand itself was added to the project inside the comparison window.
- *Fix:* carry the set of brands with any prior row (Peec: any brand in `rowsPrior`), and make a brand's prior `null` in `topicMatrix` when it is absent, for Peec only. Profound can't tell absent from unmentioned; keep 0 there and say so in the doc comment. Test: a brand present only in the current window shows "No comparison data".

**2. Profound Prompt Performance with no client.**
- *Mechanism:* with `you === null`, `youRows` returns `[]` (`:155`), but `promptStats` still builds a stat for every runs row, with answers from runs and mentions 0. So `promptPerformanceRows` returns a full table at 0.0%, and since the prior is built the same way, every Δ is 0.0 pts. Peec's `youStats` returns an empty map for a null client, so its table is empty, and the matrix returns empty for both providers. The trigger is a client whose configured brand name differs from Profound's asset name (`resolveYou` is exact by design), which then shows a client a table of zeros instead of an empty card.
- *Probe output* (`yourBrand: 'Avenue  Zed'`, one prompt):
  ```
  [aeo-v2] no tracked brand is named "Avenue  Zed"
  P2 you: null | matrix topics: 0 | prompt rows: [{"rank":null,"visibility":0,"visibilityDelta":0}]
  ```
- *Fix:* in `buildProfoundTopicsPrompts`, return `prompts: []` when `you` is null (as Peec does), or have `PromptPerformanceSection` return the empty card when `data.you` is null. Test both providers.

**3. Profound mentions applied per runs row.**
- *Mechanism:* `youBy` holds one `you` row per (prompt_id, mapped model), set rather than summed (`:71`). `promptStats` loops over runs rows and adds that row's mentions for each (`:79-80`), while answers are summed per runs row. The code assumes runs has exactly one row per prompt × model. Its dimensions include `prompt` and `topic`, so a prompt edited or re-topiced inside the window plausibly comes back as two rows. Not seen live: the plan-time check found a prompt's executions of 174 = 3 × 58, consistent with one row per prompt × model, but it did not look for split rows.
- *Probe output* (runs split 30 + 28 executions, client 40 mentions at position 2):
  ```
  P3 stat: {"ChatGPT":{"mentions":80,"answers":58,"posSum":160,"posCount":80}} | visibility: 137.93103448275863
  ```
- *Fix:* sum answers from runs per (prompt_id, model) first, then attach mentions and position from `youBy` once. Have `youBy` sum `mentions_count` and mention-weight the position across raw model names that map to one model. Test both shapes.

**4. Two "you"s in one section.** *Fix:* resolve the client once in the section (the brand table's, as the matrix does) and pass it into `promptPerformanceRows`. That needs the fetcher's per-prompt stats keyed by brand, or a fetcher argument. Or settle it in the fetcher by resolving with the same ranking slice 2 uses. Low priority: it needs two brands with the same normalized name.

**5. `pageSize` untested.** *Fix:* one case in `fetch-all-rows.test.ts`: `fetchAllRows(body, pid, 50_000, 5_000)` with full pages asserts `limit: 5000` and offsets `0, 5000, …`.

**6. Unmapped Profound models (parked).** *Fix, when a second Profound client lands:* map its models, or show a muted line under section 04 naming the dropped models.

**7. v1 Winners/Losers partial set (deferred).** *Fix:* file it as the plan says. It goes away at the flip, so only fix it sooner if a v1 client asks about its Winners/Losers.

---

## §5 Follow-ups

Fixes are tracked separately. None are applied here.

| Bucket | Items | Note |
|---|---|---|
| **Blocks the ship** | none | The parts reach a client only through a staging override, and v1 output is unchanged (no golden updated). Nothing changes for any client when #588 merges to `dev`. |
| Correctness | **1**, 2 | Fix both before any production client is switched to the v2 layout. **1 is the highest value:** it happens with no misconfiguration whenever a Peec project adds a competitor, and it contradicts the brand table on the same page. 2 shows a client zeros that look real. |
| Needs a live call first | 3 | One read-only runs report over a window where an Avenue Z prompt was edited, or a check of whether Profound groups runs by `prompt` text, decides whether this is live. The fix is cheap either way. |
| Decide together | 4, 6 | 4: which fetch owns "you" for section 04. 6: map or show dropped Profound models (with the second Profound client). |
| Cleanup | 5, 7 | 5 is a one-case test. 7 is the plan's deferred v1 follow-up; file it. |

---

## §6 Build history

Paul's decisions and the controller rulings that shape this code, each with what it costs if wrong.

| Decision or ruling | Cost if wrong |
|---|---|
| Topic rows = the first subject tag (Paul), from one shared `peecPromptTopic`; an inferred Peec topic goes to Other in v2 only (v1 keeps its categories). | An Other row (none today: 0 inferred prompts for Renaissance). Switching to Peec's native `topic` later changes one function. |
| Prompt text visible to clients (Paul, 27 Nov). | Clients see their own tracked prompt wording, as v1 Winners/Losers already shows. |
| PDF prints the 12 biggest gains and losses (Paul, 27 Nov), not the first 25 rows of the screen order. | A PDF reader doesn't see prompts with no rank change. |
| Slice 3 fetchers follow slice 2's fail-closed tenant and `resolveYou` rules, not the plan's v1-copy text (`includes(yourBrand)`). | None. |
| Task 2 fixed the parked `www.<tld>` hole: `hostOf` strips a leading `www.` before the dot check. | None (`bareDomain` already stripped `www.` for ordinary domains). |
| `aeoMatrix` also goes through `BulkRanges` / `bulkRequest`, AEO Overview page only. | None. |
| Profound untopiced prompts and cells both go to Other, so the matrix row and the prompt's topic agree. | An extra matrix row (none today). |
| Matrix rows = every topic with answers; 0 (not missing) when a topic × model has answers but no client cell. | None, except finding 1's prior case. |
| Every cell divides by the topic's total answers (`topicAnswers`, from Profound runs / Peec `visibility_total`). | None; Peec figures unchanged. |
| Heatmap text white at ≤ 50%, near-black above (the brief's white-above-50 failed contrast on the dark theme). | Deviates from the brief's color rule. |
| The matrix's client = the brand table's; brands in the topic data but not in the table are appended by name; sideways scroll in every mode; table `aria-label`; the 50% boundary pinned. | Finding 4 (Prompt Performance not included). |
| Entered / dropped = Newly ranked / No longer ranked, counted as Gained / Lost. | Chips are no longer the pure sign of Rank Δ. |
| With every brand, the PDF prints 10 brand columns per table (topic column repeated), not a clipped scroller. | A taller PDF block. |
| Unmapped Profound models: warning only (finding 6). | A future client's extra model silently missing. |
| Topics fetchers' cache version bumped to `v2` (result shape changed). | None (staging only). |
| Slice 5 may hand-edit the slice 3 topic-matrix golden for its Matrix view group attribute (no `-u`). | None; protected goldens are v1. |
