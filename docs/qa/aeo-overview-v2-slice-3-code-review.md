# Code Review Record — `feat/aeo-v2-slice3-topics-prompts` (PR #588)

**Feature under review:** PR #588, `feat(aeo-v2): slice 3, 04 Topics & Prompts (topic matrix, Prompt Performance)`

**Diff range reviewed:** `b012c53c..3fc469c9` on `feat/aeo-v2-slice3-topics-prompts`: 13 commits plus two merges of slice 2 (`4aa0d2c5`, `3fc469c9`). Slice 3 branched from slice 2 at `17c15877`. `b012c53c` is slice 2's head (the second parent of `3fc469c9`), and the second parent of `4aa0d2c5` (`f496686a`) is its ancestor. So the net diff `git diff b012c53c 3fc469c9` (48 files, +3,416 / −54) is slice 3's own work. No unrelated code. Slice 2 itself is reviewed on #587.

**Fix range (after Thomas's review):** `3fc469c9..6b960b5b` on the same branch: one merge of slice 2 with `origin/dev` (`851c2fae`), seven fix commits, one merge of slice 2's round-2 fixes (`d5b5f972`) and one last fix (`6b960b5b`). Its net diff is large (221 files) because `origin/dev` with PR #534 comes in through slice 2; slice 3's own changes are the eight non-merge commits listed in §6.

**Round 2 range (after Thomas's second review):** `6b960b5b..b65c838c`: three merges of slice 2 (`c31020e7` brings `origin/dev` at `a4deef68` and the parser move for PR 606; `34de7eec` brings slice 2's round 2 fixes; `b65c838c` brings `origin/dev` at `49e135b8`) and one fix commit, `22071573` (§6, round 2).

**Round 3 range (after Thomas's third review):** `b65c838c..f1f30c07`: one merge of slice 2 carrying `origin/dev` at `dfd26d81` (`d41026e1`, reviewed), the fix for finding 14 (`6114e9cf`) and one merge of slice 2 carrying `origin/dev` at `9c5f2d2b` (`f1f30c07`) (§6, round 3).

**Round 4 range (after Thomas's fourth review):** `f1f30c07..f5e4db03`: the fix for finding 15 (`b0c7f916`), the snapshot whitespace (`62746581`) and the merge of slice 2's round 4 fix (`f5e4db03`) (§6, round 4).

**Design and plan:** `docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md` (sections 6 "04", 5.3, 7 and 10) and `docs/superpowers/plans/2026-11-25-aeo-overview-v2-slice-3-topics-prompts.md`.

**Reviewers:** Paul wrote this record. Thomas reviewed PR #588 and this record on GitHub on 2 Dec 2026, after it was first committed; his corrections are folded in below (findings 8–10, the corrected §1 matrix columns, default sort and PDF layout, finding 2 ranked blocking, and §5). Every finding fixed in this round is in §6. He reviewed both again on 3 Dec 2026 at `6b960b5b`; that round adds findings 11–13, the PR 606 interaction and corrections to three §6 lines. He reviewed both a third time on 3 Dec 2026 at `d41026e1`; that round adds finding 14 (§6, round 3). He reviewed both a fourth time on 3 Dec 2026 at `f1f30c07`; that round adds finding 15, a remainder of finding 14 recorded on its own, and the snapshot whitespace (§6, round 4).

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

Slice 3 adds section **04 · Topics & Prompts** to the v2 AEO Overview as two new part ids. On screen, `topic-matrix@1` sits directly above `prompt-performance@1`, which replaces Biggest Winners / Losers. Both parts call one React-`cache`d loader, `getTopicsPromptsV2(provider, clientSlug, dateRange, compareMode)`, so one render fetches once. The loader sends the call to a cached fetcher per provider (`cached(…, { version: 'v2', healthCritical: false })`; v2 because the result gained `topicAnswers`; `v3` since `e57b3c67`, when it gained `brands`). The fetchers keep counts **per model**, so each part applies the page's model filter itself by summing only the selected models. Neither part shows a "filter not applied" note.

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
- At `3fc469c9`, with no client resolved every prompt was still built from runs at 0 mentions (finding 2). Since `4d4b526b` the builder returns no prompts when `you` is null, as Peec does; since `ab779a31` the runs rows of one prompt × model are summed first and the client's rows added once (finding 3).
- **Rank** inputs: `posSum = average_position × mentions_count`, `posCount = mentions_count`, counted only when `average_position` is a finite number.
- **Model** = `profoundModel`: `ChatGPT`, `Google AI Overviews` → Google (kept apart from Gemini, unlike v1's `normalizeModel`), `Google Gemini`/`Gemini` → Gemini; anything else is dropped with one warning per fetch.
- A null topic goes under **Other**. A prompt's prior is `null` when it has no prior runs row.

### The formulas (`components/report-sections/peec-ai/v2/topics.ts`)

| Figure | Formula | No data |
|---|---|---|
| Matrix cell (Competitors) | brand's mentions summed over the selected models ÷ the topic's answers summed over the same models × 100 | `–`, no fill, when the topic has no answers on the selection; **0.0%** when it has answers and the brand no mention |
| Matrix cell (Platforms) | the client's mentions on that model ÷ the topic's answers on that model × 100 | same rule, per model |
| Matrix hover Δ | current value − prior value, in pts, `"+x.x pts vs previous period"` (`compareSuffix`) | "No comparison data" when either value is null; since `47d52ed6` also for a brand with no cell anywhere in the comparison window (finding 1) |
| Prompt Visibility | client mentions ÷ answers × 100, over the selected models | a prompt with no answers on the selection is dropped |
| Rank | `posSum ÷ posCount` over the selected models (a mention-weighted average position, not a mean of per-model ranks); one decimal | `–` when the client was never ranked |
| Rank Δ | prior rank − current rank, in places (+ = moved up), rounded half away from zero | `New` when the prompt had no answers in the comparison window on the selected models; `Newly ranked` / `No longer ranked` when it had answers in both windows and the client was ranked in only one |
| Visibility Δ | current − prior, in pts | `–` when there is no prior |

- **Rows of the matrix:** every topic with answers on the selection (not only topics where the client appears), sorted by the client's value high → low, then by name.
- **Columns:** the client first (outlined), then competitors in the brand table's visibility order (`getVisibilityV2().brands`, slice 2), then any brand the topic data has that the table lacks, by name. Competitors mode shows the client plus 7; **Show all brands** shows every brand that has at least one cell, scrolling sideways. At `3fc469c9` columns came from cells only, so a tracked brand with no cell (never mentioned, or not on the filtered models) got no column even under Show all brands (finding 9, Thomas). Since `e57b3c67` every tracked brand (Peec roster, Profound assets) gets a column, 0.0% on a topic with answers. Dot colors come from `brandColors` (slice 2).
- **Heatmap:** cyan fill from 8% opacity at 0 to 80% at 100; text turns near-black above 50% for contrast (a ruling, §7).
- **Chips** (Prompt Performance, deltas on, screen only): All / Gained / Lost / No change, from `promptChange`. Gained and Lost include Newly ranked and No longer ranked; New and never-ranked rows show under All only. Default sort is Rank Δ descending (Newly ranked above every gain, No longer ranked below every loss, New and no data last in both directions); 25 rows, then "See all". At `3fc469c9` that default applied on first mount only: loaded with deltas off and then switched on, the table stayed sorted by Rank (finding 10, Thomas). Since `c7c4c74e` the table remounts when Show deltas flips, so the default follows (and a column filter or "See all" resets with it).

### Page-wide rules applied here

- **The client brand.** `resolveYou` (slice 2): the client's configured brand name (`peecYourBrand`, also used for Profound) matched exactly, ignoring case and outer whitespace, never a substring. The provider's own flag decides only when no name is configured, and breaks a tie between exact matches. Among several, the best-ranked wins. No env fallback: a client with no Peec project or Profound category throws, and the part shows its error card. The matrix takes the **brand table's** client, so chart, table and matrix agree (Prompt Performance does not; finding 4). At `3fc469c9` that was the brand table row marked `isYou`, so a client with no row in the selected window lost its column; since `6b960b5b` it is section 02's resolved `VisibilityV2.you` (roster and configured name, independent of the window), falling back to the topic fetcher's.
- **Comparison window.** `fetchCompareMode(ctx.compare)`: Same period last year fetches last year's dates (`deriveCompareRange`); Previous period and No comparison fetch the previous period. No comparison hides every delta. The cache key is `(clientSlug, dateRange, compareMode)`.
- **Show deltas off.** No hover deltas in the matrix. Prompt Performance has no Rank Δ or Δ columns and no chips, and sorts by Rank ascending (never-ranked last).
- **URL and PDF state.** The matrix mode is `?aeoMatrix=` (`platforms` or `all`; the default Competitors removes the param; anything else, including `PLATFORMS`, reads as the default). Writing it keeps every other param. The single PDF (`serverExport` body) and the bulk export (AEO Overview page only) carry it; `parseExportRequest` rejects any other value; the export page's matrix reads it back from its URL.
- **PDF layout.**
  - The matrix prints the current mode with a line naming it (`Competitors · top 8 brands`, `All brands`, `Platforms`). With every brand it prints tables of 10 brand columns, each its own unbreakable block, the topic column repeated.
  - Prompt Performance with deltas prints two tables, **the 12 biggest gains and the 12 biggest losses** (Paul), ordered by the same Rank Δ accessor the screen sorts by. With deltas off it prints the first 25 rows by Rank. The screen table is unchanged.
  - Missing case at `3fc469c9` (finding 8, Thomas): when every prompt is New or unchanged, neither list has a row, so the PDF printed **no prompts** ("No prompts gained rank this period." and "No prompts lost rank this period.") while the screen showed them. That is the normal case for a new client, or Same period last year without a year of history. Since `84c73673` the PDF then prints the first 25 rows by Rank (unranked last), with a `25 of N prompts` line when cut, and a movers heading reads `Biggest gains: 12 of N` when its list is cut.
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

**(c) `make check` at `3fc469c9`:** exit 0. Typecheck clean, **537 test files / 6,971 tests**, `check:rsc` passed, `next build` succeeded. For this record the eight slice 3 test files were re-run at the head: 8 files / 115 tests passed. Thomas's own run at `3fc469c9` matched (537 files / 6,971 tests). The run at the fixed head is in §6.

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

**(e) This review's own probes.** A throwaway `tsx` script in the session scratchpad, run against the feature worktree's pure builders (`buildPeecTopicsPrompts`, `buildPeecBrandRows`, `buildProfoundTopicsPrompts`, `topicMatrix`, `promptPerformanceRows`) with a dummy `DATABASE_URL` and `CACHE_DISABLE=1`. No network, no database, nothing written in the worktree. The output is quoted under findings 1–3 in §4. Planting finding 5's bug to prove it was not run (the edit to the feature worktree was declined), so finding 5 rests on reading the tests. It was planted during the fix round instead (§6, `26176ebd`).

**(f) Thomas's review (2 Dec 2026, at `3fc469c9`).** `tsc --noEmit` and `check:rsc` passed, vitest 537 files / 6,971 tests passed, `next build` passed at the PR #589 head (which contains this one), gitleaks over `b012c53c..3fc469c9` found no leaks. He reproduced findings 1, 2, 3, 8, 9 and 10 with temporary tests on the code (not committed). Not verified by him: live Peec or Profound responses, this record's live figures and planted-bug tables, a real browser or PDF render, and staging.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 11 | ● **Major** | CONFIRMED | `components/report-sections/peec-ai/v2/topics-section.tsx:47`, `v2/topics.ts:92` (at `6b960b5b`) | **New in `6b960b5b`: an unmeasured Peec client prints as 0.0%.** Built with the real Peec builder, the client has rows in the comparison window and none in the selected one. Because `v.you` now resolves it anyway, the matrix shows the client at **0.0% with "-22.0 pts vs previous period"**, while Prompt Performance on the same page says "No prompt data for this period" and the brand table omits the client. Before `6b960b5b` the matrix showed its empty card. Whether Peec returns a zero row for a measured but unmentioned brand is not verified. (Thomas, round 2) |
| 12 | ○ Small | CONFIRMED | `components/report-sections/peec-ai/v2/topics.ts:92` (at `6b960b5b`) | Same root. A Peec roster brand with no row anywhere in the selected window reads 0.0% on every topic (reproduced with a third roster brand), while the brand table omits it. The prior side already treats "no cell" as unknown (finding 1). (Thomas, round 2) |
| 13 | ● | CONFIRMED | `lib/profound/topics-prompts-v2.test.ts:3`; `lib/profound/report-rows.ts:1` | **Import cycle with PR 606**, the same as slice 2's finding 16 (#587 record). PR 606 makes `client.ts` import the parser from `report-rows.ts`, which imports `./client`. Each is green alone and the merge has no text conflict, but with both in, the `./client` mock here no longer reaches the paging code: 16 `lib/profound` and `profound-ai` tests fail with PR 606 + this PR, 3 of them here. The other 2 are `overview-has-prior.test.ts` (slice 2's finding 17), whose fixture carries no `info.query`. (Thomas, round 2) |
| 14 | ● P2 | CONFIRMED | `components/report-sections/peec-ai/v2/topics.ts:87` (at `d41026e1`) | **The measurement set ignores the model filter.** Round 2's "measured" was judged over every model in the window. A Peec brand measured on Gemini this period and at 20% on ChatGPT in the comparison period shows **0.0% and a 20-point drop** when filtered to ChatGPT, in the brand view and in the Platforms view, although it has no current ChatGPT cell. (Thomas, round 3) |
| 15 | ● P2 | CONFIRMED (vendor trigger unverified) | `components/report-sections/peec-ai/v2/topics.ts:62` (at `f1f30c07`) | **A zero-answer row still marks a model measured.** Separate from finding 14's fix: `6114e9cf` scoped measurement to the model, but a 0/0 client row on one topic still marked the client measured on that model for the whole window. Through the Peec builder, a ChatGPT row with zero answers on topic A, ten competitor answers on topic B and a 20% client prior on B gave **0.0% and −20 pts** on B, in the brand view and in Platforms (one set feeds both). Whether Peec emits 0/0 rows at all is not verified. (Thomas, round 4) |
| 1 | ● | CONFIRMED | `components/report-sections/peec-ai/v2/topics.ts:54`, `:86` | A Peec brand with **no row at all** in the comparison window (a competitor tracked only from this period) reads prior **0**, so its matrix hover shows its whole value as a gain (`+40.0 pts`). The brand table on the same page shows `–` for the same brand (`lib/peec/visibility-v2.ts:52`). Thomas reproduced it (`topics.ts:86`, +12.9 pts in his run). |
| 2 | ● **Blocker** | CONFIRMED | `lib/profound/topics-prompts-v2.ts:155`, `:78-89`, `:116`; `components/report-sections/peec-ai/v2/topics-section.tsx:90-91` | Profound, client brand not resolved (configured name matches no tracked asset): the matrix shows its empty card, but Prompt Performance lists **every prompt at 0.0% visibility with a 0.0 pts Δ**, figures that look real. Peec in the same case shows the empty card. Thomas reproduced it (`AvenueZ` configured, asset `Avenue Z`: `best seo?` at 0.0%, prior 0, Δ 0) and ranks it blocking: a client would read it as being absent from every prompt. |
| 3 | ● | PLAUSIBLE | `lib/profound/topics-prompts-v2.ts:71`, `:79-80`, `:88` | Profound adds the client's mentions for a prompt × model to **every** runs row of that prompt × model. If the runs report splits one prompt × model into two rows (the prompt text or topic changed inside the window), mentions are counted twice: visibility 137.9% in the probe, and in Thomas's run. A second raw model name mapping to the same model (e.g. `Gemini` beside `Google Gemini`) overwrites `youBy` instead of summing. Whether Profound returns two such rows is not verified (Thomas). |
| 4 | ○ | PLAUSIBLE | `components/report-sections/peec-ai/v2/topics-section.tsx:46`, `:89-90` | The matrix uses the brand table's client (`getVisibilityV2`), Prompt Performance the topics fetcher's own (`data.you`). The two resolve with the same rule but rank over different rows, so they differ only when several brands match the configured name. Then the two cards in one section describe different brands. (The matrix side moved to section 02's window-independent client in `6b960b5b`; §6.) |
| 5 | ○ | CONFIRMED | `lib/peec/client.ts:367`; `lib/peec/fetch-all-rows.test.ts:34` | Test gap: no test runs the real paging loop with a `pageSize`. The only real-loop test asserts the 500 default, and the topics fetcher test mocks `fetchAllRows`. Ignoring `pageSize` (back to 500) passes every test and turns Renaissance's 2 calls per window into 18. |
| 6 | ○ | CONFIRMED | `lib/profound/topics-prompts-v2.ts:96-100` | **Parked (ruling):** an unmapped Profound model is dropped with a warning only. Avenue Z's three models all map; a future client's extra model would be missing on screen without a note. |
| 7 | ○ | CONFIRMED | `lib/peec/client.ts:502`, `:522` | **Deferred (plan follow-up, outside this diff):** v1 Winners/Losers still builds from one 5,000-row page (223 of Renaissance's 300 cells). Slice 3 hides it on v2 layouts; v1 layouts keep the partial lists until the flip. |
| 8 | ● | CONFIRMED | `components/report-sections/peec-ai/v2/prompt-performance-table.tsx:70` | In the PDF with deltas on, only prompts that gained or lost rank print. When every prompt is New or unchanged, the PDF has **no prompt rows**, only "No prompts gained rank this period." and "No prompts lost rank this period.", while the screen shows 25. Every row New is the normal case for a new client, or Same period last year without a year of history (spec 10). Reproduced with 30 New rows. (Thomas) |
| 9 | ● | CONFIRMED | `components/report-sections/peec-ai/v2/topics.ts:77` | Matrix brand columns come from cells only. A tracked brand with no cell (never mentioned, or not on the filtered model) gets no column, even under **Show all brands**, which spec 6 says expands to every tracked brand. Reproduced with a third asset that has no rows. (Thomas) |
| 10 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/prompt-performance-table.tsx:159` | `defaultSortKey` applies on first mount only. Rendered with deltas off and then switched on, Prompt Performance stays sorted by Rank (the loser first); a fresh load with deltas on puts the gainer first. (Thomas) |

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
- *Thomas (PR #588):* reproduced with `AvenueZ` configured for the asset `Avenue Z`: `best seo?` shows 0.0% visibility with prior 0 and Δ 0, `new one` shows 0.0%. Ranked **blocking**, overriding this record's first call: a client would read it as being absent from every prompt.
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

**8. The PDF can print no prompts (Thomas).**
- *Mechanism:* in export mode with deltas on, `movers` is true and the card prints only `byDelta('gained')` and `byDelta('lost')`, each filtered by `promptChange`. New rows and rows with no rank change belong to neither list, so a period where every prompt is New or unchanged prints two empty lines and no table. Thomas rendered 30 New rows: 0 rows in the PDF, 25 on screen.
- *Fix (his suggestion):* when neither list has a row, fall back to the first rows by Rank, and say "12 of N" when a list is cut.

**9. Show all brands leaves out tracked brands with no cells (Thomas).**
- *Mechanism:* `topicMatrix` builds its brand set from `you` plus the brands of `data.cells` on the selected models. The fetchers do not return the tracked roster, so a brand never mentioned (or mentioned only on an unselected model) has no cell and no column. Spec 6: Show all brands expands to every tracked brand.
- *Fix:* return every tracked brand from both fetchers (Peec roster, Profound assets) and seed the matrix's brand set with them, so each gets a 0 cell on every topic with answers.

**10. Default sort sticks after loading with deltas off (Thomas, nit).**
- *Mechanism:* `SortableTable` reads `defaultSortKey` / `defaultSortDir` into state on mount. Flipping Show deltas changes the props but not the state, so the table keeps sorting by Rank ascending after deltas come on.
- *Fix:* remount the table when Show deltas changes (a `key`), or sync the sort state to the default when it changes.

---

## §5 Follow-ups

Fixes are tracked separately. None are applied in this document; the fixes on #588 are in §6.

| Bucket | Items | Note |
|---|---|---|
| **Blocks the ship** | **2, 11, 13** | 2: Thomas's call, fixed on #588 in `4d4b526b` (§6). 11: a number that looks measured for a client that was not, fixed in `22071573` (§6, round 2). 13: this PR and PR 606 turn `dev` red together; fixed through slice 2 (`d9574297`), with `overview-has-prior.test.ts` fixed on #587 in `43287638` (round 3), now that PR 606 is in `dev`. |
| Correctness | **1**, 8, 9, 12, 14 | Fixed on #588 (§6; 12 in round 2). **1 is the highest value:** it happens with no misconfiguration whenever a Peec project adds a competitor, and it contradicts the brand table on the same page. 8 is the normal case for a new client's PDF. 14 is fixed in `6114e9cf` (§6, round 3), 15 in `b0c7f916` (§6, round 4). |
| Needs a live call first | 3 | Fixed on #588 in `ab779a31` either way (§6). Whether Profound really returns two runs rows for one prompt × model is still not verified. |
| Decide together | 4, 6 | 4: the matrix side is fixed in `6b960b5b`; which fetch owns "you" for Prompt Performance is still open. 6: map or show dropped Profound models (with the second Profound client). |
| Cleanup | 5, 7, 10 | 5 and 10 fixed on #588 (§6). 7 is the plan's deferred v1 follow-up; file it. |

**Blocks the ship:** findings 2, 11 and 13 (11 and 13 from Thomas's round 2; see §6, round 2, and "PR 606" below). Finding 2: at `3fc469c9` a Profound client whose configured name matches no asset sees a table of 0.0% prompts that read as real results. (The earlier conclusion here, "nothing blocks" because the parts reach a client only through a staging override, was wrong as a ranking; corrected after Thomas's review. The staging-only rollout still means nothing changes for a production client when #588 merges to `dev`.) Fixed in `4d4b526b`.

**PR 606.** Each is green alone, GitHub shows both as mergeable, and the merge has no text conflict, so nothing warns before `dev` goes red. Agreed with Track C: the pure parser lives in `lib/profound/rows.ts`, which imports nothing, byte-identical on both branches; `report-rows.ts` re-exports it. That comes in from slice 2 (`d9574297`, merged here in `c31020e7`). `overview-has-prior.test.ts` is fixed by whichever of PR 606 and this stack lands second.

---

## §6 Resolution on #588

Fix range `3fc469c9..6b960b5b` on `feat/aeo-v2-slice3-topics-prompts`. Slice 2 with `origin/dev` was merged in first (`851c2fae`, a merge, not a rebase, so the SHAs above still resolve). Each of the seven fix commits from `4d4b526b` to `26176ebd` has a test that failed before it and passes after (for the test-only `26176ebd`, failed against a planted bug).

| Finding | Commit | Change |
|---|---|---|
| merge | `851c2fae` | Merges slice 2 at `55b0427a`, which had merged `origin/dev` with PR #534 (`1b8e6e93`) and resolved the five files Thomas named (both report pages, `lib/export/bulk.ts`, `bulk.test.ts`, `lib/export/request.ts`). Here four of them conflicted again (both report pages, `bulk.ts`, `bulk.test.ts`), resolved keeping both sides: slice 3's `aeoMatrix` beside PR #534's Technical Audit `snapshot`, in the search params, the single export body and the bulk one. |
| 2 (Thomas: blocking) | `4d4b526b` | `buildProfoundTopicsPrompts` returns `prompts: []` when `you` is null; topic totals and cells still come back, so the matrix keeps its own empty card and Prompt Performance shows "No prompt data for this period." A Peec test pins Peec's existing behaviour in the same case. |
| 3 | `ab779a31` | `promptStats` sums the runs rows of one prompt × model first, then adds the client's rows once (30 + 28 answers, 40 mentions: 69.0%, was 137.9%). Two raw model names that map to one model (`Gemini`, `Google Gemini`) now sum instead of the last one winning. A client row with no runs row is still ignored. |
| 9 | `e57b3c67` | `TopicsPromptsV2.brands` (Peec roster names, Profound asset names). `topicMatrix` seeds its brand set with them, so every tracked brand gets a 0 cell on each topic with answers and a column after the brand table's ranked brands, by name. Both fetchers' cache version `v2` → `v3`. |
| 1 | `47d52ed6` | A brand with no cell anywhere in the comparison window (any model) has prior `null`, so its hover reads "No comparison data", as the brand table shows a dash. A brand with prior cells elsewhere keeps prior 0 on a topic it was not mentioned on. Applied to the client's Platforms cells too. Applied to **both** providers, not Peec only as §4 suggested (see Still open). The test that pinned the old behaviour (`cellsPrior: []` → client Δ 30) now expects `null`. |
| 8 | `84c73673` | In the PDF with deltas, when neither list has a row, the card prints the first 25 rows by Rank (unranked last) with a `25 of N prompts` line when cut. A movers heading reads `Biggest gains: 12 of N` / `Biggest losses: 12 of N` only when its list is cut. The empty lines still print when one list alone is empty. |
| 10 | `c7c4c74e` | The screen `SortableTable` gets `key={showDeltas ? 'deltas' : 'no-deltas'}`, so it remounts and the default sort follows Show deltas. |
| 5 | `26176ebd` | Two cases in `lib/peec/fetch-all-rows.test.ts` run the real paging loop: `pageSize` is sent as `limit` and the offset advances by it; 8,700 rows (Renaissance per window) read in 2 pages of 5,000. Planting `const limit = 500` in `lib/peec/client.ts` fails both; the file was restored with `git checkout`. Test only. |
| merge | `d5b5f972` | Merges slice 2's round-2 fixes for Thomas's PR #587 review (`b2e46296`..`93a3b34b`). One conflict, `v2/visibility-v2-section.tsx`, resolved to slice 2's version with slice 3's `Map`-based `brandColors`. |
| 4 (matrix side) | `6b960b5b` | `TopicMatrixSection` takes the client from `VisibilityV2.you` (section 02's client, resolved from the roster and the configured name, independent of the selected window; slice 2's PR #587 fix), falling back to the topic fetcher's. At `3fc469c9` it took the brand table row marked `isYou`, so a client with no row in the selected window lost its column and colour. Test: `topic-matrix.golden.test.tsx`, the client column stays `Acme Corp` with its colour when it has no brand table row. **Only half of it (Thomas, round 2):** keeping the column also printed a Peec client with no row in the selected window at 0.0% with a change against the prior (-22.0 pts in his run); that is finding 11, fixed in `22071573`. |

No snapshot changed (`topic-matrix@1` and `prompt-performance@1` pass without `-u`); the golden fixtures gained `brands` with the same three brands as their cells. No v1 code touched.

**Verification at `6b960b5b`:** `make check` exits 0 (typecheck, 581 files / 7524 tests, check:rsc, `next build`), run in a real checkout on 2 Dec 2026.

**Still open, not fixed:**
- Finding 4, Prompt Performance side: it still takes the topic fetcher's `data.you`, which ranks over its own rows, so with several brands matching the configured name the two cards can still name different clients. Decide which fetch owns "you" for section 04. **Out of date since `6b960b5b` (Thomas, round 2):** the two cards also differed when the topic fetcher resolves nobody and section 02 does: the matrix showed 0.0% while Prompt Performance said "No prompt data for this period". Since `22071573` the matrix shows dashes in that case on Peec, so neither card prints a number; they still say it differently (dashes in a column against an empty-state line).
- Finding 3: whether Profound actually returns two runs rows for one prompt × model is not verified; the fix holds either way.
- Finding 1 on Profound: Profound omits zero-mention cells, so a Profound competitor never mentioned in the whole comparison window now reads "No comparison data" instead of a rise from 0. It matches the brand table's dash but hides a real 0 → X rise.
- Finding 6 (parked) and finding 7 (deferred v1 follow-up) as in §5.
- The no-deltas PDF still cuts at 25 with `SortableTable`'s own `Showing 25 of N` line, worded differently from the new `25 of N prompts`.
- Side effects to know: Competitors mode (client plus 7) can now show a tracked brand at 0.0% when fewer than 7 competitors have cells (spec 6 expects it); flipping Show deltas also resets a column filter or "See all" on the screen table. **Missing at `6b960b5b` (Thomas, round 2):** a Peec roster brand with no row at all in the window showed 0.0% on every topic, not only brands beyond the 7 shown. That is finding 12; since `22071573` it is a dash on Peec. On Profound a tracked asset with no row still reads 0.0% (Profound omits an asset it did not mention).
- Merging (Thomas): the five slice branches conflict with each other, mostly in `v2/sections.ts`, `sections.test.ts` and `parts/registry.ts`, so each one that lands after the first needs a hand merge and a fresh run. Not verified here: a merged tree with slice 5, live Peec or Profound responses, a real PDF render.

### Round 2 (Thomas, 3 Dec 2026)

Round 2 range `6b960b5b..b65c838c`.

| Finding | Commit | Change |
|---|---|---|
| merge | `c31020e7` | Slice 2 with `origin/dev` at `a4deef68` and the parser move for PR 606 (`d9574297`). Clean. |
| 13 | `d9574297` (slice 2) | `profoundRows` lives in `lib/profound/rows.ts`, which imports nothing; byte-identical with PR 606. Nothing changes in this slice's files: `lib/profound/topics-prompts-v2.ts` already imports from `./report-rows`, which re-exports it. `overview-has-prior.test.ts` is left to whichever of PR 606 and this stack lands second. |
| 11, 12 | `22071573` | `TopicsPromptsV2` gains a required `missingBrand: 'unmeasured' \| 'zero'`: Peec sets `'unmeasured'`, Profound `'zero'`. On Peec, a brand with no cell anywhere in the selected window (any model), the client included, has value `null`, so its delta is `null` too and the cell prints `–` with no title, in the brand view and the client's Platforms cells. A brand with cells elsewhere in the window keeps 0 on a topic it was not mentioned on, as the prior side does (finding 1). Profound is unchanged. A resolved client with no cell keeps its column (dashes), not the empty card, so the measured competitors stay visible. Both fetchers' cache version `v3` → `v4` (shape change). Thomas's case is the test (`topic-matrix.golden.test.tsx`, built with the real Peec builder: `–`, no "-22.0 pts", Rival 40.0%, and Profound still 0.0%). The round 1 test that expected a tracked Peec brand with no cells at 0.0% now expects a dash. |
| merge | `34de7eec` | Slice 2's round 2 fixes (finding 15 on the #587 record, the `rows.ts` import test). Clean. |
| merge | `b65c838c` | Slice 2 with `origin/dev` at `49e135b8` (the 30 s timeout for the flaky `lib/technical-audit/store.test.ts` test). Clean. |

No snapshot changed. No v1 code touched.

**Verification at `b65c838c`:** `make check` exits 0 (typecheck, 588 files / 7661 tests, check:rsc, `next build`), run in a real checkout on 3 Dec 2026.

**Still open after round 2:**
- "Not measured" is judged over the whole window on every model, like the prior side. Under a model filter, a Peec brand with cells only on models not selected still reads 0 on the selected ones, not a dash.
- Not verified live: whether Peec returns a zero row for a brand it measured but never mentioned. If it leaves those rows out, a true 0% would show as a dash.
- The `v3` → `v4` bump makes every client refetch section 04 on first view after deploy.
- Not verified: the PR 606 + this PR combination after the move (Track C is re-running it), a real browser or PDF render, and staging.

### Round 3 (Thomas, 3 Dec 2026)

Round 3 range `b65c838c..f1f30c07`. Thomas reviewed `d41026e1`, the merge of slice 2 carrying `origin/dev` at `dfd26d81` (slice 4, PR 582), whose conflicts in `parts/registry.ts` and `v2/sections.ts` kept both sides.

| Finding | Commit | Change |
|---|---|---|
| 14 | `6114e9cf` | On Peec, measurement is tracked per brand and model. In the brand view a brand counts as measured only with a cell on a selected model; in the Platforms view each cell is judged on its own model. The comparison window follows the same scope, so a change shows only when both windows were measured on the models in view. Profound is unchanged: it zero-fills the selected window. Pure post-cache transform (`topicMatrix`), so the section 04 caches stay at `v4`. Thomas's case is the test (four new tests in `topics.test.ts`; the three Peec ones were red before the fix, the fourth pins Profound's 0 and its -20 change). One round 2 Platforms test now gives the client a Gemini cell on another topic, so it still checks "measured on the model, not mentioned on this topic, reads 0". |
| merge | `f1f30c07` | Slice 2's round 3 fixes and `origin/dev` at `9c5f2d2b` (PRs 606, 607, 609, 617). Clean. |

No snapshot changed. No v1 code touched.

**Verification at `f1f30c07`:** `make check` exits 0 (typecheck, 596 files / 7819 tests, check:rsc, `next build`), run in a real checkout on 3 Dec 2026, with PR 606 in the tree.

**Still open after round 3:**
- A decision for Thomas: Profound's comparison window still counts a brand measured on any model, so under a filter a Profound brand whose earlier cells are all on another model gets a prior of 0 and shows a change. Left as is because Profound reads a missing cell as 0 (its zero-fill rule); scoping it is a one-token change in `priorOf`.
- Not verified live: whether Peec returns a zero row for a brand it measured but never mentioned. If it leaves those rows out, a true 0% would show as a dash.
- Not verified: a real browser or PDF render, and staging.

### Round 4 (Thomas, 3 Dec 2026)

Round 4 range `f1f30c07..f5e4db03`. `origin/dev` had not moved (`9c5f2d2b`).

| Finding | Commit | Change |
|---|---|---|
| 15 | `b0c7f916` | `measuredModels` adds a brand/model only from a cell with `answers > 0`, in both windows. A 0/0 row measures nothing; a row with answers and no mention is still a genuine 0%. Thomas's case is the test, filtered and unfiltered, both views (red before); a second test pins the genuine 0% with its −20 change. A Profound 0/0 prior row now reads as no prior rather than a 0 prior (hides a change, never invents one); Profound's selected window still zero-fills. Post-cache transform, so section 04 stays at cache `v4`. |
| whitespace | `62746581` | The Prompt Performance chips rendered `{label} <span>{count}</span>`, a separate `" "` text node the golden snapshot printed as four lines of trailing whitespace (`git diff --check`). The space now sits inside the count's own text node, so the chips still read "All 5" (tests and screen readers). Only this slice's own golden, new in this slice, was regenerated: four whitespace-only lines go and the count lines gain the leading space. |
| merge | `f5e4db03` | Slice 2's round 4 fix (`85e80b91`). Clean. |

No v1 code touched. No golden that exists on `dev` changed.

**Verification at `f5e4db03`:** typecheck, check:rsc and `next build` pass, and 596 files / 7822 tests pass, run in a real checkout on 3 Dec 2026. In the `make check` run, four pglite files this branch does not touch (`tech-audit`, `paid-sentiment` store and worker, `social-listening` boxes) timed out in their 10 s `beforeAll` at a load average of 177; re-run alone they passed (4 files / 44 tests), and check:rsc and the build were then run on their own. `git diff --check` against `dev` is clean.

**Still open after round 4:**
- Not verified live: whether Peec emits 0/0 rows (finding 15), and whether it returns a zero row for a brand it measured but never mentioned.
- The Profound prior scope (round 3) stays as it is unless Thomas asks otherwise.
- Not verified: a real browser or PDF render, and staging. Thomas reviews the combined heads on Track C's integration branch next.

---

## §7 Build history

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
