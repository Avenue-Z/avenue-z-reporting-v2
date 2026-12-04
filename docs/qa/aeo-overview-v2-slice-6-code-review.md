# Code Review Record — `feat/aeo-v2-slice6-kpis` (PR #583)

**Feature under review:** PR #583, `feat(aeo-v2): slice 6, 01 · Snapshot KPIs (catalog, tiles, staff-only editor)`

**Diff range reviewed:** `f8976c1b..905ac6e6`, the PR's diff against `dev`. That is:
- 12 feature commits (`42674a4f..72d012f4`), built on the slice 1 head `143a57e0` plus the plan commit `f46accdd`;
- `50389d77`, a merge of `dev` after #532 landed (a merge, not a rebase, so every SHA here still resolves);
- `905ac6e6`, one test time limit.

38 files. No unrelated code.

**Design and plan:** spec `docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md` (sections 5.3, 5.4, 6 "01 · Snapshot KPIs", 7, 10). Plan `docs/superpowers/plans/2026-11-25-aeo-overview-v2-slice-6-kpis.md`, which is in this diff.

**Reviewers:** Paul and Thomas, on GitHub. The first version of this record was written before their review, from the build's own task reviews and the whole-branch review. Thomas reviewed PR #583 (at `dbb37f5c`, `f8976c1b..dbb37f5c`) and this record on 2 Dec 2026; his corrections are folded in below (finding 7 and the §1 model-filter line, corrected; findings 13–17 new) and §6 lists the fixes.

**This document changes no code.**

| Area | Files |
|---|---|
| KPI contract and storage | `lib/report-sections/aeo-kpis.ts` (ids, max 5, strict and tolerant parse), `lib/report-sections/types.ts` (`SectionOverride.kpis`), `lib/report-sections/mutations.ts` (`mergePreservingSharedParts`; `applyAeoKpis` was removed in `209a2389`, when the save became one `jsonb_set`) |
| Save path | `app/actions/aeo-kpis.ts` (new, staff-only `setAeoKpis`), `app/actions/report-sections.ts` (`saveReportSectionConfig` refuses `kpis`) |
| Data | `lib/ga4/ai-kpis.ts` (AI-source filter, totals, lead events), `lib/profound/sentiment-kpi.ts` (Profound v2 sentiment) |
| Tiles and editor | `components/report-sections/peec-ai/v2/` (`kpi-catalog.ts`, `kpi-values.ts`, `kpi-tile.tsx`, `kpi-editor.tsx`), `parts/kpi-cards.v2.tsx`, `parts/registry.ts`, `parts/export-layout.ts`, `v2/sections.ts` (`'kpi-cards@2': '01'`) |
| Wiring | `components/report-sections/peec-ai/index.tsx`, `ctx.ts`, `parts/__fixtures__/peec-ctx.ts`, `v2/delta.ts` (`deltaTone`'s `unit` now required) |
| Docs | `MAINTAINING.md` (section 01 staging recipe), the plan |
| Tests | 9 new test files; `report-sections.test.ts`, `report-compare.test.tsx`, `delta.test.ts`, `sections.test.ts`, `compare.test.ts` extended. One new snapshot, `kpi-cards.v2.golden.test.tsx.snap`; no existing snapshot changed. |

---

## §1 How it works

Slice 6 adds section 01 of the v2 Overview: a strip of up to five KPI tiles, chosen per client from a catalog of 9, with a staff-only **Edit KPIs** panel. Like every v2 part it reaches a client only through config. A client gets it when its `report_section_config['peec-ai']` pins `versions: { "kpi-cards": 2 }`, which happens on staging only until the account lead approves. **No production client sees it when this merges.** A v1 client's render, fetch calls and cache keys are unchanged.

**1. Which KPIs a client sees.**

- **Storage.** The choice is stored as `report_section_config['peec-ai'].kpis`, a list of KPI ids.
  - If the field is absent, the client sees the default five: AI visibility, AI share of voice, Used as a source %, AI search sessions, AI search leads. Any whose source isn't connected is skipped.
  - `[]` means staff chose none. Staff then see an empty state, and clients see no section 01 and no nav entry.
- **Who can write it.** Only `setAeoKpis` (`app/actions/aeo-kpis.ts`) writes the field, and only for `INTERNAL_ADMIN` and `INTERNAL_ANALYST` (`isInternalStaff`, `:22`).
  - It validates strictly: an array of known ids, no duplicates, at most 5, stored in catalog order.
  - It writes only that client's row, then refreshes the `db` cache tag.
- **Protection from other writers.**
  - `saveReportSectionConfig`, which a `CLIENT_ADMIN` can call for their own client, refuses any payload with a `kpis` key, including `[]` (`report-sections.ts:84`).
  - `mergePreservingSharedParts` always keeps the stored `kpis` (and `clientVisible`) and never takes either from the payload.
  - Every other writer (`pinVersion`, freeze, unfreeze, `setClientVisible`) spreads the previous override, so none of them can drop it.
- **Reading back.** The stored value is read back tolerantly (`readSavedKpis`): a non-array means defaults (with one warning naming the slug), unknown ids are dropped, and the list is capped at 5.
- **The editor.** It renders only for `audience === 'internal'`. Only the staff dashboard page passes that; the portal and the PDF export pass `client`, and the editor also returns null in export mode.
  - Unchecked boxes are disabled at 5.
  - A KPI whose source isn't connected can be unticked but not newly ticked.
  - A failed save shows its error and does not refresh.

**2. Where every number comes from.** Every prior figure uses the page's one comparison window (`compareRange`, slice 1). Units follow spec 5.3: rates in pts, counts in %, rank in places. Every delta is "higher is better".

| KPI | Value | Δ (unit) | Source |
|---|---|---|---|
| AI visibility | client's `visibility` | `visibilityDelta` (pts) | Peec/Profound `brandRankings`, the same rows the brand table shows |
| AI share of voice | client's `sov` | `sovDelta` (pts) | same |
| AI visibility rank | `#rank of N` (e.g. `#9 of 29`) | (1 + brands with a higher prior visibility) − (1 + brands with a higher current visibility) (places) | same; ties count as level, within 1e-6 points, so a tie shows no move even though the prior is rebuilt in floating point (since `e45c5eb7`; Thomas, round 2) |
| Used as a source % | the first `topDomains` row classified Own: `retrieved` (share of answers that retrieved the client's domain) | `retrievedDelta` (pts) | Peec. **Unavailable on Profound**: it has no per-answer retrieval metric, and its `retrieved` field is citation share |
| Sentiment (Peec) | `round(50 × (1 + raw))`, footer "0–100 score" | `50 × sentimentDelta` (pts) | Peec's raw value is `sentiment_sum / sentiment_count` on −1..1. Peec's own 0–100 score equals `50 × (1 + raw)` for all 29 Renaissance brands (live check, 25 Nov) |
| Sentiment (Profound) | positive share of classified mentions, % | now − prior (pts) | `/v2/reports/sentiment`, which covers Sentiment-type prompts by construction (`lib/profound/sentiment-kpi.ts`) |
| AI search sessions | sum of `sessions` from AI referrers | % change | GA4 `sessions, keyEvents` by `sessionSource`, filtered in the request to sources that contain an `AI_REFERRER_DOMAINS` entry (`AI_SOURCE_FILTER`, case-insensitive) |
| Share of traffic from AI | AI sessions ÷ total sessions | now% − prior% (pts) | total = a GA4 query with no dimensions. Summing source rows undercounts (28,272 vs 28,785 for Renaissance) |
| AI search leads | lead events from AI sessions | % change | if `clients.ga4_config.leadEvents` has an event name: `eventCount` of those events from AI sources; otherwise GA4 `keyEvents` from AI sources. The footer says which. The choice is one branch in `summarizeAiKpis` |
| AI search CVR | leads ÷ sessions | now% − prior% (pts) | from the two above |

No prior gives `–`, never `0`: zero prior sessions, zero prior leads, and a failed prior window all give `–`. Exception: see finding 1.

- **Model filter.** Every Δ is hidden: no change line is printed on any tile (since `54799434`; at `905ac6e6` each tile still printed "– vs previous period", finding 13). Rank and sentiment show `--` with "Not available with a model filter", unless no brand was identified, in which case they stay "Brand not identified" (finding 16). The GA4 tiles count only that model's referrers, and visibility, SoV and used-as-source use the per-model rows.
- **Profound prompt scope** (spec 7) needs no filter:
  - the visibility report covers only Visibility-type prompts, and rejects a prompt-type filter with 422;
  - the v2 sentiment report covers only Sentiment-type prompts.
- **Profound brand and category.** The sentiment fetcher reads both from the client row only. If either is missing it returns `--` and does not fall back to an environment variable.

**3. Why AI search leads uses the lead-event list.** Tina's Q4 answer was "GA4 conversions (key events) by default, per-client customization later". For Renaissance, 96% of key events from AI sessions are `outbound_click` and `pdf_view`: 198 key events against 4 real leads in the last 30 days. That would be a CVR of 85% instead of 1.7%.

The per-client customization already exists. `clients.ga4_config.leadEvents` is set for Renaissance, and the Executive Overview uses it. Using it here keeps the two pages' leads in step. Avenue Z has no list, so it gets key events. Tina has been asked to confirm; if she wants key events regardless, it is a one-line change in `summarizeAiKpis`.

**4. When it fetches.** Both new fetches start alongside the existing overview fetches, not after them.

| Fetch | Runs when |
|---|---|
| GA4 KPI windows | the resolved layout contains `kpi-cards@2`, GA4 is configured, and the selection (saved, or the defaults) includes a GA4 KPI |
| Profound sentiment | the strip is in the layout, Profound is configured, sentiment is selected, and no model filter is set |

- With No comparison, neither fetches the prior window.
- A failure turns only its own tiles to `--` and logs `[aeo-kpis] … failed slug=… window=… error=<name>`.
- The Profound sentiment fetcher is `healthCritical: false`, so its failure does not mark the page down.

**5. What a failed KPI shows** (decided by Paul, 2 Dec 2026: keep as built). A KPI whose data failed to load is `unavailable`:
- clients don't see the tile;
- staff see it dimmed, with the reason ("GA4 data unavailable", "Profound data unavailable", "Brand not identified", "Source not connected").

A KPI that is blank only because of a model filter stays visible to everyone. If every tile is unavailable for a client, section 01 and its nav entry disappear, and the rest of the page stays v2.

---

## §2 Verification method

- **Process:**
  - Built task by task, each with a fresh implementer and a spec-and-quality review; Tasks 4 to 6 needed fix rounds (listed in §4).
  - Then a whole-branch review on the most capable model, one fix wave (`ad099f90..72d012f4`), and a scoped re-review of that wave, which came back clean.
  - An automated security review on `787a3440` found the Profound brand fallback (§4, F7), fixed in `441aa1ae`.
- **Live checks, read-only, executed** (25 and 27 Nov). Scratch scripts with `CACHE_DISABLE=1`, no writes to any vendor or database. Results are in the plan, under "Live check" and Task 6:
  - GA4 for Renaissance: the response shapes, the 150-row cap, totals vs summed rows, key events by event, and the lead-event filter combined with the AI filter;
  - Peec `/reports/brands`: the sentiment rescale, compared against all 29 brands;
  - Profound `/v2/reports/sentiment` for Avenue Z: 77.09% positive for 26 Oct to 24 Nov, against 77.97% for the prior period;
  - the sibling Track A and B notes on Profound prompt scope.
- **Unit, executed:**
  - **Every KPI's unit and printed delta in one table** (`kpi-values.test.ts`, "every KPI prints its delta in its own unit"), using the live Renaissance numbers. Also the catalog's full unit map (`kpi-catalog.test.ts`).
  - **The rank delta** goes through `computeKpiTile`: `−1` for a real drop, `0` for a tie (even when the tied brand sorts ahead), and `0` for many brands tied at 0%.
  - **The save path** (`app/actions/aeo-kpis.test.ts`):
    - both staff roles save;
    - `CLIENT_ADMIN` and `CLIENT_VIEWER` of their own client get `forbidden`, and so does a missing session;
    - bad payloads are rejected, and so is any payload carrying `clientVisible`;
    - only the named row is written (`where` asserted) and the `db` tag is refreshed;
    - a stored `clientVisible` is left exactly as it was.
    - `report-sections.test.ts`: `saveReportSectionConfig` refuses `kpis` (even `[]`) and keeps both `kpis` and `clientVisible`.
  - **Wiring** (`report-compare.test.tsx`, the real `PeecAIReport` with fetchers mocked, one import per layout as in slice 1):
    - v1 makes no KPI or sentiment calls;
    - a v2 layout without the strip makes none;
    - with the strip, both windows are fetched through `AI_SOURCE_FILTER`;
    - No comparison fetches no prior window;
    - a model filter skips sentiment;
    - a rejected side becomes null and is logged.
  - **Rendering** (`kpi-cards-v2.test.tsx`, `kpi-strip-real-map.test.tsx`, `kpi-editor.test.tsx`):
    - grid width by tile count; deltas off hides every delta line;
    - clients don't see failed or unidentified tiles, and staff do;
    - a hidden strip keeps the page v2 (against the real `V2_PART_SECTIONS`);
    - editor: counter, cap, untick-only for unavailable KPIs, catalog order on save, error text, Cancel.
- **Planted bugs, executed** (27 Nov and 2 Dec). Each of these failed at least one test, and each file was restored afterwards:
  - a unit swap (`ai-sessions` pct → pts);
  - an inverted rank sign;
  - a write to the wrong client row;
  - removing the `kpis` guard in `saveReportSectionConfig`;
  - widening the staff check to everyone but `CLIENT_VIEWER`;
  - `healthCritical: true` on the sentiment fetcher;
  - an env-brand fallback in the sentiment fetcher.
- **v1 unchanged:** `parity.golden.test.tsx` and every existing `parts/*.golden.test.tsx` pass. The only snapshot in the diff is the new `kpi-cards.v2` one.
- **Suite:** `make check` on `905ac6e6`, in a real checkout with its own `npm ci` (no symlinked `node_modules`): exits 0 (typecheck, 522 files / 6,768 tests, check:rsc, `next build`). The first run, on `50389d77` with the machine's load average above 130, failed one test: slice 1's `compare.test.ts` Content Impact case hit the 5 s limit on a cold import (7.5 s). `905ac6e6` gives that case its own limit (finding 8).
- **Lint:** the branch's own files have 0 errors and 4 warnings (`_ignored`-style destructuring, the existing pattern). Repo-wide lint has 71 errors on `dev` and on this branch alike, and CI does not run lint.
- **Not run:** a staging render, and a browser look at the strip at 1440px (finding 9).

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | PLAUSIBLE | `lib/peec/client.ts:474`, `:501` | A brand with no prior rows gets `prev = curr`, and an owned domain missing from the prior window gets `retrievedDelta: 0`. So on Peec tiles a missing prior prints `0.0 pts` instead of `–` (spec 5.3). This hits a client in its first period. Renaissance and Avenue Z have history, so it hasn't been seen live. |
| 2 | ○ | CONFIRMED | `app/actions/aeo-kpis.ts:22` | **Decided by Paul (2 Dec 2026): keep.** `INTERNAL_ANALYST` can save KPIs (spec 5.4 says "Avenue Z staff"). CLAUDE.md's Roles Reference says analysts are read-only on Reports, with the configurable dashboard the only exception, and `setClientVisible` admits admins only. |
| 3 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/kpi-values.ts`, `parts/kpi-cards.v2.tsx:12` | **Decided by Paul (2 Dec 2026): keep.** A KPI that fails to load is hidden from clients and dimmed with its reason for staff (§1.5). |
| 4 | ○ | CONFIRMED | `lib/cache.ts:117`, via `ga4Query` | The GA4 KPI queries go through `ga4Query`, which is health-critical by default, so a GA4 failure flags the AEO page even though only the GA4 tiles go blank. v1's AI Referral query behaves the same way. |
| 5 | ● | CONFIRMED | `components/report-sections/peec-ai/index.tsx:172`, `:175` | Pre-existing, v1. The AI Referral Traffic query (`limit: 150`) drops AI sources when a window has more than 150 sources (Renaissance's prior 30 days: 596 sources, 99 AI sessions shown, 104 real). v2 tiles use `AI_SOURCE_FILTER` and are not affected. Filed separately. |
| 6 | ● | CONFIRMED | `lib/profound/sentiment.ts:93`, `:167`, `:171` | Pre-existing, Sentiment tab. It still calls `/v1/reports/sentiment`, which returns 422 for dates on or after 9 Jul 2026, and it falls back to the environment's brand and category when a client row lacks them. Slice 6 uses neither. |
| 7 | ● **Major** | CONFIRMED | `lib/profound/client.ts:254-570` | Pre-existing on `dev`. The v1 `getProfoundOverview`, which the Profound tiles read, takes report columns by position, but Profound returns dimensions and metrics in alphabetical order. Fed that order, it reports visibility **350** for a true 18 and position 0.18 for a true 3.5; share of voice is right only because it sits in the middle. So a Profound client whose brand is in the response sees wrong numbers, not only "Brand not identified". (Corrected by Thomas: slice 2 does **not** fix this reader; it adds a separate v2 fetcher.) |
| 8 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/compare.test.ts:24`, `report-compare.test.tsx` | Under heavy machine load (load average above 130) a cold dynamic import can take longer than the 5 s test limit. `905ac6e6` gives `compare.test.ts`'s Content Impact case a 60 s limit. `report-compare.test.tsx` keeps slice 1's one import per layout in `beforeAll` (90 s limit), now with a third layout for the KPI strip. |
| 9 | ○ | PLAUSIBLE | `components/report-sections/peec-ai/v2/kpi-tile.tsx:25`, `:33` | At five tiles, a tile has about 118 px of text width at a 1440 px window. Footers now wrap to two lines (`line-clamp-2`, full text on hover) and the value can wrap, but nobody has looked at it in a browser yet. |
| 10 | ○ | CONFIRMED | `components/report-sections/peec-ai/index.tsx:146` | `readSavedKpis` runs for v1 clients too. It changes nothing, but a v1 client with a malformed `kpis` value logs a warning. |
| 11 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/kpi-editor.tsx` | Cancel stays clickable while a save is pending; if the save succeeds the panel closes anyway. Harmless. |
| 12 | ○ | CONFIRMED | `components/report-sections/peec-ai/parts/kpi-cards.v2.tsx` | v1's tiles had a definition tooltip each; v2's tiles have none (the plan gave no copy). A product question for Tina. |
| 13 | ● **Major** | CONFIRMED | `components/report-sections/peec-ai/v2/kpi-tile.tsx:25` | Under a model filter every delta is null, but each tile still printed a change line: a dash, "vs previous period", and the tooltip "No comparison data", which is not the reason. The tests only asserted `delta === null`. (Thomas) |
| 14 | ● Medium | CONFIRMED | `components/report-sections/peec-ai/v2/kpi-values.ts:72`, `lib/peec/client.ts:294` | The Peec aggregate returns sentiment 0 when nothing was scored (`sentSum / sentCount` with no count), and `peecSentimentScore(0)` is 50, so the tile printed a neutral "50" with state `ok`; an unscored prior invented a change. Whether Peec returns such rows is not verified. (Thomas) |
| 15 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/kpi-values.ts:59` | The rank value printed the positional `you.rank` while the change used the tie-aware rule: tied at 30 with one other brand, the tile read `#2 of 2` and up 1 place. (Thomas) |
| 16 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/kpi-values.ts:151` | Under a model filter, rank and sentiment were forced to `ok` even with no identified brand, so they showed to clients while visibility was hidden. (Thomas) |
| 17 | ○ | PLAUSIBLE | `app/actions/aeo-kpis.ts:33` | The save wrote back the whole `reportSectionConfig`, built from `getClientBySlug`, cached for up to 300 s and not busted by a SQL edit (which `MAINTAINING.md` tells people to make), so a save could undo that edit; two saves at once could lose one. From reading, not run. (Thomas) |

---

## §4 Detail

**1. Missing prior prints `0.0 pts` on Peec tiles.**
- *Mechanism:* `aggToMetrics` reuses the current period when a brand has no prior rows (`lib/peec/client.ts:474`), so every delta is exactly 0. `retrievedDelta` is 0 when the domain is absent from the prior window (`:501`). The tile can't tell "unchanged" from "no prior".
- *Fix:* slice 2 (Track A, commit `3613749e`) adds an optional `hasPrior` on `BrandRanking` and `TopDomain`, for Peec and Profound, false when there is no prior row. Once slice 2 is in `dev`, the visibility, share of voice, rank, used-as-source and Peec sentiment tiles return a `null` delta (shown as `–`) when `hasPrior === false`. That is a follow-up to this PR: slice 6 does not contain slice 2, and adding the same field here would conflict with it. Settle it before the flip.

**2. Analyst write access.** *Decided (Paul, 2 Dec 2026): keep it.* README and ENGINEERS role tables say so in `8d0379e2`, and the CLAUDE.md Roles Reference in `dbb37f5c`.

**3. Failed KPIs.** *Decided (Paul, 2 Dec 2026): keep as built.* Clients don't see a broken tile; staff see it dimmed with the reason.

**4. GA4 health.** *Fix if wanted:* a `healthCritical` option on `ga4Query` for the KPI queries. It is shared with v1, so it belongs in its own change.

**5. v1 150-row cap.** *Fix:* use `AI_SOURCE_FILTER` in v1's AI Referral query. It changes what v1 renders, so it needs its own PR with a Renaissance proof.

**6. Sentiment tab.** *Fix:* move it to `/v2/reports/sentiment`, and resolve brand and category from the client row only (the slice 6 fetcher shows how). Its own PR.

**7. Profound overview (corrected by Thomas).**
- *Mechanism:* every read in the overview path is `row.metrics[i]` / `row.dimensions[i]` in request order, while Profound answers in alphabetical order (`average_position, share_of_voice, visibility_score`; `asset_name, date`; `citation_category, hostname`), recorded in each response's `info.query`.
- *Fix:* read by name through `profoundRows` (the same helper slice 2 adds, copied byte-identical so the two merge in either order), in its own PR off `dev` with its own review record, because it changes what the v1 Profound Overview shows. Slice 6 **depends on it** rather than reading Profound a second way: the tiles keep using `getProfoundOverview`, and #583 must land after the fix (§6).

**8. Cold-import timeouts.** *Fix if CI still shows it:* the same per-case limit on any other cold-import test.

**13. Change lines under a model filter.** *Fix:* the part passes `showDeltas && !modelActive`, and a tile that is not `ok` prints no change line either. Tested on the rendered tiles: no "vs previous period" and no "No comparison data" anywhere under a filter.

**14. Unscored sentiment.** *Fix:* `BrandRanking` gains optional `sentimentScored` and `priorSentimentScored`, from the rows' `sentiment_count` (absent on older cached values, read as scored). An unscored period shows `--` and is `unavailable`; an unscored prior gives no change; the competitor average leaves unscored competitors out.

**15. Rank value vs change.** *Fix:* both use the tie-aware rule (1 + brands with strictly higher visibility), so the tied case reads `#1 of 2`, up 1 place.

**16. Missing brand under a model filter.** *Fix:* the model-filter override applies only when a brand was identified (or for Profound sentiment, which needs none); otherwise the tile stays "Brand not identified" and hidden from clients.

**17. Stale write-back.** *Fix:* one `UPDATE … SET report_section_config = jsonb_set(…, '{peec-ai}', … || jsonb_build_object('kpis', …)) … RETURNING slug`, so only that key changes, on the row as it is now; no app read at all. The action's tests run this SQL in PGlite, including a change made in the database after the app cached the row.

**Fixed before the PR opened (for the record):**

| Commit | Change |
|---|---|
| F1 `5d254e6d` | The rank delta is asserted through the tile; it was only computed inside a test. |
| F2 `d9be49c1` | A saved KPI whose source is gone can be unticked; before, it was locked on and used a slot. |
| F3 `d9be49c1` | `setAeoKpis` moved into its own file and is imported statically. The editor had loaded it with a dynamic `import()` to dodge an import cycle through the part registry. |
| F4 `d9be49c1` | Hiding the strip no longer drops a client's page back to the v1 layout; the v2 check runs on the unfiltered layout. |
| F5 `d9be49c1` | A save that throws shows "Save failed" instead of reaching the error boundary. |
| F6 `78e2df61` | A Profound sentiment failure no longer marks the whole page down (`healthCritical: false`). |
| F7 `441aa1ae` | Security: Profound sentiment reads brand and category from the client row only. Before, it could fall back to the environment's brand and label another brand's sentiment as the client's. |
| F8 `72d012f4` | A tie in visibility no longer shows a rank move. |
| F9 `72d012f4` | Footers wrap instead of truncating. |
| F10 `72d012f4` | The new fetches run in parallel. No prior window is fetched with No comparison, and no sentiment under a model filter. |
| F11 `72d012f4` | Peec sentiment names its 0–100 scale. |
| F12 `72d012f4` | Clients don't see "Brand not identified" tiles. |
| F13 `50389d77` | `deltaTone`'s `unit` is required (#532 record, finding 3). A failed KPI is hidden from clients (finding 3 above). The save-path and per-KPI unit tests were added for planted bugs. |
| F14 `905ac6e6` | The cold-import Content Impact case in `compare.test.ts` got its own time limit (finding 8). |

---

## §5 Follow-ups

Fixes are tracked separately. None are applied here.

| Bucket | Items | Note |
|---|---|---|
| Decided (Paul, 2 Dec 2026) | 2, 3 | Both kept as built; every role doc updated (`8d0379e2`, `dbb37f5c`). |
| Correctness, before the flip | 1 | Depends on slice 2's `hasPrior` (`3613749e`); a small follow-up once slice 2 lands. Highest value. |
| Correctness, own PR | 5, 6 | Pre-existing; each changes what a live page shows, so each needs a Renaissance or Avenue Z proof. |
| Blocks the ship | 7 | Fixed in its own PR off `dev` (§6); #583 lands after it. |
| Correctness (Thomas) | 13, 14, 15, 16, 17 | Fixed on #583 (§6). |
| Needs a look first | 9 | Check at 1440 px on staging before Melena sets anyone's KPIs. |
| Cleanup | 4, 8, 10, 11, 12 | Any later slice. |

**Blocks the ship:** finding 7 (the Profound reader), fixed in its own PR, which must land before #583. Otherwise nothing: section 01 reaches a client only through a staging config pin. Findings 1 and 9 should be settled before Melena sets KPIs on staging; 2 and 3 are decided (kept).

---

## §6 Resolution on #583

Thomas's review (2 Dec 2026, at `dbb37f5c`). Fix range `dbb37f5c..f70453b2` on `feat/aeo-v2-slice6-kpis`, plus one PR off `dev`. `origin/dev` was merged in (`f70453b2`, a merge, not a rebase, so the SHAs above still resolve).

| Finding | Commit | Change |
|---|---|---|
| 7 (Thomas 1) | PR #606 (`ccf63c66`, branch `fix/profound-overview-named-columns`) | The v1 Profound overview reads every report column by name (`profoundRows`). Own PR off `dev`, own review record (PR #607), because it changes what the v1 Profound Overview shows. #583 depends on it and lands after it. |
| 13 (Thomas 2) | `54799434` | No change line under a model filter or on a tile that is not `ok`; rendered-output tests. |
| 14 (Thomas 3), 15 (Thomas 4), 16 (Thomas 5) | `72b94b2f` | Unscored Peec sentiment is no data; one rank rule for value and change; a missing brand stays hidden under a model filter. |
| 17 (Thomas 6) | `209a2389` | The KPI save is one `jsonb_set` on `peec-ai.kpis` with `RETURNING`; tests run the SQL in PGlite. |
| 2 (record) | `dbb37f5c` | The CLAUDE.md Roles Reference line (record corrected: it is done). |
| merge | `f70453b2` | `origin/dev` at `6cb94e3a` merged, no conflicts. |

**Each fix was checked against its planted bug** (2 Dec 2026): reverting the model-filter hide, printing the positional rank, dropping the unscored-sentiment check, and forcing `ok` without a brand each fail a test; the save tests fail if the update drops the rest of the override.

**Verification at `f70453b2`:** `make check` in a real checkout with its own `npm ci`: type check, `check:rsc` and `next build` pass; tests: 558 of 566 files pass, and the other 8 (seven PGlite suites whose `beforeAll` hit the 10 s hook limit, and one Organic Social YTD case at 5 s; none is in this PR) timed out while the machine's load average was about 300, and pass when re-run with longer limits (7 files / 106 tests).

**Profound rankings, after #606 (superseded below by #624).** #606 makes every cell the right column, but the brand-rankings request (no `order_by`, 2,000 of 4,427 brands, Profound's default sort by `average_position` desc) still returns the wrong set of brands, so Avenue Z is not in it (#607, finding 2). Until a follow-up changes that request, Avenue Z's Profound visibility, share of voice and rank tiles read "Brand not identified" (its sentiment tile comes from the sentiment report and is unaffected): dimmed for staff, hidden from clients, never a wrong number. Avenue Z's true figures from a filtered read are 19.2% visibility, 2.2% share of voice, position 4.85.

**Still open, not blocking this PR:** finding 1 (`hasPrior`): the tiles must show `–` when `hasPrior === false`, which needs slice 2's field (#587), landing first. Tracked here, not pulled in. Merging: #583 conflicts with #587, #589 and #582 (mostly `v2/sections.ts`, `sections.test.ts`, `compare.test.ts`, `parts/registry.ts`, and `lib/peec/client.ts`, where the merge must keep slice 2's `hasPrior` and this PR's `sentimentScored` / `priorSentimentScored`); landing order is slice 2 → 3 → 5 → 4 → 6, so #583 is hand-merged last.

### Round 2 (Thomas, 3 Dec 2026, at `f70453b2`)

No blocking findings in #583's code; it has to land after #606. Thomas reran his round 1 reproductions (all fixed) and the full suite at default timeouts (566 files / 7,301 tests), so the 8 timeouts above were load.

| Finding | Commit | Change |
|---|---|---|
| Competitor average excluded only the tile's own row | `e45c5eb7` | Leaves out every row flagged `isYou` ("Acme Labs" beside "Acme"), as the data's own `competitorAverages` does. |
| Prior rank rebuilt in floating point (7/90 tie read "up 1 place") | `e45c5eb7` | Prior and current ranks count a brand higher only by more than 1e-6 points. |
| Save on a JSON `null` config wrote an array or errored (found in PGlite) | `b678464d` | A config or `peec-ai` entry that is not a JSON object starts from `{}`; tests for both. |
| Record: `applyAeoKpis`, tie wording, conflict list | this record | Lines corrected. |
| #606 import cycle (fails 13/16/19 slice tests in combination) | `be5b856d` on #606 | Parser moved to `lib/profound/rows.ts`; see #607 §6. |
| Avenue Z not in its own Profound rankings | PR #624 (`628959be`), record #625 | Rankings ask for `order_by: { visibility_score: 'desc' }`; live, Avenue Z is identified at rank 6 (19.13% visibility). Its new finding 1: the rankings are all mentioned brands, not the 4 tracked ones, so the Profound rank tile would read "#6 of 2000" and the competitor average ~0.4%. A decision for Paul (tracked-asset scoping, slice 2's `assets.ts`). |

Each round 2 fix fails a test with its old behaviour planted. **Verification at `f0dba6eb` (`dev` at `49e135b8`, with `964ed849`, merged in):** `make check` in a real checkout exits 0: typecheck, 572 files / 7,425 tests at default timeouts, `check:rsc`, `next build`.

### Rollout follow-up (3 Dec 2026, Thomas round 3 on #583)

**Open until the integration lands.** With #624 and the slice stack combined, Profound supplies `hasPrior: false` for a brand with no comparison row, but the v2 KPI strip at `75f27743` still prints:
- a flat Visibility or Share of voice change (0, computed from the substituted prior);
- a rank move inferred from it.

Thomas reproduced all three on both providers. `priorRank` also rebuilds an unmeasured competitor's prior from its current visibility, which can hide a real one-place drop.

The fix is the KPI consumer commit on the integration branch (`feat/aeo-v2-integration`, PR #642), not on #583 alone, because the flags come from #587 and #624. It:
- gives null changes for visibility, share of voice and rank when the client has no prior row;
- respects the domain's `hasPrior` for Used as a source;
- rebuilds the prior rank from measured priors only: a competitor with no prior row is not counted above the client, so a new entrant above it reads as the drop it is, and no rank move is shown without the client's own prior.

The historic Avenue Z ranking probe above still stands.

### Round 4 (Thomas, 3 Dec 2026): the KPI consumer, fixed on the integration branch

**Commit:** `c16f8e01` on `feat/aeo-v2-integration` (PR #642; first opened as #639, closed because the branch-prefix guard rejects `integration/`). It is there, not on #583, because the `hasPrior` flags come from #587 and #624.

| Probe (both providers) | Before | After |
|---|---|---|
| Client with no prior row | Visibility and Share of voice change 0; rank "up 1 place" (inferred) | No change (`–`, "No comparison data") on all three |
| New entrant above the client, everything else still | rank change 0 (the entrant's prior was its current visibility) | `↓ 1 place` |
| Owned domain with no prior row | Used as a source change 0 (Peec) | No change; on Profound the tile is unavailable either way |

- **The prior rank rule:** it counts only brands with a measured prior (`hasPrior !== false`). On Profound, a missing prior row means the brand was below the page that holds the client. A row without the flag (an older cache entry) reads as measured.
- **Tests:** the probes are tests in `kpi-values.test.ts`, each on Peec and Profound, with a "new entrant below" control and a "no flag" control. The five probe cases fail before the commit.
- **Not changed here:** a brand that was above the client before and is absent now is in neither rank. The rank is "of N" current brands. Thomas confirmed the consequence in round 5 below, and `0d80931c` fixes it.

**Verification at `c16f8e01`:** `make check` in a real checkout passes typecheck, `check:rsc` and `next build`. Tests: 602 of 613 files passed in the full run. The other 11 timed out at a load average of 140 to 220; none is touched by the branch, and all pass on re-run (413 tests).

### Round 5 (Thomas, 3 Dec 2026): the rank tile, fixed on the integration branch

**Commit:** `0d80931c` on `feat/aeo-v2-integration` (PR #642).

**Findings** (both ● correctness, CONFIRMED):
1. **`v2/kpi-values.ts:74`: the tile ranked the wrong set.** It says "among tracked brands" but counted `getProfoundOverview`'s rankings, which on Profound include brands that were only mentioned. In Thomas's fixture a more visible mentioned-only brand gave the tile #2 of 3, while section 02's tracked table had the client #1 of 3.
2. **`v2/kpi-values.ts:76`: the prior rank only saw this window's rows.** This is the "Not changed here" limit in round 4. In Thomas's case a tracked rival was at 40% in the prior report and is absent now, and the client held at 20%. The client moved from 2nd to 1st, but the tile showed no move.

**Fix:**
- **Which brands:** the tile now reads each provider's tracked-brand results (`getVisibilityV2`), the rows section 02 shows. They are fetched with section 02's exact arguments, so the per-render cache gives both one request. They are not fetched under a model filter, where the tile is blank. The v1 table keeps #624's ranking request.
- **The prior rank:** it counts every tracked brand with a measured prior, including one with no row this window:
  - on Profound every tracked asset is a row, at 0 when absent, with its prior;
  - Peec's v2 result gains `priorOnly`, the brands with a prior row and none this window (Peec cache `v3` → `v4`).
- **Unchanged rules:** a brand with no prior row is still not counted (round 4), value and change keep one tie-aware rule, and there is no change without the client's own prior.
- **Failure:** if the fetch fails, the tile is unavailable ("Tracked brands unavailable"), which hides it from clients, and the failure is logged.

**Verification, executed:**
- Thomas's two fixtures are tests, on both providers, alongside a prior-only brand below the client, the unavailable states and the report wiring. All pass with the fix.
- **With the previous source restored** (`kpi-values.ts`, `index.tsx` and `lib/peec/visibility-v2.ts` from `d08eb564`, under the new tests), 19 cases fail. The two "a model filter keeps the tile blank without tracked results" cases (Peec and Profound) pass on the old code too: they are controls, since that tile was already blank under a model filter.
- **Correction** (Thomas, round 6 review, 4 Dec): an earlier version of this record said "All 18 new or changed cases fail", and the `0d80931c` commit message says "All fail before this commit". Both overstate it, because of the two controls. The 18 came from a run where `buildPeecPriorOnly` was stubbed to return `[]`, which let its "is empty" case pass. The commit message is left as it is, and this record is the correction.
- `make check` in a real checkout at `0d80931c` passes: typecheck, 613 files / 8,108 tests, `check:rsc` and `next build`.
