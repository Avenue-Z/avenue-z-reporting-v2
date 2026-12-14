# Code Review Record — `fix/peec-whole-lists` (PR #749)

**Feature under review:** PR #749, `fix(peec): read the trend and prompt lists whole`

**Diff range reviewed:** `f36664b8..9bfdc6b3`, two commits on `fix/peec-whole-lists`, cut from `dev`. No unrelated code.

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| Paging, and the v1 Overview | `lib/peec/client.ts` |
| New Overview | `lib/peec/topics-prompts-v2.ts`, `visibility-v2.ts`, `models-v2.ts` |
| Tests | `lib/peec/whole-lists.test.ts` (new), `fetch-all-rows.test.ts`, the v2 fetchers' tests |

---

## §1 How it works

Peec returns brand figures as a list of rows, in pages. `fetchAllRows` (`lib/peec/client.ts:541`) asks for page after page until one comes back short.

**The lists were cut.**
- **Yearly trend:** one row per brand per day, read 500 rows at a time and stopped at 10,000. A client tracking many brands reached that before the end of the year, so part of the chart was missing.
- **Prompt figures:** one row per prompt, model and brand, read as a single page of 5,000.
- **Now:** both are read whole, 10,000 rows a page, up to a ceiling of 100,000. If a list ever reaches the ceiling, the log names the client and the list.

**What the prompt cut did.** In the live pulls we ran, the rows past 5,000 were almost all "not mentioned" rows (Peec's docs don't give the default order). Without them, a prompt's visibility was averaged only over the models that named the client: 2 mentions in 30 answers (6.7%) where the truth was 2 in 90 (2.2%). So some prompts read **too high**. No prompt had lost its figures.

**Blank fields.** When a brand isn't mentioned, Peec leaves its position, sentiment and sometimes share-of-voice fields out of the row. Adding a missing field gives "not a number", which wiped out the prompt's position. `withMeasuresFilled` (`:526`) counts a missing position or sentiment as none. It counts a missing share of voice as 0 only on a row with no mention; on a mentioned row it is left missing, so a field Peec renames shows as missing and not as a real 0%. The counts behind visibility are always sent, so they are not defaulted. Every place that adds these rows up now goes through it.
- The new Overview already read these rows whole, so its prompt table was **already** showing no rank for any prompt that at least one model never named, when all models were selected. This PR fixes that too.

**What people will see (Peec clients):**
- the older Overview's yearly chart is complete;
- visibility and share of voice go **down** for prompts that only some models name. These feed the PR Influence tab's per-topic visibility, share of voice and opportunity scores;
- missing ranks appear in the new Overview's prompt table;
- positions, brand rankings, and the table by model don't change.

Account leads should hear about the lower prompt figures before this reaches production.

**Cache:** all four changed fetchers have new versions, so an entry holding the old figures is never served.

---

## §2 Verification method

- **Live, read-only**, on two Peec clients, before and after:
  - the yearly trend has every day up to today on both; before, one was months short;
  - no mentioned prompt is left without a position, on either Overview; before, dozens per client were missing one on the new Overview;
  - prompt visibility and share of voice only went down, never up, and only for prompts that some model doesn't name;
  - positions, brand rankings and the table by model are identical to before;
  - the cached v1 result stays under 1.5 MB, against a limit of 2 MB.
- **Paging order, live (after Thomas's review):** Peec's docs don't say what order rows come in when `order_by` is left out, and offset paging is only safe if that order holds between pages. On both Peec clients, the prompt list for the last 30 days and for the year so far (up to three pages of 10,000) was read in pages and as one request (`limit` 500,000), twice. Every read had the same row count and the same (prompt, model, brand) keys, with none repeated and none missing. The single request was also somewhat faster.
- **Speed, single runs:** the new Overview's visibility data came back in about 2 to 3 seconds, against 7 to 15 before, because a long list now needs far fewer requests.
- **Tests fail without the fix:** the missing-field tests were run without their fixes and failed. 15 separate deliberate breakages on the first commit (page size, ceiling, each filled field, each warning, each list) each failed at least one test.
- **Suites:** `lib/peec` 303 tests pass in UTC and Tokyo time. `tsc` is clean. Full run at `9bfdc6b3`: 713 of 714 files, 10,150 of 10,151 tests. The one failure, `paid-media/overview/index.window.test.tsx`, also fails on `dev` from 11 December and is fixed in #746.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED, fixed on the branch | `lib/peec/client.ts:526` | Reading the lists whole brought in rows with missing fields, which would have removed the position from dozens of prompts per client on the older Overview. Found by the live comparison. |
| 2 | ● | CONFIRMED, fixed on the branch | `lib/peec/models-v2.ts`, `visibility-v2.ts`, `client.ts` (brand totals) | Three more places added the same missing fields. With no tracked brand named in a window or a channel, share of voice became "not a number". |
| 3 | ○ | CONFIRMED, fixed on the branch | `lib/peec/client.ts:526` | Filling share of voice on mentioned rows would have hidden a renamed field behind a real-looking 0%. |
| 4 | ○ | CONFIRMED, fixed on the branch | comments in `topics-prompts-v2.ts`, `whole-lists.test.ts` | Four comments were untrue after the change. |
| 5 | ● | CONFIRMED in code, existing | `lib/peec/client.ts:681` and the requests after it | The v1 Overview reads its websites (5,000 rows), search queries (2,000), brands by model (2,000, the LLM breakdown) and websites by model (10,000) in one page each, with no warning if one is full. Brands by model is small by shape (brands times channels), so it is the least likely to fill. Whether any client reaches these limits was not checked. |

---

## §4 Detail

**1–4.** Fixed on the branch. 1 to 3 have tests that fail without their fixes.

**5. Other single-page lists.**
- *Mechanism:* each request sets a fixed limit and never asks for a second page, so a longer list is cut without a word, as the two lists in this PR were.
- *Fix:* log when a page comes back full, naming the client; page the ones that do.

---

## §5 Follow-ups

- **Blocks the ship:** none.
- **Correctness:** 5. Start with the warning, which shows whether any client is affected.
- **Could simplify:** reading each list as one request (`limit` up to 500,000) would remove the reliance on Peec's unstated default order. The live check above found no difference today, so this is optional.
