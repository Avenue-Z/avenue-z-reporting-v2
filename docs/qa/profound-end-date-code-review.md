# Code Review Record — `fix/profound-end-date` (PR #747)

**Feature under review:** PR #747, `fix(profound): include the last day of the range`

**Diff range reviewed:** `f36664b8..71cd111c`, four commits on `fix/profound-end-date`, cut from `dev`. No unrelated code.

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| The dates sent to Profound | `lib/profound/report-window.ts` (new) |
| Fetchers that use them | `lib/profound/client.ts` (v1 Overview), `visibility-v2.ts`, `models-v2.ts`, `topics-prompts-v2.ts`, `cited-urls.ts` |
| Tests | `lib/profound/report-window.test.ts` (new) and the five fetchers' tests |

---

## §1 How it works

Our ranges include both ends: "1–7 Dec" means seven days. Profound's `/v1/reports/visibility` and `/v1/reports/citations` read `end_date` as midnight at the **start** of that day, so the last day was never counted.

- **Before:** every figure from those two reports missed the range's last day. A one-day range failed outright, because Profound answers 422 when start equals end. On 1 January the year-to-date request starts and ends on the same day, so the whole Overview would have failed.
- **After:** the end is sent as the following day, and never later than Profound's today (`profoundReportWindow`, `report-window.ts:26`).
- **Which "today":** Profound reads a date without a time zone as midnight US Eastern, daylight saving included. `profoundToday()` (`:17`) is therefore the US Eastern date. With a UTC date, Profound refuses the request from 00:00 UTC until midnight Eastern. The year-to-date request already failed that way every evening before this PR.
- **An unfinished day is not counted.** Profound has no complete figures for today, so a range ending today stops at yesterday. The comparison period drops the same number of last days (`profoundReportWindows`, `:39`). Otherwise "This Month" on the 10th would compare 9 days with 10, and raw citation counts would show a fall that did not happen.
- **No finished day at all** (today alone, 1 January's year to date, a future range): no request is sent and the section shows its empty state.
- **Not changed:** sentiment (`/v2/reports/sentiment`) and the prompt-answer stream include their end date, so their requests are as before. Profound documents both: the answers stream's dates are "YYYY-MM-DD, ET, inclusive" ([query answers v2](https://docs.tryprofound.com/rest-api/reports/query-answers-v2.md)), and the v2 reports take inclusive Eastern dates ([date ranges](https://docs.tryprofound.com/rest-api/date-ranges)).
- **Cache:** each changed fetcher has a new version, so an entry holding the short range is never served.

**What people will see:** visibility, share of voice, position and citation figures for Profound clients move a little, because one more day is counted. Trend lines gain their last finished day. No formula changed. Account leads should hear about it before it reaches production.

**Deadline:** this has to be in production before 1 January 2027, or the Overview fails that day for every Profound client.

---

## §2 Verification method

- **Live, read-only** (report requests only, nothing written):
  - a week's daily report has rows for all seven days; before, it had six;
  - for a full week, every brand's and every site's figures equal the sum of its seven days fetched one at a time;
  - the old code asked for 1–7 December returns exactly what the new code returns for 1–6 December, so the missing day is the only difference;
  - Overview, visibility, models, topics and prompts, cited pages, a one-day range and a range ending today all load; both trends end on the last finished day;
  - at 02:43 UTC on 11 December Profound refused an end date of 11 December with "must be before today (2026-12-10)"; by 06:47 UTC its today was the 11th. That matches its documentation.
- **Tests fail without the fix:** with round 1's code put back, 7 of the new tests fail. 14 separate deliberate breakages (the extra day, the cap at today, the comparison's length, Eastern against UTC, each fetcher's windows, Cited Sources' empty result) each failed at least one test.
- **Day counts:** about 349,000 combinations of today, range and comparison mode were recomputed. Current and comparison windows are always equal, except "previous year" when the selected range contains 29 February (an existing leap-year rule).
- **Coverage:** `lib/`, `app/`, `scripts/` and `components/` were searched. Every app request to the two reports goes through the helper.
- **Suites:** `lib/profound` 281 tests pass in UTC, New York and Tokyo time, and with the clock at 02:43 UTC on 11 December. `tsc` is clean. Full run at `71cd111c`: 713 of 714 files, 10,168 of 10,169 tests. The one failure, `paid-media/overview/index.window.test.tsx`, also fails on `dev` from 11 December and is fixed in #746.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED, fixed on the branch | `lib/profound/cited-urls.ts:253` | With today alone selected, Cited Sources had no categories but still fetched answers, so it labelled every page "Other", the client's own included. |
| 2 | ● | CONFIRMED, fixed on the branch | `lib/profound/report-window.ts:39` | A range ending today compared unequal numbers of days. |
| 3 | ● | CONFIRMED, fixed on the branch | `lib/profound/report-window.ts:17` | "Today" was the UTC date, which Profound refuses in the evening, US time. |
| 4 | ○ | CONFIRMED, fixed on the branch | `lib/profound/topics-prompts-v2.test.ts` | One test used the real clock and would have failed in CI every evening, US time. |
| 5 | ● | CONFIRMED | `lib/cache.ts:141` | Cache keys use the UTC day, but these windows turn over at midnight Eastern. A result from the evening can be served once the next morning. |
| 6 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/kpi-values.ts:176` | With no finished day in the range, staff see "Brand not identified", which reads as a setup problem. |
| 7 | ● | PLAUSIBLE | `lib/profound/cited-urls.ts:208`, `sentiment.ts:150`, `sentiment-kpi.ts:36` | The unchanged requests can still be sent Profound's tomorrow in the evening hours. Whether those endpoints refuse it is not known. |
| 8 | ● | CONFIRMED, existing | `lib/profound/client.ts:539` | The v1 Overview reads one page of 2,000 rows with no warning when it is full (#607, finding 3). The v1 yearly trend therefore starts later than the new Overview's. |

---

## §4 Detail

**1–4.** Fixed on the branch, each with a test that fails without its fix.

**5. An evening result served the next morning.**
- *Mechanism:* at 9 pm Eastern on a Monday, "This Week" runs Monday to Tuesday in UTC, but Profound's today is Monday, so there is no finished day and the empty result is cached under Tuesday's key. Next serves an expired entry once while it refreshes, so the first person on Tuesday morning can see the empty page. Reloading fixes it. Before this PR that evening request failed instead.
- *Fix:* let `cached()` take the day to key on, and pass `profoundToday` for the Profound fetchers.

**6. "Brand not identified" on an empty range.**
- *Mechanism:* the tile reads "no client row" as "client not configured". It shows on "This Week" on a Monday, "This Month" on the 1st and "Year to Date" on 1 January. Clients do not see the tile.
- *Fix:* say "No data for this period" when there are no rankings at all.

**7. Requests this PR leaves alone.**
- *Mechanism:* a range ending on the UTC date is one day ahead of Profound's between 00:00 UTC and midnight Eastern.
- *Fix:* make one live request in that window. If it is refused, cap the end at `profoundToday()`.

**8. The 2,000-row page.**
- *Mechanism:* a year of daily rows for every brand does not fit in one page.
- *Fix:* page the request as the new Overview does.

---

## §5 Follow-ups

- **Blocks the ship:** none.
- **Correctness:** 5 and 8. 8 is the more valuable, because it is wrong all day, not once in a morning.
- **Needs a live call first:** 7, between 7 pm and midnight Eastern.
- **Cleanup:** 6.
