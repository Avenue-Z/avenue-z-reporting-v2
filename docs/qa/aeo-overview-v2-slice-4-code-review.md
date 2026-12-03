# Code Review Record — `feat/aeo-v2-slice4-cited-sources` (PR #582)

**Feature under review:** PR #582, `feat(aeo-v2): slice 4, 05 Cited Sources (URL table)`

**Diff range reviewed:** `f8976c1b...3f6af0fa`. These are the 17 slice 4 commits on `feat/aeo-v2-slice4-cited-sources`, plus one merge of `origin/dev` (`84000492`). `f8976c1b` is the merge base with `dev`. The branch was cut from the slice 1 head (`143a57e0`) before #532 merged, so `git diff f8976c1b...3f6af0fa` shows exactly slice 4: 18 files, no unrelated code.

**Design and plan:**
- Spec: `docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md` (section 6 "05 · Cited Sources", 5.1 to 5.3, 7, 10).
- Plan, on the branch: `docs/superpowers/plans/2026-11-25-aeo-overview-v2-slice-4-cited-sources.md`. It includes the 25 Nov live check and the decisions D1–D11.

**Reviewers:** Paul wrote this record. Thomas reviewed PR #582 and this record on GitHub on 2 Dec 2026 ("changes needed"); his corrections are folded in below (findings 11–16, the corrected §1 deltas and failure lines, and finding 4), and §6 lists the fixes.

**This document changes no code.**

| Area | Files |
|---|---|
| Shared row shape and join | `lib/aeo/cited-urls.ts` |
| Peec fetcher | `lib/peec/cited-urls.ts` |
| Profound fetcher | `lib/profound/cited-urls.ts` |
| Part and table | `components/report-sections/peec-ai/parts/cited-sources.tsx`, `components/report-sections/peec-ai/v2/cited-sources-table.tsx` |
| Registration | `parts/registry.ts`, `parts/export-layout.ts`, `v2/sections.ts` (`'cited-sources@1': '05'` and the section 05 headline) |
| Docs | `components/report-sections/peec-ai/MAINTAINING.md` (slice 4 staging override), the plan |
| Tests | 5 new test files, `v2/sections.test.ts` extended, `vitest.config.ts` include list (+2 `lib` tests) |

---

## §1 How it works

Slice 4 adds one new part, `cited-sources@1`, and nothing else on the page changes.
- It replaces `domains-row` only for a client whose `report_section_config['peec-ai']` hides `domains-row` and lists `cited-sources` in `extraParts` and `order` (recipe in `MAINTAINING.md`).
- No template changes, so production stays on `domains-row@1` until the flip (slice 7).

**Windows (spec 5.1).** `citedSourcesWindows` (`parts/cited-sources.tsx:17`) picks the date ranges for both calls:

| Call | Window |
|---|---|
| Current | `parseDateRange(dateRange ?? 'last_30_days')`, the page's range. |
| Prior | `deriveCompareRange(range, fetchCompareMode(compare))`, the **selected comparison**. Previous period by default, same period last year for `previous_year`, no call at all for `none`. |

Unlike `competitor-gaps`, the current call takes the page's dates, and the prior call is not fixed to the previous period. A page window over 92 days (`MAX_URL_WINDOW_DAYS`, `lib/aeo/cited-urls.ts:54`) shows "Choose a date range of 92 days or less to see cited pages." and makes no vendor call. The comparison window may be 93 days (`MAX_COMPARE_WINDOW_DAYS`), because a year-ago window can gain 29 February (finding 12, `ddaec16d`). One check, `windowsTooLong(current, prior)`, applies both limits in the part and both fetchers. A malformed or inverted window is treated as too long (`windowTooLong`, `:74`).

**Where every number comes from.**

| Number | Peec | Profound |
|---|---|---|
| Rows | `POST /reports/urls`, every page walked (10,000 a page). One row per URL exactly as Peec returns it. | `POST /v2/prompts/answers/stream`, `include: ['citations']`, `analysis_type = visibility`. One row per page key (`profoundPageKey`: no scheme or `www.`, no fragment, no `utm_*`, query form-encoded). The key is for joining only. The table shows and filters on `profoundPageLabel`, the same page decoded (finding 17). |
| Answers in the window | `total_chat_count` from `POST /reports/domains` (the same on every row) | Number of answers in the stream |
| Answers that used the page | `retrieval_count`. Measured equal to distinct chats retrieving that URL, for all 5,014 URLs over 3 days. | Distinct answers that cite the page. A page cited twice in one answer counts once. |
| Citations | `citation_count` | Every citation of the page across those answers |
| **Used as a source %** | used ÷ answers × 100 (`lib/aeo/cited-urls.ts`, `metrics`) | same |
| **Citation rate** | citations ÷ used. Equals Peec's own `citation_rate`. | same |
| Source type | Domain classification from `/reports/domains`, matched by host and then each parent domain. `OWN` → Own, `COMPETITOR` → Competitor, others third party by class. | `citation_category` from `POST /v1/reports/citations` (`analysis_type = visibility`), matched by page, then the host's most frequent category. `owned` → Own, `competition` → Competitor. |
| Page type | URL `classification` (e.g. `HOW_TO_GUIDE` → "How-to guide") | none. The column is hidden (`providerHasPageType`, `:57`). |
| Title | `title` (null on about 7% of rows, shown as the URL only) | none in any report (D4) |
| Total citations (header) | Sum over every walked row | Sum over the stream |

**Deltas (spec 5.3).**
- Used as a source % Δ is in **pts** (now − prior).
- Citation rate Δ is a **relative %** (`pctChange`). Citation rate is an average, not a percentage.
- A URL missing from a non-empty, **complete** comparison window shows **New**.
- A comparison window with no answers at all shows **–** ("No comparison data") on every row.
- **Exception missed at `3f6af0fa` (Thomas, finding 11):** a comparison window marked incomplete (a short Profound stream, a truncated Peec walk) also needs dashes. As reviewed, URLs it lacked showed **New** and matched rows got changes against a partial sample. Fixed in `ddaec16d` (§6): every row shows **–**.
- The same holds for an incomplete **current** window (Thomas, round 2, finding 19). Fixed in `7bc8df02`: either window incomplete means every row shows **–**.
- Both Δ columns are hidden when deltas are off or there is no comparison.

**What is cached.**
- Each provider fetcher is wrapped in `cached()` and keyed on the slug, the current window and the prior window.
- It joins both windows **before** caching. The cached value keeps the top 500 rows (`URL_ROW_CAP`) plus up to 1,000 own rows ranked below them (`OWN_EXTRA_ROW_CAP`), so the "Your URLs" chip stays complete and the value stays well under Next's 2 MB limit.
- The large vendor responses are never fetch-cached: Peec `post` and the Profound stream are `no-store`, and the categories call is `revalidate: false`. Sizes for 30 days: Renaissance's URL walk is 9.8 MB, Avenue Z's stream is 8.1 MB.

**Failure.**
- A failed current or prior call throws. The part shows its own error card, the rest of the Overview renders, and the failure itself is not cached.
- A **degraded** result can be cached, though. A short stream or a truncated walk is shown as partial and cached for an hour (finding 9). As reviewed, a categories answer without `info.query.dimensions` was also cached, with every page as Other (Thomas, finding 16, fixed in `3ab4f016`).
- The log is `[cited-sources] <provider> fetch failed` with the client, current dates and comparison dates only.
- The Profound stream aborts after 30 s.
- A short stream or a truncated walk is still shown, with "Partial data for this period."
- The model filter is not applied, and the table says "Not filtered by AI model." when one is active.

---

## §2 Verification method

- **Process.**
  - Five tasks, each with a fresh implementer and a spec-and-quality review.
  - A whole-branch review on the most capable model, one fix wave (`2068d4c5..5a2ed754`) and a scoped re-review.
  - Three automated security reviews of the commits. All their findings are fixed:
    - the window cap is enforced inside both fetchers (`0fce76c0`);
    - the cap fails closed on bad dates (`2068d4c5`);
    - extra own rows are capped and a missing Peec URL is skipped (`3f6af0fa`).
- **Caught by the whole-branch review and fixed (`5a2ed754`):**
  - An empty comparison window marked every row New.
  - No stream timeout.
  - `complete: false` never shown.
  - No "Top N of M" note.
  - Prior dates missing from the failure log.
- **Caught while writing this record and fixed (`5d678620`).**
  - Problem: Peec rows were keyed with `urlJoinKey`, which drops the query string, and their `retrieval_count` was summed.
  - Probe on Renaissance, November 2026, read-only: 364 of 20,351 keys merged several rows. 257 YouTube videos became one `youtube.com/watch` row at 6.1% of chats, though no single video is above 0.3%.
  - Fix: rows now key on the exact URL Peec returns, the AEO Informed Social tab's rule.
- **Mutation check on the main path, executed.** Each bug below was planted, the named test file was run, and the file was restored. All 11 fail at least one test.

  | Planted bug | Caught by |
  |---|---|
  | Prior window always previous period | `parts/cited-sources.golden.test.tsx` |
  | Prior window always previous year | same |
  | `none` still fetches a prior window | same |
  | Current window ignores the page range (always last 30 days) | same, `last_month` cases (added `1e6f5f10`; missed before) |
  | Peec prior call reuses the current dates | `lib/peec/cited-urls.test.ts` |
  | Profound prior stream reuses the current dates | `lib/profound/cited-urls.test.ts`, prior-window case (added `1e6f5f10`; missed before) |
  | Prior Used as a source % divided by the current window's answers | `lib/aeo/cited-urls.test.ts` |
  | Empty comparison window treated as "New" | same |
  | Peec rows merged on a query-stripped URL | `lib/peec/cited-urls.test.ts` |
  | Extra own rows uncapped | `lib/aeo/cited-urls.test.ts` |
  | A Peec row with a null URL dereferenced | `lib/peec/cited-urls.test.ts` |
- **Recipe pinned:** `parts/cited-sources.golden.test.tsx` runs `resolveSection` on the exact override `MAINTAINING.md` documents and asserts the order it states (`… brand-rankings@1 → cited-sources@1 → footer@1`) and that the layout is v2.
- **Live, read-only (25 Nov and 2 Dec).** These calls established every metric rule in §1, the Profound filter shape, and that the visibility report refuses the prompt-type filter. Details are in the plan's "Live check". No vendor or database writes.
- **v1 unchanged:** no existing golden or snapshot is in the diff. The only snapshot is the new `cited-sources.golden.test.tsx.snap`.
- **Suite:** `make check` on `3f6af0fa`: typecheck clean, 517 files / 6,740 tests pass, `check:rsc` passes, `next build` exits 0. As in CI, the build ran with the placeholder `DATABASE_URL=postgresql://ci:ci@db.invalid/ci`; without it, page-data collection stops at `lib/db/client.ts:7`. An earlier run under heavy local load timed out in the PGlite hooks and slice 1's `v2/compare.test.ts`; the clean rerun passed.
- **Not run:** a live staging render, and a 90-day Profound stream timing (see finding 2).

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

Open at `3f6af0fa`; everything found earlier is fixed (§2).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | PLAUSIBLE | `lib/profound/cited-urls.ts:197` | The categories call sends the window's `end_date` to the v1 report, whose end is exclusive. A 25 Nov probe of `2026-11-20..2026-11-21` returned one day. The stream's end is inclusive. Pages cited **only** on the window's last day get no page-level category and fall back to their host's category, or Other. |
| 2 | ● | PLAUSIBLE | `lib/profound/cited-urls.ts:181` | The 30 s stream timeout has not been measured against a cold 90-day window. 30 days took 7.2 s, so about 22 s is expected, with two streams in parallel when comparing. A slow vendor day would show the error card. |
| 3 | ○ | CONFIRMED | `lib/peec/cited-urls.ts` (via `lib/peec/url-citations.ts` `post`) | Peec calls have no timeout (shared helper). A hung Peec walk keeps the part pending until the PDF export's 40 s readiness budget runs out, and the whole export fails. Profound has 30 s. |
| 4 | ● | CONFIRMED | `lib/profound/cited-urls.ts:32` | `profoundPageKey` rebuilds the query from decoded `searchParams`, so two **different** pages can share a key, and their citations are then added together. Example: `?q=x%26page%3D2` (one parameter) and `?q=x&page=2` (two). (Corrected by Thomas: this record first called it "harmless for counts". It is not.) |
| 5 | ○ | CONFIRMED | `lib/profound/cited-urls.ts:49` | An `event: error` in the stream throws without the event's data, so the log can't say why. |
| 6 | ○ | CONFIRMED | `lib/peec/cited-urls.ts:79`, `lib/profound/cited-urls.ts:21` | The two providers key pages differently, each following its vendor. Peec keeps `https://a.com/x/` and `https://www.a.com/x` as two rows (Peec returns two). Profound merges `utm_*`, `www.` and fragment variants. Renaissance's top variant pair: 882 and 16 chats. |
| 7 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/cited-sources-table.tsx:113` | The chips are a `radiogroup`, but every chip is a tab stop and the arrow keys do nothing (ARIA radio pattern). |
| 8 | ○ | CONFIRMED | `components/report-sections/peec-ai/parts/cited-sources.golden.test.tsx` | No test makes a fetcher reject and asserts that only this card shows the error. The shared `ReportErrorBoundary` is tested elsewhere. |
| 9 | ○ | CONFIRMED | `lib/aeo/cited-urls.ts` (`complete`) | A partial result is cached for an hour like a full one. It is labelled "Partial data for this period.", but the next view does not retry. |
| 10 | ○ | CONFIRMED | `lib/peec/cited-urls.ts:72` | If Peec returns one domain twice with different classifications, the last one wins. |
| 11 | ● **Major** | CONFIRMED | `lib/aeo/cited-urls.ts:128` | `prior.complete` only drove the banner. Thomas joined a 400-answer current window with a prior window marked incomplete (40 answers). The two URLs it lacked got `prior: null`, so the table showed "New" in both change columns (4 cells), and matched rows got changes against the short sample. (Thomas) |
| 12 | ● | CONFIRMED | `components/report-sections/peec-ai/parts/cited-sources.tsx:24` | `custom:2025-01-01,2025-04-02` is exactly 92 days and passes. With Same period last year its comparison window is `2024-01-01..2024-04-02`, which is 93 days because of the leap day, so the whole table is replaced by the 92-day message. (Thomas) |
| 13 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/cited-sources-table.tsx:96` | With rows truncated, "Competitor URLs" showed "No URLs of this type in this period." beside "Top 2 of 20,625 URLs", although competitor pages below the cap would exist. (Thomas) |
| 14 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/cited-sources-table.tsx:105` | A too-long range fetches nothing but the header still printed "0 citations" next to the 92-day notice. (Thomas) |
| 15 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/cited-sources-table.tsx:58` | The Page filter read `title ?? url`, so typing `rival.com` hid the row whose URL is `https://rival.com/x` because it has a title ("No rows match the current filters."). The URL is visible in that cell. (Thomas) |
| 16 | ● | PLAUSIBLE | `lib/profound/cited-urls.ts:79` | If `info.query.dimensions` is missing, `parseCategoryRows` returned `[]` without logging. Every row became Other, "Your URLs" went empty, `complete` stayed true and the result was cached. (Thomas, from reading; the external trigger is unverified.) |

---

## §4 Detail

**1. Categories window.** Send `end_date` plus one day to `/v1/reports/citations` only, so it covers the stream's inclusive last day. Test: the categories request's `end_date` is the day after the window's end. Effect today: Source type only, and only for pages first cited on the last day. Used as a source % and Citation rate are unaffected.

**2. Stream timeout.** On staging, time Avenue Z at Last 90 Days with Previous Period. If either stream exceeds about 20 s, raise the timeout (keeping it under the 40 s export budget) or lower `MAX_URL_WINDOW_DAYS` for Profound. Both are one-line constants.

**3. Peec timeout.** Add an `AbortSignal.timeout` to `lib/peec/url-citations.ts` `post`. That file is shared by v1 parts, so it goes in its own PR with the v1 goldens as the guard.

**4.** Rebuild with `URLSearchParams` (`new URLSearchParams(kept).toString()`). It does not keep the original encoding; it re-encodes in form style. That separates the two pages, but the encoded string must then be the join key only, never the URL shown (Thomas, round 2, finding 17). **5.** Include the first 200 characters of the event's `data` in the message (it carries no URLs or keys). **6.** No change; note it for Tina, since the same page can appear twice on a Peec client. **7.** Roving `tabIndex` plus ArrowLeft/ArrowRight. **8.** One case: `getPeecCitedUrls` rejects, the card shows "Cited Sources" in the boundary's message, and a sibling part still renders. **9.** Throw on `!complete` for Profound (a short stream is a vendor fault) and keep the note for a Peec walk that hits `maxPages`. **10.** Prefer `OWN`/`COMPETITOR` when classifications conflict.

**11. Incomplete comparison window.** When `!prior.complete`, give every row `prior: { usedPct: null, citationRate: null }`, matched rows included. A change measured against part of a window is not a figure to show a client. A URL missing from that window may still have been used, so calling it New is a claim the data can't support. The "Partial data for this period." note still shows.

**12. Leap day.** Allow the comparison window one extra day (`MAX_COMPARE_WINDOW_DAYS = MAX_URL_WINDOW_DAYS + 1`). Do it in one helper, `windowsTooLong(current, prior)`, used by the part and both fetchers. The page window stays at 92 days.

**13.** When `totalRows > rows.length`, the empty-chip message reads "No URLs of this type among the rows shown." **14.** Hide the citation total when the range is too long. **15.** Filter on `title + url`. **16.** Throw when rows arrive without the dimension order, so nothing is cached and the card shows its error. Keep returning `[]` for an empty answer.

---

## §5 Follow-ups

Fixes are tracked separately. None are applied here. Thomas's findings (4, 11–16) were fixed on #582; see §6.

| Bucket | Items | Note |
|---|---|---|
| **Blocks the ship** | none | Nothing open changes a number shown for any client in production; the part is staging-only until slice 7. |
| Needs a live call first | 1, 2 | 2 is the highest value: time a 90-day Profound view on staging before Tina's QA of Avenue Z. |
| Correctness | 1 | Small. Can ride on this PR if Thomas prefers. |
| Decide together (Tina, open) | D3 the 92-day cutoff, D4 Profound URL-only rows and no Page type column, Citation Share dropped from the KPIs | Each is one constant or function: `MAX_URL_WINDOW_DAYS` and `providerHasPageType`. |
| Shared code, own PR | 3 | Touches a v1 path. |
| Correctness, fixed on #582 | **11**, 4, 12, 16 | 11 is the highest value. §6. |
| Cleanup, fixed on #582 | 13, 14, 15 | §6. |
| Cleanup | 5, 6, 7, 8, 9, 10 | Any later slice. |

---

## §6 Resolution on #582

Fix range `3f6af0fa..5307e372` on `feat/aeo-v2-slice4-cited-sources`. First `origin/dev` was merged in (`3a763254`, a clean merge, not a rebase, so the SHAs above still resolve).

| Finding | Commit | Change |
|---|---|---|
| 11 | `ddaec16d` | `joinWindows` gives every row `{ usedPct: null, citationRate: null }` when the comparison window is incomplete or has no answers. Matched rows are dropped too, by decision (§4). The test is Thomas's case: 400 against an incomplete 40, with no row `null` and none New. |
| 12 | `ddaec16d` | `windowsTooLong(current, prior)` is the one check, used by the part and both fetchers (the Profound call site is in `3ab4f016`). The comparison window may be 93 days. Tests cover Thomas's exact range through the part, and the 92/93/94-day bounds. |
| 4 | `3ab4f016` | `new URLSearchParams(kept).toString()`. Key-table cases pin `?q=x%26page%3D2` and `?q=x&page=2` as different keys. |
| 16 | `3ab4f016` | `parseCategoryRows` throws when rows arrive without `url`, `hostname` and `citation_category` in `info.query.dimensions`. An empty answer still gives `[]`. A fetcher test shows the call rejects, so nothing is cached. |
| 13, 14, 15 | `5307e372` | Covered by table tests: "among the rows shown" when truncated, no citation total when too long, and the Page filter matching a titled row's URL. |

Each of the seven fixes was reverted on its own, and its new test failed every time.

**Round 2 (Thomas, 3 Dec 2026, at `5307e372`).** He reported no blocking findings and confirmed all seven round 1 fixes with his own reproductions. Three small follow-ups:

| # | Sev | Status | Location | Finding | Fix |
|---|---|---|---|---|---|
| 17 | ○ | CONFIRMED | `lib/profound/cited-urls.ts:33` | Since `3ab4f016` the form-encoded key was also the URL shown. `?u=https://b.com/p` displayed as `?u=https%3A%2F%2Fb.com%2Fp`, `café` as `caf%C3%A9`, `ids=1,2` as `ids=1%2C2` and `~me` as `%7Eme`, and the Page filter no longer matched the readable text. | `f4342b1c`: `profoundPageKey` (encoded, join only) and `profoundPageLabel` (decoded, shown and filtered on) share one parse. Rows join on the key and show the label. Thomas's four examples are in the test table. |
| 18 | ○ | CONFIRMED | `lib/profound/cited-urls.ts:223`, `lib/peec/cited-urls.ts` | No fetcher test passed a 93-day comparison window. Planting the old one-window check back into both fetchers passed all 86 cited-sources tests. | `f4342b1c` (Profound) and `60289f95` (Peec): each fetcher has a test that a 92-day range with a 93-day year-ago window is fetched. Each fails with the old check. |
| 19 | ○ | CONFIRMED | `lib/aeo/cited-urls.ts:135` | Only an incomplete comparison window blanked the changes. A 40-answer partial current window against a complete one still printed 50% against 10%. | `7bc8df02`: either window incomplete gives every row **–**. Tested. |

`origin/dev` was merged in first (`78f15bab`, clean, no rebase). Each round 2 fix was reverted on its own, including Thomas's exact plant in both fetchers, and a test failed every time.

**Verification at `7bc8df02`:**
- Typecheck is clean and `check:rsc` passes.
- The focused slice 4 run passes: `lib/aeo`, both fetchers, `components/report-sections/peec-ai`; 79 files / 1,036 tests.
- The local full run is not a clean result. The machine's load average was 133–167, and the disk was nearly full while three tracks shared it. Under that load, 7 PGlite files timed out in their 10 s setup hooks, and 2 tests timed out: slice 1's `v2/compare.test.ts` flake and one `technical-audit` test. None of them is in this branch's 18 files.
- I did not run a local `next build` on the full disk.
- CI on #582 at `7bc8df02` is the clean `make check` (it includes the build).

**Verification at `5307e372`:**
- `tsc --noEmit` is clean and `check:rsc` passes.
- The full vitest run: 561 files / 7,268 tests. Six tests in five unrelated files timed out (5 s and 20 s limits) while another project's vitest was running on the same machine. The five files then passed alone, 137 of 137.
- One of those is slice 1's `v2/compare.test.ts` ("Content Impact treats compareRange none"). It also times out on `origin/dev` (1 of 2 runs, cold `@/lib/ga4/client` import at about 5.05 s), so it is a `dev` flake.
- `next build` ran with CI's placeholder `DATABASE_URL`.
- CI on #582 is the clean run.
