# Code Review Record — `feat/aeo-technical-tab-feedback` (PR #816)

**Feature under review:** PR #816, `feat(aeo): Melena's feedback: hints for the crawl counts, a sortable issue list, and filled arcs`

**Diff range reviewed:** `eec8ffef..0a58b270` on `feat/aeo-technical-tab-feedback`, two commits. No unrelated code. Line numbers below are those of `0a58b270`.

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| Technical Performance | `components/report-sections/peec-ai/technical-audit/{health-tiles,issue-list,change-over-time}.tsx` |
| The Overview's arcs | `components/report-sections/peec-ai/v2/gauge.tsx` |

---

## AI-output review (before client delivery)

Claude drafted the three hints in §1, and clients will read them.

- **Reviewer:** Melena. #816 does not merge until she approves the text.
- **Checks:** the meaning is right for a Screaming Frog crawl, and it suits a client who has never used the tool.
- **Record:** in #816, with her name, the date and the final text.
- **Status:** waiting.

---

## §1 How it works

**What it does:** it explains the three crawl counts, lets a reader sort the issue list, and fills the arcs from their very start. No number changes.

- **The three counts** are the issue types Screaming Frog reports in its Issues Overview export, counted by the type it gives each one (`lib/technical-audit/sf.ts:151`). So "Issues: 14" is 14 kinds of problem, not 14 pages. The pages are the "URLs affected" line under the bars.
- **The hints** (`health-tiles.tsx:128`). They never print in the PDF:
  - **Issues:** Problems found on the site that should ideally be fixed. Start here.
  - **Warnings:** Things worth checking. Some need a fix, and others are fine as they are.
  - **Opportunities:** Possible improvements, not errors. These are lower priority, and the count doesn’t need to reach zero.
- **The order the list opens in** is unchanged. `priorityOf` (`lib/technical-audit/issues.ts:62`) multiplies three things: the severity's weight, the base-10 logarithm of the URLs affected plus one, and 1 plus 0.25 for each source after the first. So a severe issue on few pages can rank below a milder one on very many.
- **Sorting** (`issue-list.tsx:38` and `:45`):
  - A heading's first click puts the highest first, the second the lowest first, and the third goes back to the ranked order.
  - Within a severity, the most URLs come first in both directions. Other ties keep the ranked order.
  - The filters apply first, and the row numbers follow what is on screen.
  - The order lives in the page only. A reload goes back to the ranked order, and nobody else sees it.
  - The hidden issues and the PDF have plain headings. The PDF always prints the ranked order.
- **The arc's start** (`v2/gauge.tsx:76`): the grey track has round ends, and the fill had flat ones, so half a disc of grey showed below the fill. The fill now has its own half disc there. It sits wholly below the line the arc starts from, so a small value is not drawn larger than it is.
- **The arc's value end** (`v2/gauge.tsx:74`) stays flat below 100%. A round one would run about 3 points past the value and over the competitor mark. At 100% and over there is nothing to run past but the track's own round end, so the fill is round and covers it.
- **Who sees it:** the Technical Performance changes show on every snapshot. The arcs show only for a client with a start month, and no client has one yet.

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
- **Suites at `0a58b270`:** 770 test files and 11,413 tests pass, and so do `tsc` and `check:rsc`. ESLint on the changed files and `next build` passed just before the last rebase, which brought in #812 only.
- **Not checked:** a real client's data, a real client login, and the real export route. The hints were not compared with Screaming Frog's own definitions, because its site refuses automated reads.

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

One reported finding was wrong: that the sort arrows draw about 112px wide, because the design kit stretches every drawing under it. `peec-ai/design/frames.module.css:21` undoes that rule on these tabs, and the arrows measured 12px on the page.

---

## §4 Detail

**1. The stub at 100%.** Same cause as the one Melena reported, at the other end. Fixed with a round end once the arc is full. Tests cover 99.9, 100 and 130%.

**2. The broken heading.** The button's text could wrap, and its arrow then sat beside the full width of the column. The button now stays on one line. No test covers it, because the test page has no layout; it was checked in the browser.

**3. Just under 100%.** The round end goes by the real value and the label by the rounded one. Suggested fix, if it ever matters: go by the rounded one.

**4. Hover-only hints.** The "?" can't take focus. Every hint in the app works this way. Suggested fix: make it a button, in the shared component.

---

## §5 Follow-ups

- **Blocks the merge:** Melena's approval of the three hints.
- **Its own PR, after #813 merges:** a switch that hides "AI crawler visits vs. human visits" on Content Impact from clients. This is from the same feedback.
- **Cleanup:** finding 4, for all hints at once. Finding 3 only if a client ever shows it.
