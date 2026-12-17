# Code Review Record — `feat/aeo-technical-tab-feedback` (PR #816)

**Feature under review:** PR #816, `feat(aeo): Melena's feedback: hints for the crawl counts, a sortable issue list, and filled arcs`

**Diff range reviewed:** `eec8ffef..de043794` on `feat/aeo-technical-tab-feedback`, four commits. No unrelated code. The last two change the hints' wording only: `96e6ebd5` answers Thomas's review (finding 5), and `de043794` a later review round (finding 6). Line numbers below are those of `de043794`.

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| Technical Performance | `components/report-sections/peec-ai/technical-audit/{health-tiles,issue-list,change-over-time}.tsx` |
| The Overview's arcs | `components/report-sections/peec-ai/v2/gauge.tsx` |

---

## AI-output review (before client delivery)

Claude drafted the three hints in §1, and clients will read them.

- **Reviewer:** Melena. #816 could not merge until she approved the text.
- **Checks:** the meaning is right for a Screaming Frog crawl, no hint ranks a whole category, and the text suits a client who has never used the tool.
- **Meaning against the vendor's definition:** Thomas checked the first draft against [Screaming Frog's guide](https://www.screamingfrog.co.uk/seo-spider/tutorials/quick-start-guide/#finding-errors-issues) and two hints were wrong (finding 5). The Opportunities hint was reworded again after that check (finding 6). The text in §1 is the current one.
- **Record:** in #816, with her name, the date and the final text.
- **Status:** approved by Melena on 2026-12-17, with no changes. Paul passed on her answer. The final text is the corrected one in §1.

---

## §1 How it works

**What it does:** it explains the three crawl counts, lets a reader sort the issue list, and fills the arcs from their very start. No number changes.

- **The three counts** are the issue types Screaming Frog reports in its Issues Overview export, counted by the type it gives each one (`lib/technical-audit/sf.ts:155`). So "Issues: 14" is 14 kinds of problem, not 14 pages. The pages are the "URLs affected" line under the bars.
- **The hints** (`health-tiles.tsx:128`). They never print in the PDF:
  - **Issues:** Problems found on the site that should ideally be fixed.
  - **Warnings:** Things worth checking. Some need a fix, and others are fine as they are.
  - **Opportunities:** Possible improvements, not errors. Some are worth making, and others may not suit the site.
- **Type is not priority.** The export gives each issue a type and, in a column of its own, a priority (`lib/technical-audit/sf.ts:129`). Screaming Frog's own example is a warning with a high priority. So the hints say what a category is and never which to fix first. That priority feeds the Severity in the issue list, which takes the highest one when several tools report the same issue.
- **The order the list opens in** is unchanged. `priorityOf` (`lib/technical-audit/issues.ts:62`) multiplies three things: the severity's weight, the base-10 logarithm of the URLs affected plus one, and 1 plus 0.25 for each source after the first. So a severe issue on few pages can rank below a milder one on very many.
- **Sorting** (`issue-list.tsx:38` and `:45`):
  - A heading's first click puts the highest first, the second the lowest first, and the third goes back to the ranked order.
  - Within a severity, the most URLs come first in both directions. Other ties keep the ranked order.
  - The filters apply first, and the row numbers follow what is on screen.
  - The order lives in the page only. A reload goes back to the ranked order, and nobody else sees it.
  - The hidden issues and the PDF have plain headings. The PDF always prints the ranked order.
- **The arc's start** (`v2/gauge.tsx:76`): the grey track has round ends, and the fill had flat ones, so half a disc of grey showed below the fill. The fill now has its own half disc there. It sits wholly below the line the arc starts from, so a small value is not drawn larger than it is.
- **The arc's value end** (`v2/gauge.tsx:74`) stays flat below 100%. A round one would run about 3 points past the value and over the competitor mark. At 100% and over there is nothing to run past but the track's own round end, so the fill is round and covers it.
- **Who sees it:** the Technical Performance changes show on every snapshot. The arcs show on any Overview that uses the new model gauges. That is a page in or after the client's start month, or any other page whose saved layout has version 2 of that part (`v2/layout.ts:31-41`). The saved layout is the stored template for every client, plus the client's own changes. On 2026-12-16 the local development database had no start month and no version 2 in either. Production was not checked.

---

## §2 Verification method

- **Tests first:** the new tests were run before each change and failed, then passed.
- **Existing snapshots:** every changed line was counted.
  - `text.golden`: the three hints and their "?" marks, and nothing else. The PDF cases did not change.
  - `llm-breakdown.v2.golden`: one start shape for each of the three filled arcs, and a round end on the one over 100%.
- **In a browser,** on a development server with made-up data:
  - Arcs at 0, 0.5, 1.75, 5, 17.3, 50 and 100%, and with no data, on screen and in a PDF.
  - Both headings clicked through all three steps, and the row order read back each time.
  - The tab as staff at 1280px and as a client at 375px: the page never scrolls sideways. At 768px the table scrolls inside its card, by the same amount as with the old headings.
  - The PDF has no hint and no sort button, and its rows are in the ranked order.
- **A separate review** of the whole diff, by an agent that did not write it. It also drew the old and new arcs at ten times their size and counted the grey pixels at the start: none are left. Its findings are in §3.
- **Thomas's own run at `0a58b270`:** targeted tests, types, lint and `check:rsc` pass. He also confirmed the sorting, its ties and filters, the ranked order in the export, and the arcs in Chrome at no data, zero, partial, full and over 100%.
- **Suites at `96e6ebd5`:** 770 test files and 11,413 tests pass in CI, with types, the build and `check:rsc`. ESLint on the changed files passes. On the author's machine, which was overloaded, one or two database tests timed out in full runs; the one that timed out both times passes alone, three times out of three.
- **At `de043794`:** the 1,143 tests of the AEO tabs pass, with types, ESLint and `check:rsc`. Only the hint's text differs from `96e6ebd5`.
- **Not from this PR:** CI's dependency scan fails at `96e6ebd5`, because an advisory for `vite` (GHSA-p4f5-76q4-ffq7) was published that day. It has its own PR, and the scan has to pass before #816 merges.
- **Not checked:** a real client's data, a real client login, and the real export route. The vendor's definitions were checked by Thomas only: its site refuses automated reads.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED, fixed before the PR | `v2/gauge.tsx:74` | At 100% the grey stub also showed at the right end of the arc |
| 2 | ○ | CONFIRMED, fixed before the PR | `issue-list.tsx:59` | The "URLs affected" heading broke onto two lines and left its arrow at the far side of the column |
| 3 | ○ | CONFIRMED, left as is | `v2/gauge.tsx:74` | A value from 99.95% to 99.99% prints as 100.0% and keeps the stub at the right end |
| 4 | ○ | CONFIRMED, was there before | `components/ui/info-tooltip.tsx` | Hints open on hover only, so a keyboard can't reach them |
| 5 | ● | CONFIRMED (Thomas), fixed in `96e6ebd5` | `health-tiles.tsx:128`, `:130` | Two hints gave a whole category a priority: "Start here" for Issues and "lower priority" for Opportunities |
| 6 | ○ | CONFIRMED, fixed in `de043794` | `health-tiles.tsx:130` | The Opportunities hint still played its category down: "The count doesn’t need to reach zero" |

One reported finding was wrong: that the sort arrows draw about 112px wide, because the design kit stretches every drawing under it. `peec-ai/design/frames.module.css:21` undoes that rule on these tabs, and the arrows measured 12px on the page.

---

## §4 Detail

**1. The stub at 100%.** Same cause as the one Melena reported, at the other end. Fixed with a round end once the arc is full. Tests cover 99.9, 100 and 130%.

**2. The broken heading.** The button's text could wrap, and its arrow then sat beside the full width of the column. The button now stays on one line. No test covers it, because the test page has no layout; it was checked in the browser.

**3. Just under 100%.** The round end goes by the real value and the label by the rounded one. Suggested fix, if it ever matters: go by the rounded one.

**4. Hover-only hints.** The "?" can't take focus. Every hint in the app works this way. Suggested fix: make it a button, in the shared component.

**5. Priority in the hints.** The crawl keeps type and priority apart, so a warning can matter more than an issue, and a client told to start with Issues could leave it. Both phrases are gone. The third hint never ranked its category and did not change.

**6. Opportunities played down.** An opportunity can have a medium priority, and the list under the tiles shows it. A client told that the count can stay could leave one that matters. The hint now says that some are worth making, as the Warnings hint does.

---

## §5 Follow-ups

- **Nothing blocks the merge.** Melena approved the three hints, in the corrected wording, on 2026-12-17.
- **Its own PR, after #813 merges:** a switch that hides "AI crawler visits vs. human visits" on Content Impact from clients. This is from the same feedback.
- **Cleanup:** finding 4, for all hints at once. Finding 3 only if a client ever shows it.
