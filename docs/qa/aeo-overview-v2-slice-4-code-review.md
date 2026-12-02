# Code Review Record — `feat/aeo-v2-slice4-cited-sources` (PR #582)

**Feature under review:** PR #582, `feat(aeo-v2): slice 4, 05 Cited Sources (URL table)`

**Diff range reviewed:** `f8976c1b...3f6af0fa`. These are the 17 slice 4 commits on `feat/aeo-v2-slice4-cited-sources`, plus one merge of `origin/dev` (`84000492`). `f8976c1b` is the merge base with `dev`. The branch was cut from the slice 1 head (`143a57e0`) before #532 merged, so `git diff f8976c1b...3f6af0fa` shows exactly slice 4: 18 files, no unrelated code.

**Design and plan:**
- Spec: `docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md` (section 6 "05 · Cited Sources", 5.1 to 5.3, 7, 10).
- Plan, on the branch: `docs/superpowers/plans/2026-11-25-aeo-overview-v2-slice-4-cited-sources.md`. It includes the 25 Nov live check and the decisions D1–D11.

**Reviewers:** Paul wrote this record. Thomas is requested on PR #582 and on this record.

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

Unlike `competitor-gaps`, the current call takes the page's dates, and the prior call is not fixed to the previous period. A window over 92 days (`MAX_URL_WINDOW_DAYS`, `lib/aeo/cited-urls.ts:54`) shows "Choose a date range of 92 days or less to see cited pages." and makes no vendor call. A malformed or inverted window is treated as too long (`windowTooLong`, `:74`).

**Where every number comes from.**

| Number | Peec | Profound |
|---|---|---|
| Rows | `POST /reports/urls`, every page walked (10,000 a page). One row per URL exactly as Peec returns it. | `POST /v2/prompts/answers/stream`, `include: ['citations']`, `analysis_type = visibility`. One row per page key (`profoundPageKey`: no scheme or `www.`, no fragment, no `utm_*`). |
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
- A URL missing from a non-empty comparison window shows **New**.
- A comparison window with no answers at all shows **–** ("No comparison data") on every row.
- Both Δ columns are hidden when deltas are off or there is no comparison.

**What is cached.**
- Each provider fetcher is wrapped in `cached()` and keyed on the slug, the current window and the prior window.
- It joins both windows **before** caching. The cached value keeps the top 500 rows (`URL_ROW_CAP`) plus up to 1,000 own rows ranked below them (`OWN_EXTRA_ROW_CAP`), so the "Your URLs" chip stays complete and the value stays well under Next's 2 MB limit.
- The large vendor responses are never fetch-cached: Peec `post` and the Profound stream are `no-store`, and the categories call is `revalidate: false`. Sizes for 30 days: Renaissance's URL walk is 9.8 MB, Avenue Z's stream is 8.1 MB.

**Failure.**
- A failed current or prior call throws. The part shows its own error card, the rest of the Overview renders, and nothing degraded is cached.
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
| 4 | ○ | CONFIRMED | `lib/profound/cited-urls.ts:31` | `profoundPageKey` rebuilds the query from decoded `searchParams`. Two URLs that differ only in percent-encoding share a key. Rare and harmless for counts, but the displayed URL is the decoded form. |
| 5 | ○ | CONFIRMED | `lib/profound/cited-urls.ts:49` | An `event: error` in the stream throws without the event's data, so the log can't say why. |
| 6 | ○ | CONFIRMED | `lib/peec/cited-urls.ts:79`, `lib/profound/cited-urls.ts:21` | The two providers key pages differently, each following its vendor. Peec keeps `https://a.com/x/` and `https://www.a.com/x` as two rows (Peec returns two). Profound merges `utm_*`, `www.` and fragment variants. Renaissance's top variant pair: 882 and 16 chats. |
| 7 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/cited-sources-table.tsx:113` | The chips are a `radiogroup`, but every chip is a tab stop and the arrow keys do nothing (ARIA radio pattern). |
| 8 | ○ | CONFIRMED | `components/report-sections/peec-ai/parts/cited-sources.golden.test.tsx` | No test makes a fetcher reject and asserts that only this card shows the error. The shared `ReportErrorBoundary` is tested elsewhere. |
| 9 | ○ | CONFIRMED | `lib/aeo/cited-urls.ts` (`complete`) | A partial result is cached for an hour like a full one. It is labelled "Partial data for this period.", but the next view does not retry. |
| 10 | ○ | CONFIRMED | `lib/peec/cited-urls.ts:72` | If Peec returns one domain twice with different classifications, the last one wins. |

---

## §4 Detail

**1. Categories window.** Send `end_date` plus one day to `/v1/reports/citations` only, so it covers the stream's inclusive last day. Test: the categories request's `end_date` is the day after the window's end. Effect today: Source type only, and only for pages first cited on the last day. Used as a source % and Citation rate are unaffected.

**2. Stream timeout.** On staging, time Avenue Z at Last 90 Days with Previous Period. If either stream exceeds about 20 s, raise the timeout (keeping it under the 40 s export budget) or lower `MAX_URL_WINDOW_DAYS` for Profound. Both are one-line constants.

**3. Peec timeout.** Add an `AbortSignal.timeout` to `lib/peec/url-citations.ts` `post`. That file is shared by v1 parts, so it goes in its own PR with the v1 goldens as the guard.

**4.** Rebuild with `URLSearchParams` (`new URLSearchParams(kept).toString()`), which re-encodes. **5.** Include the first 200 characters of the event's `data` in the message (it carries no URLs or keys). **6.** No change; note it for Tina, since the same page can appear twice on a Peec client. **7.** Roving `tabIndex` plus ArrowLeft/ArrowRight. **8.** One case: `getPeecCitedUrls` rejects, the card shows "Cited Sources" in the boundary's message, and a sibling part still renders. **9.** Throw on `!complete` for Profound (a short stream is a vendor fault) and keep the note for a Peec walk that hits `maxPages`. **10.** Prefer `OWN`/`COMPETITOR` when classifications conflict.

---

## §5 Follow-ups

Fixes are tracked separately. None are applied here.

| Bucket | Items | Note |
|---|---|---|
| **Blocks the ship** | none | Nothing open changes a number shown for any client in production; the part is staging-only until slice 7. |
| Needs a live call first | 1, 2 | 2 is the highest value: time a 90-day Profound view on staging before Tina's QA of Avenue Z. |
| Correctness | 1 | Small. Can ride on this PR if Thomas prefers. |
| Decide together (Tina, open) | D3 the 92-day cutoff, D4 Profound URL-only rows and no Page type column, Citation Share dropped from the KPIs | Each is one constant or function: `MAX_URL_WINDOW_DAYS` and `providerHasPageType`. |
| Shared code, own PR | 3 | Touches a v1 path. |
| Cleanup | 4, 5, 6, 7, 8, 9, 10 | Any later slice. |
