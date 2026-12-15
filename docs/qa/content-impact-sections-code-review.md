# Code Review Record — `perf/content-impact-sections` (PR #798)

**Feature under review:** PR #798, `perf(aeo): Content Impact shows each section as its data arrives`

**Diff range reviewed:** `a6c92323..c1e5346d` on `perf/content-impact-sections`, cut from `dev`. It includes a merge of `dev` at `fb21afc4` (#789 and #792). No unrelated code. The last two commits, `5bb22c59` and `c1e5346d`, answer Thomas's review (finding 5).

**Plan and design:** `docs/superpowers/plans/2026-12-10-aeo-loading-speed.md` (Tasks 3 and 4) and `docs/superpowers/specs/2026-12-10-aeo-loading-speed-design.md`.

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files (under `components/report-sections/peec-ai/` unless said) |
|---|---|
| The page's frame | `content-impact.tsx` |
| Every request | `content-impact-sections/requests.ts` |
| The sections | `content-impact-sections/{kpis,content,discovery,momentum,crawlers,gaps,narrative}.tsx` |
| Shared maths, frames and titles | `content-impact-sections/{derive.ts,cards.tsx,heads.ts,gaps-head.ts}` |
| Titles only | `content-performance-table.tsx`, `prompt-gaps.tsx` |
| The staff health check | `content-impact.tsx`, `lib/health/collector.ts`, a comment in `lib/health/probe.tsx` |
| Tests | `content-impact.golden.test.tsx` and its snapshot, `content-impact-sections/*.test.*`, `__fixtures__/` |
| Docs and comments | `MAINTAINING.md`, `app/api/cache-warm/route.ts`, `scripts/perf-walk.ts` |

---

## §1 How it works

**The question it answers:** why did Content Impact show nothing for 16 to 36 seconds on a first load, and what changed?

- **Before.** The tab asked for all its data at once, waited for every answer, then drew everything. The slowest request is Peec's prompt coverage walk, which pages through every tracked prompt. Two traffic numbers that were ready in under a second waited for it.
- **Now.** `startContentImpact` (`requests.ts`) still starts every request at once. The page's frame (`content-impact.tsx`) waits for none of them on a normal page. Each section waits for its own requests only, and shows a placeholder with its title until they arrive.

| Section | Waits for |
|---|---|
| AI Referral Traffic, Organic Traffic | GA4 sessions by source and channel |
| Citation Share | The Peec overview |
| Prompt Coverage | The Peec overview and the coverage walk |
| Content performance table | Calendar, GA4 per page, Peec citations per page, coverage |
| How quickly does new content get found? | Calendar, Peec overview, GA4 first visits |
| Which pages are gaining or losing momentum? | Calendar, GA4 per page and channel, Peec citations |
| AI crawler visits vs. human visits | Profound crawler visits and GA4, together |
| Prompt gaps | The coverage walks and the Peec overview |

- **No number changed.** Every figure has the same source, formula, date window and filter as before. The calculations were moved, not rewritten. The headline numbers live in `derive.ts`, so the tiles and the AI narrative (switched off today) can't disagree.
- **Each request is made once.** Two sections that need the same answer wait for the same request. The Peec overview is still asked for by the preset's name ("last 30 days"), so it still shares its cached copy with the old Overview.
- **Two requests are gone.** Peec agent analytics, and GA4 sessions by landing host and source. Nothing on the page read either one.
- **When a request fails.** It is logged once, and only the sections that read it show `None`, `--` or their empty text, exactly as they did before. If a section's own code throws, that section shows an error card and the rest of the page stays.
- **Prompt gaps stays hidden from clients.** It is off for a client viewer unless staff switch it on. The frame decides this before it draws anything, so a client never sees the placeholder either. The block's title and description are in their own file, which no browser code may import, and a test checks that.
- **The staff health check waits for everything.** `?health=1` lists what the page fetched and whether any of it failed. It is the one case where the frame waits: first for every request, then for every section, so a crash in one is reported too (finding 5).
- **The PDF waits for every section.** Each placeholder carries `data-export-pending`, the mark the export already waits on.

**What people will see:** the page's frame at once, the two traffic tiles in about a second, then each section as it arrives. The finished page is the same as before.

---

## §2 Verification method

- **A golden of the settled page, written first.** `719b4e96` pins the whole rendered tab on the old code in eight cases: with and without a comparison, a model filter, a client viewer, a client without GA4, every request failing, and the overview or coverage failing alone. Its snapshot has not changed since, so the split page settles to the same markup.
- **The golden can fail.** The final reviewer changed nine single values (a date window, a model filter, a swapped pair and so on) and each turned it red. It doesn't see a changed GA4 row limit; `requests.test.ts` pins those.
- **Old against new, 315 times.** The final reviewer rendered the old and the new page in 315 combinations of range, comparison, model filter, viewer and failed or empty request. The markup was identical in all of them. The log lines and requests differed only by the two dropped requests and the two new log lines in finding 3.
- **Each section waits for its own requests only.** A table-driven test (`streaming.test.tsx`) releases exactly the listed requests and checks the section draws, then holds exactly those and checks it doesn't. Making one section wait for one more request turned it red.
- **Each task was reviewed on its own,** for the plan and for quality, then the whole branch. One finding needed a fix (finding 1), and its re-review was clean.
- **The health check, reproduced and then fixed.** Thomas reproduced it first: with Peec failing after a delay, `dev` says `down`, and `dba28f4d` sends an empty list and says `ok`. `health.test.tsx` repeats that through the real probe, collector and fetch recorder, with only the vendors' answers made up.
  - The first version of the file had 12 tests. At `dba28f4d`, 11 of them failed; the one that passed checks that the normal page doesn't wait.
  - With the fix they pass, and the sources listed are those of the old code, less the two dropped requests, for no comparison, the previous period and the previous year.
  - Taking out the wait for requests, taking out the run of the sections, or making a normal page wait each turns a test red. The file now crashes each of the nine sections in turn, 21 tests in all.
  - A separate reviewer found nothing critical or important, and ran the frame against React's production server build: every section ran, and a crash in any of them was reported.
  - On a production build of `c1e5346d`, with Avenue Z's real data, the last 30 days against the previous period, the URL took 27.1 s and said `ok` with every vendor source listed. With an invalid Peec key it said `down`, named `peec.getOverview` with Peec's 401, and still listed GA4, the calendar and Profound.
- **Cold timings, at `5cbd70fc`.** One dev server, cache off, last 30 days, `dev` and the branch in turn, minutes apart. Seconds until shown:

| Client and comparison | `dev`: everything | Branch: first numbers | Branch: Citation Share | Branch: everything |
|---|---|---|---|---|
| Renaissance, none | 30.8, 29.1, 25.7 | 0.7, 1.0, 0.7 | 8.7, 10.8, 7.5 | 24.8, 27.1, 23.5 |
| Renaissance, previous period | 36.2, 29.6 | 0.7, 0.7 | 8.0, 8.8 | 26.0, 32.4 |
| Avenue Z, previous period | 23.6 | 0.7 | 14.1 | 30.5 |

  - The branch finished sooner in four pairs of six and later in two. That is within how much Peec varies: the same `dev` code took 15.8 to 25.9 s half an hour earlier. So the whole page is neither faster nor slower; it just no longer waits to show what it has.
- **PDF, at `ffde6bfd`.** Avenue Z, November 2026, with and without a comparison, exported from a production build of `dev` and of the branch. The text is identical except the export time. The page images are identical except that time and one axis label that sits under a pixel to the left.
- **Browser, at `5cbd70fc`** (the server's output at `ffde6bfd`)**.** The real page as staff and as a client viewer, with the app's sidebar:
  - Sections filled in one by one and nothing moved (measured layout shift 0).
  - Prompt gaps never appeared for the client, in the page or in what the production server sent.
  - The production page carries no raw request data.
- **Suites at `c1e5346d`:**
  - The full run passed: 755 files, 11,006 tests. Thomas also ran 11,009 tests on `dba28f4d` merged with `dev` of that day.
  - `tsc`, changed-file ESLint (default output) and the production build are clean. `check:rsc` passes, run from a checkout outside `.claude/worktrees`.
  - The six `prefer-const` errors `content-impact.tsx` had on `dev` are gone: that code moved, and was fixed where it moved.

The commits after those three add only the Prompt gaps file move, placeholder heights, comments, the merge of `dev` and the health check fix, which a normal page never reaches. Content Impact's golden passes on the final commit.

**Not checked:** the three corrected placeholder heights in a browser (they were set from its measurements); timings on staging or production, which have warm caches for the default range; and what a visitor sees if the server's own time limit ends the page while sections are still loading.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED, fixed on the branch | `content-impact-sections/gaps-head.ts` | The hidden Prompt gaps block's title and description shared a file with the table's, which browser code imports. The production build left them out of the browser files, but only because nothing there used them. |
| 2 | ○ | CONFIRMED, fixed on the branch | `content-impact.tsx` | The Prompt gaps placeholder was about 400 px shorter than the real block, and two others about 30 px. |
| 3 | ○ | CONFIRMED, fixed on the branch | `content-impact-sections/requests.ts:236, 244` | A failed coverage walk showed `None` or `--` and logged nothing. Two log lines are new: `Coverage error:` and `Prompt gaps prior error:`. |
| 4 | ● | CONFIRMED, existing | `content-impact-sections/requests.ts:97` | Presets become dates in more than one place, so a page loaded as midnight UTC passes can mix two windows. |
| 5 | ● | CONFIRMED, new in this PR, fixed in `5bb22c59` | `content-impact.tsx:67` at `dba28f4d` | Raised by Thomas as a blocker. `?health=1` on this tab listed no sources and said `ok` during an outage. On `dev` it waited and said `down`. |
| 6 | ○ | CONFIRMED, existing | `content-impact-sections/requests.ts:135` | When a custom comparison is exactly the previous period, the coverage walk is made twice. |
| 7 | ● | CONFIRMED, existing | `content-impact-sections/requests.ts:152-227` | The GA4 queries stop at 1,000 or 2,000 rows without saying so and without an order, so a large site can lose pages. |
| 8 | ● | CONFIRMED, existing | `content-impact-sections/requests.ts:229` | Momentum's current citations always cover the last 30 days, whatever range is picked, while its prior citations follow the comparison. On any other range the two windows don't match. |
| 9 | ○ | CONFIRMED | `lib/peec/agent-analytics.ts:307` | `getAgentAnalytics` has no caller left in the app. One test still uses it. |
| 10 | ○ | CONFIRMED, existing | `prompt-gaps-table.tsx:59` | This browser file holds its own "No prompt gaps in this period" and column labels. They are generic words, not prompts. |

---

## §4 Detail

**1. The hidden block's words.**
- *Mechanism:* titles moved to `heads.ts` so that a section and its placeholder share them. The content table is browser code and imports that file, which also held the Prompt gaps words.
- *Fix (done):* they are in `gaps-head.ts`. `gaps-head.test.ts` follows the imports of every browser file in the folder and fails if one reaches the words.

**4. Midnight UTC.**
- *Mechanism:* the frame turns the preset into dates once, and each request given the preset's name does so again. #789 closed the same gap in the new Overview (finding 11 in its record, #790; finding 14 there is this one).
- *Why it is left:* closing it here means asking Peec for the overview by dates, which ends the cached copy shared with the old Overview and adds a request. The task ruled that out.
- *Fix, in PR 4 of the look plan:* pass one fixed `custom:` range into the tab on a new view. **Mind one trap:** `planOwnedCitations` compares owned citations only when the range is literally `last_30_days`. Fixed dates would silently drop the Δ on Owned citations, so that check has to change with it.

**5. The health page.**
- *Mechanism:* the probe runs the tab's component and reads what was fetched the moment it returns. Since the split the component returned before its requests finished, and an empty list counts as `ok`. A section that crashed was missed the same way: on `dev` it failed the whole component, which the probe reports.
- *Who is affected:* staff opening this tab with `?health=1`. At `dba28f4d` they got a false `ok` during an outage. The hourly sweep asks for the AEO section without a tab, so it has never covered this one, and no client can open the check.
- *Correction:* this record first filed it as a follow-up. That was wrong: the check worked on `dev`, so it is a regression and belongs in the gate.
- *Fix (done, `5bb22c59`):* while a health collector is active, the frame waits for every request, then runs every section. A normal page has no collector and waits for neither. Tests: `content-impact-sections/health.test.tsx`, extended in `c1e5346d`.

**6. The same walk twice.**
- *Mechanism:* the check compares the word `previous_period`, not the dates. It costs one extra slow request and changes no number.
- *Fix:* compare the dates, in `requests.ts` and in `gaps.tsx`, which must agree.

**7 and 8.** For 8, `getUrlCitations(clientSlug)` is called without dates, so it falls back to its own 30-day window (`lib/peec/url-citations.ts`, `last30`). Both fixes would change numbers, so neither belongs in a speed change. Each needs its own PR and a check against a client's real data.

**Where the build differs from the plan.**
- The two unread requests are dropped. The plan had them kept behind the narrative switch, but nothing reads them even with it on.
- Citation Share still shows `None` when the overview fails. The plan's test said `--`, but the rule was that no word changes.
- `narrative.tsx`, `derive.ts`, `heads.ts` and `gaps-head.ts` are extra files.
- The Prompt gaps placeholder is drawn only where the block itself may show.

---

## §5 Follow-ups

- **Blocks the merge:** finding 5. It is fixed in `5bb22c59` and tested, but **the gate stays open until Thomas re-reviews #798.** Paul's review is also still needed.
- **PR 4 of the look plan (Content Impact's new look):** finding 4 with its trap. Also: `SectionSkeleton` and `KpiSkeleton` need the new look too, or the page loads in the old frames; the content table and Prompt gaps draw their own frames; and no browser file may import `gaps-head.ts`.
- **Correctness, each in its own PR because numbers change:** findings 7 and 8.
- **Cleanup:** findings 6, 9 and 10. With 9, item 15 of `docs/qa/profound-crawler-chart-code-review.md` (the leftover Peec fetch) is done.
