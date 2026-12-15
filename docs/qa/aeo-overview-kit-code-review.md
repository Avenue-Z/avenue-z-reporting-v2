# Code Review Record — `feat/aeo-overview-kit` (PR #792)

**Feature under review:** PR #792, `feat(aeo): the new Overview on Organic Social's design kit`

**Diff range reviewed:** `0f3d3801..45e8522b`, seven commits and one merge of `dev` on `feat/aeo-overview-kit`. No unrelated code.

**Second round:** `45e8522b..54b24d57`, the merge with #789 and the spacing around its boxes. It is in §6. Line numbers in §1 to §5 are those of `45e8522b`.

**Plan and design:** `docs/superpowers/plans/2026-12-10-aeo-organic-look.md` (PR 3 = Tasks 11–13) and `docs/superpowers/specs/2026-12-10-aeo-organic-look-design.md` (section 7), both in #772.

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files (under `components/report-sections/peec-ai/`) |
|---|---|
| Page frame and section headers | `design/frames.tsx`, `design/frames.module.css` (new), `index.tsx`, `v2/overview-body.tsx`, `v2/section-nav.tsx`, `provider-tabs.tsx` |
| Cards, tiles, pills, chart | `parts/kpi-cards.v2.tsx`, `parts/cited-sources.tsx`, `v2/{kpi-tile,kpi-editor,brand-trend-chart,gauge,model-gauge-grid,topics-section,topic-matrix,deltas-switch}.tsx`, `v2/switch-pill.tsx` (new) |
| Tables | `sortable-table.tsx`, `v2/{brand-table,prompt-performance-table,cited-sources-table,delta-columns}.tsx` |

---

## §1 How it works

**What it does:** the v2 AEO Overview, on both its Peec and Profound tabs, is drawn with the design kit Organic Social already uses. It is styling only.

- **Where every number comes from:** the same place as before. No fetcher, formula, filter, rounding or wording changed, so "how is this calculated?" has the same answer as before this PR. A test pins every word and number on the page, on screen and in the PDF (§2).
- **Who sees it:** `PeecAIReport` wraps the page in the kit's frame when the resolved layout is v2 (`index.tsx:342`). That is a client whose range falls in or after their start month (#776), or one with v2 pinned in their config the old way, as on staging. No client has a start month yet. Everyone else gets today's markup.
- **The frame** (`AeoPage`, `design/frames.tsx:8`) carries the kit's root class, which holds its colors and font, plus the page glow and 40px between blocks. The kit is imported from `organic-social/design/`, not copied, so a change to the kit changes both reports.
- **Why there is a small stylesheet beside it** (`design/frames.module.css`). The kit is plain CSS in no cascade layer, so it beats every Tailwind class on the same element. Where this page must differ from the kit, a rule wins by being more specific, never by load order:
  - **Icons and charts:** the kit stretches every svg to fill its card, for its own charts. `revert-layer` hands sizes back to Tailwind (`:13`), so sort icons and gauges keep theirs.
  - **Tables:** headers may wrap, and cells have 12px sides instead of 20px, because these tables have up to eight columns. The PDF's own table rules still win over all of them, so the tables fit the printed page.
- **The shared table** (`sortable-table.tsx`) takes an optional `look="kit"`. Only the three v2 tables pass it. Content Impact, PR Influence, v1 and the old Profound view don't, and get the same markup as before.
- **The trend chart:** the client's line alone has a soft fill under it. It is the same line closed down to the axis, so it adds no data. Competitors stay plain lines.
- **KPI tiles:** columns depend on what a 30px number needs. Five tiles are two across from 768px, 3 + 2 from 1280px and five across from 1440px.

---

## §2 Verification method

- **Each task reviewed on its own,** spec first, then code. Then the whole branch was reviewed. It found four small items, fixed in one pass, and the re-review of that pass was clean.
- **Words and numbers:** `v2/overview-text.golden.test.tsx` was committed before any styling (`319d334d`). It renders the loaded page on screen, in the PDF and in the states that need a click. Its snapshot has that one commit only.
- **The plain table:** `sortable-table.kit.test.tsx` recorded the table without `look` before the change (`f108e32c`), and that snapshot has not changed since.
- **Other reports:** the only existing snapshots that changed are the seven v2 Overview parts' own. None from v1, PR Influence, Content Impact, Technical Audit or Organic Social changed.
- **Stylesheet rules:** `design/frames.test.tsx` reads the kit's, this page's and the PDF's stylesheets and compares how specific the rules are. A rule that would beat the PDF's fails it.
- **In a browser:** Chrome on a production build, with made-up data, beside an Organic page made from the same kit.
  - **Widths:** 1440, 1280 and 375px. The page never scrolls sideways.
  - **States:** Peec and Profound tabs, deltas off, an empty filter, an unavailable KPI, keyboard focus, and the old view.
  - **PDF:** nine pages. All five tables fit the page, and titles stay with their content.
- **Suites at `45e8522b`:** 746 test files and 10,834 tests pass. `tsc`, `next build` and `check:rsc` pass, the last one from a checkout outside `.claude/worktrees`. ESLint reports nothing in the 37 changed TypeScript files.
- **Not checked:** a real client's data, a real login, and the real export route. No client has a start month, and setting one is a database write.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

Locations are under `components/report-sections/peec-ai/`.

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ○ | CONFIRMED, fixed on the branch | `v2/delta-columns.tsx:36` | The kit's padding made the change columns so narrow that "+0.8 pts" broke before its unit on every row. |
| 2 | ○ | CONFIRMED, fixed on the branch | `design/frames.module.css:42` | The "No rows match" message lost most of its room to the kit's cell padding. |
| 3 | ○ | CONFIRMED, fixed on the branch | `v2/gauge.tsx:62` | The kit card leaves each gauge 18px less, so a change line can wrap, and it wrapped off-center. |
| 4 | ○ | CONFIRMED, fixed on the branch | `v2/brand-trend-chart.test.tsx`, `v2/topic-matrix.test.tsx` | New test lines repeated real brand names from the existing fixtures. They now refer to the fixture. No figures were involved. |
| 5 | ○ | CONFIRMED, fixed on the branch | `parts/kpi-cards.v2.tsx:10`, `v2/kpi-tile.tsx:41` | Two comments promised more than the tiles do when narrow. |
| 6 | ● | CONFIRMED, fixed on the branch (§6) | `index.tsx:342` | Until PR 2 (#789) lands, this page shows the old-look Insights box inside the new frame. The two PRs also conflict in this file and `v2/overview-body.tsx`. |
| 7 | ● | CONFIRMED, existing | `v2/gauge.tsx:21` | The competitor tick's coordinates differ in the last decimals between Node and Chrome, so React logs a hydration warning in development. Nothing looks different. |
| 8 | ○ | CONFIRMED, existing | `v2/brand-trend-chart.tsx` | The weekly date labels take two lines, and are clipped on narrow plots. |
| 9 | ○ | CONFIRMED, existing | `v2/cited-sources-table.tsx:109` | In the PDF, the "N citations" line can end a page, with its table starting the next. |
| 10 | ○ | CONFIRMED | `parts/kpi-cards.v2.tsx:10` | A two-digit rank ("#11 of 13") takes two lines when five tiles are across. A seven-digit value can break inside the number in four or five tile rows. |
| 11 | ○ | CONFIRMED | `v2/{brand,prompt-performance,cited-sources}-table.tsx` | The tables need 760 to 794px. At 1280px the card has about 700, so the last column is reached by scrolling inside the card, as on Organic. |

---

## §4 Detail

**1. A change broke before its unit.**
- *Mechanism:* the kit gives cells more padding, so the browser shrank the change columns to the number's width.
- *Fix (done):* the change stays on one line. "Newly ranked" and "No longer ranked" may still wrap.

**2. The empty message.**
- *Mechanism:* the kit's cell rule beats the message's Tailwind padding.
- *Fix (done):* one rule for a cell that spans columns, written so the PDF's rules still win over it.

**3. Gauge text.**
- *Mechanism:* the card centered each paragraph's box, not the lines inside it.
- *Fix (done):* the card centers its text.

**4–5.** Test names and comments only.

**6. The overlap with PR 2 (#789).**
- *Mechanism:* #789 adds the Insights, Recommendations and section boxes in the same few lines where this PR adds the page frame.
- *Fix:* whichever merges second puts both tab boxes inside `AeoPage`, which gives its children 40px spacing. #789 alone has no space above its Recommendations box. A section's own box should also sit 12px under its last card; #789 leaves 24px. Then check the spacing in the browser and the PDF.

**7. The hydration warning.**
- *Mechanism:* `Math.sin` and `Math.cos` can round the last digit differently in two JavaScript engines. This PR doesn't touch that code.
- *Fix:* round the tick's coordinates to two or three decimals. It changes the gauge part's snapshot only.

**8–9. Date labels and the citations line.** Both were there before this PR. Labels: print fewer, or keep each on one line. Citations: keep the line with the table in the PDF.

**10–11. Narrow widths.** Nothing is lost: the text wraps and the tables scroll. A smaller number size in the five-tile row would fix 10. For 11, removing the kit's 760px minimum would help only one of the tables at 1280px, and would make it nearly twice as tall on a phone, so it stays.

---

## §5 Follow-ups

- **Blocks setting any start month:** #792 must merge. #789 is in, and finding 6 is fixed (§6).
- **Needs a real client first:** a look at real data, a client login and the real PDF export, once a start month is set on staging. That is a database write and needs Paul's yes.
- **Decide together:** finding 10, whether five tiles should use a smaller number instead of wrapping.
- **Cleanup, together in a later PR:** findings 7 (the most useful, since it hides real warnings in development), 8, 9 and 14.

---

## §6 Second round: the merge with #789, and the box spacing

**Diff range:** `45e8522b..54b24d57`. One merge of `dev` (`322d88e0`) and two commits (`02f05614`, `54b24d57`). Locations below are those of `54b24d57`.

### How it works

- **The two conflicts** were in `index.tsx` and `v2/overview-body.tsx`. Apart from two tests (below), the rest of the merge is what git produced by itself.
- **#789 is kept whole.**
  - **Dates:** the page still works out one set of fixed dates before its first wait (`index.tsx:175`), and the figures, the comparison and the boxes all use it.
  - **What a client reads:** still approved text only, on screen and in the PDF. The files that decide it are the same as on `dev`.
  - **Order:** Insights above the provider tabs, Recommendations below. An old view keeps the shared Insights box.
- **40px around Insights and Recommendations:** both are direct blocks of the kit's page frame (`index.tsx:361`, `:364`), so its one spacing rule covers them. The space is a margin that merges with the margin a box already has, so the two don't add up.
- **12px above a section's box:** the part just above the box carries one class (`v2/overview-body.tsx:25`, `design/frames.module.css:14`). Organic Social uses the same 12px under its charts. A section with no box has the spacing it had before.

### How it was checked

- **Words and numbers:** the text golden has not changed. It renders the sections without the boxes, so their words are not in it. No other snapshot changed either.
- **Dates:** `overview-rollover.test.tsx`, which fails if any of the date lines is lost, passes and is the same file as on `dev`.
- **Two tests changed to fit the merge.** `overview-body.test.tsx` has the kit's classes in its written-out markup. `frames.test.tsx` now checks the exact order of the page's blocks, and adds v2 pinned the old way.
- **Measured in Chrome,** on a production build with made-up data, 40 cases. Staff and client, at 1440, 1280 and 375px and in the PDF, each with text, empty, a draft, text carried from an earlier month, and a section split by a reorder. Every gap was 40px and 12px. With nothing approved, a client and the PDF get no box and no extra gap.
- **A separate review** found three small items: 12, 13, and a comment that promised too much. 12 and the comment are fixed in `54b24d57`, and the re-review of that fix was clean.
- **Suites at `54b24d57`:** 749 test files and 10,941 tests pass. `tsc`, `next build` and `check:rsc` pass, and ESLint reports nothing in the changed files.
- **Not checked:** as in §2, a real client's data, a real login and the real export route.

### Findings

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 12 | ○ | CONFIRMED, fixed on the branch | `design/frames.module.css:8` | While the Insights box was still loading, the tabs sat 40px too low, then jumped up if there was nothing to show. |
| 13 | ○ | CONFIRMED, left | `v2/overview-body.tsx:25` | If a client's own order puts the trend chart last in section 02, and the chart has no data, that section's box sits 24px under the brand table, not 12px. |
| 14 | ○ | CONFIRMED, existing | `provider-tabs.tsx` | In the PDF, a first section too tall for the rest of page 1 moves to page 2 and leaves the "Peec AI" label alone under the Insights box. |

- **12.** React puts a `<template>` in front of a box that is still loading. It isn't marked hidden, so the 40px rule counted it as a block. The rule now skips it. Checked in Chrome with the box held back for five seconds: the tabs stay put.
- **13.** The chart draws nothing without data, so its empty place takes the 12px and the 24px of the table above it wins. It can't happen in the default order. Left alone, because a fix would cost more than the 12px.
- **14.** *Fix:* keep the label with what follows it. The old view shares that label, so it needs its own check.
