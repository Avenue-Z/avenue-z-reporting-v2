# Log-scale axes on the AI crawler chart: code review record

**Scope.** PR [#717](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/717): *log-scale axes on the AI crawler vs. human chart* (`feat/crawler-chart-log-scale` → `dev`).

**Diff range reviewed.** `4607c78a..a83602ab` (4 commits). No unrelated code.
- `cb1b2206`: the change.
- `3de16426`: the first review's test fix.
- `22a7f271`: the second review's fixes (axis end, y-axis title).
- `a83602ab`: Thomas's review (test gaps, near-empty ticks).

The diff covers:
- the log-axis helpers in `lib/peec/bot-vs-human-scatter.ts`, with tests
- the axes, median lines and copy in `components/report-sections/peec-ai/bot-vs-human-scatter.tsx`
- a new render test, `bot-vs-human-scatter.render.test.tsx`

**This document changes no code.** It is the Stage-1 gate under `CLAUDE.md` § *Branch Flow & Promotion Pipeline*.

---

## §1 How it works

**Why.** Page traffic is heavily skewed. On avenuez.com (Nov 9 – Dec 8) the median page has 2 AI crawler visits and 3 human sessions, while the busiest has about 3,200 and 6,000. On linear axes, as shipped in #683 and seen on staging:
- nearly all 1,000 points sat in one corner
- the dashed median lines lay on the axes
- the quadrants were hard to tell apart

**What changed:** only where points are drawn. The numbers behind the chart are unchanged.
- **Positions:** both axes plot `log10(value + 1)` (`toLogAxis`, `bot-vs-human-scatter.ts:120`). The `+ 1` keeps pages with 0 visits on the axis; a plain log scale can't show 0, and many pages have 0 crawler visits or 0 sessions.
- **Axis end and ticks:** each axis ends 5% past its busiest drawn page, and always runs at least to 10 (`logAxis`, `:143`). The ticks are the powers of ten inside it: 0, 1, 10, 100, 1k, … (`logTicks`, `:130`). Each is labelled with its real count (`formatLogTick`; built at `bot-vs-human-scatter.tsx:132`).
- **Points:** each carries its log position (`x`, `y`, `:187`) for drawing and its real counts (`bots`, `humans`) for the tooltip and click. The axes read `x` / `y` (`:149`).
- **Medians:** still the medians of the real counts over every page. The dashed lines are drawn at `toLogAxis(median)` (`:182`). `log10(v + 1)` keeps the same order as the raw values, so "above the median" and "drawn past the line" are the same test, and quadrant colours are unchanged.
- **Copy:** the axis titles say "(log scale)"; the y title keeps its source, "Human sessions (GA4, log scale)" (`:165`). "How to read it" (`:206`) explains the scale.

**Answering a client:** "Why are the gridlines 1, 10, 100?" Most pages get a handful of visits and a few get thousands. A log scale gives each tenfold step the same space, so both fit on one chart. The numbers in the tooltip are the real counts.

## §2 Verification method

- **Static:** every location above was read at the cited line on `a83602ab`.
- **Unit:** `bot-vs-human-scatter-draw.test.ts` adds 5 log-axis tests:
  - position ↔ count round trip, including 0 and negatives
  - ticks, including a max of exactly a power of ten
  - tick labels, from 0 up to 1M
  - every tick label matching its own position
  - the axis end and ticks for several maxima, including 1,001 and the near-empty 0 to 10 (`logAxis`)
- **Render:** `bot-vs-human-scatter.render.test.tsx` (5 tests) draws the chart at 824×420, with `ResponsiveContainer` stubbed because jsdom gives it no width. It checks:
  - the tick labels and both axis titles
  - that each median line passes through the point at the median
  - that quiet pages are spread out rather than crushed against the axis
  - that the busiest page is drawn at 1/1.05 of each axis, measured against that axis's own line
  - that hovering the busiest point shows its real counts (3,208 and 6,000) in the tooltip
  - **Mutation-checked:** each of these breaks fails a test:
    - `dataKey` reverted to raw counts
    - `toLogAxis` dropped from the median line
    - the explicit ticks removed
    - the axis ending at the next power of ten again
    - Thomas's four survivors: the y axis using the x axis's end; either axis losing its domain; the tooltip showing log positions; "(log scale)" dropped from the x title
    - the near-empty floor of 10 removed
- **Full suite:** 665 files and 8,905 tests passing. `tsc` is clean, `check:rsc` passes, and ESLint is clean on the touched files.
- **Visual, local:** run against live avenue-z data (`next dev`, Nov 9 – Dec 8).
  - All four quadrants are visible, and the busy cluster spreads across the middle.
  - The tooltip shows real counts (for example 59 crawler visits and 39 sessions).
  - After `22a7f271`: the busiest page sits at the top-right corner, and the full y title fits inside the chart (162 px tall, measured in the page).
- **Independent review:** a separate reviewer, given the diff and not the author's conclusions. They rendered five data sets in a throwaway probe and read the SVG:
  - the skewed shape
  - a single point
  - a max of exactly 10,000
  - non-integer values
  - a 5M max

  They confirmed each tick label sits at the pixel of its own value and the grid lines match. They also confirmed the tooltip, click and PDF export are unaffected.
- **Thomas's review** (approved at `22a7f271`, non-blocking notes): he ran 18 breaks, of which 14 failed a test. He also compared before and after in headless Chrome and in a local build with fake Profound and GA4 data (same quadrant counts, real tooltip counts, working click), checked PDF export, and swept `logAxis` over 6,006 maxima. His notes are findings 6 to 8.
- **Second review** (`/code-review`, high effort, on `3de16426`): a line-by-line pass, a check of every removed line, a callers check (the component is used only in `content-impact.tsx`), and a `CLAUDE.md` conventions check (no violations). Findings 4 and 5 came from it, and it re-raised #3.

## §3 Findings

Sev: **●** correctness, **○** cleanup/convention. Status: CONFIRMED (proven in-tree) / PLAUSIBLE (code assumption confirmed, external trigger unverified), followed by the disposition.

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ○ | CONFIRMED · fixed `3de16426` | `bot-vs-human-scatter.test.tsx` | No test drew the chart, so the log wiring (data key, median lines, ticks) could be reverted with every test passing |
| 2 | ○ | CONFIRMED · declined | `bot-vs-human-scatter.ts:120` | The `+ 1` compresses the low end: the 0 → 1 gap is narrower than the later tenfold steps, so the axis isn't a pure log scale |
| 3 | ○ | CONFIRMED · improved, follow-up | `bot-vs-human-scatter.tsx:138` | The four corner labels split the chart box in half and were never tied to the medians |
| 4 | ○ | CONFIRMED · fixed `22a7f271` | `bot-vs-human-scatter.tsx:165` | The y title dropped "(GA4)", the source label added in the #683 review (finding 21) |
| 5 | ○ | CONFIRMED · fixed `22a7f271` | `bot-vs-human-scatter.ts:143` | Each axis ended at the next power of ten above the busiest page, which could leave most of a decade empty |
| 6 | ○ | CONFIRMED · fixed `a83602ab` | `bot-vs-human-scatter.render.test.tsx` | Four breaks passed every chart test: the y axis using the x axis's end, either axis losing its domain, the tooltip showing log positions, "(log scale)" dropped from the x title (Thomas) |
| 7 | ○ | CONFIRMED · fixed `a83602ab` | `bot-vs-human-scatter.ts:143` | A near-empty chart (busiest page 3 to 8) got only ticks 0 and 1 (Thomas) |
| 8 | ○ | CONFIRMED · fixed | PR #717 description; this record | The PR description still said the axis ends at the next power of ten and gave old test counts; this record said 4 log-axis tests, not 5 (Thomas) |

## §4 Detail

**1. Chart wiring untested.** The component test only checked caption text, because the chart doesn't draw in jsdom. The tick-position unit test proved only `fromLogAxis(toLogAxis(t)) === t`. **Fixed:** the render test draws the chart and checks where Recharts actually puts the ticks, points and median lines. The median-position unit test, which followed from the maths and couldn't fail, was removed.

**2. Low end not pure log.** Measured gaps on the skewed data:

| Step | Pixels |
|---|---|
| 0 → 1 | 54 |
| 1 → 10 | 132 |
| 10 → 100 | 172 |
| 100 → 1k | 178 |
| 1k → 10k | 179 |

That's the cost of showing 0 on the axis. The labels never misstate a value, so "(log scale)" and "0, 1, 10, 100, …" stay accurate. Declined.

**3. Corner labels.** The overlay is a fixed 2×2 grid (`:138`). Its labels mark the halves of the chart box, not the median split.
- **Before:** on linear axes the low quadrants were slivers under 1 px wide, so "Low Bot, High Human" sat over high/high points.
- **After:** with log axes the low-bot column is about 12% of the plot and the low-human band about 15%, so each label sits in its real quadrant on avenuez.com's data.
- **Still possible:** when the median equals the busiest page (one page, or heavy ties at the top), a median line falls on the plot edge and the "High" labels mark an empty area. That predates this PR.

**Follow-up:** position the labels from the median lines rather than the box.

**4. Source dropped from the y title.** Changing "Human sessions (GA4)" to "Human sessions (log scale)" undid part of #683's finding 21, which named the source on the axis. A reader of the chart alone, or of a PDF that crops the description, couldn't tell where human visits come from. **Fixed:** "Human sessions (GA4, log scale)". Checked locally that it fits the 420 px chart, since #683's finding 21 was a clipped title.

**5. Empty decade at the far end.** The axes ended at the first power of ten at or above the busiest page. With a max of 1,001 the axis ran to 10k, leaving almost a full decade, about 25% of the width, empty. On avenuez.com's 3,208 it left about 12%. **Fixed:** `logAxis()` ends the axis 5% past the busiest page and keeps only the powers of ten inside it, so Avenue Z's axes now end just past 1k with 1k as the last tick.

**6. Test gaps (Thomas).** The render test only checked the x axis's end. **Fixed:** it now measures the busiest page on both axes, against each axis's own line. It must sit at 1/1.05 of the axis, which fails if an axis has no end or the y axis uses the x axis's end. It also hovers the busiest point and reads 3,208 and 6,000 from the tooltip, and checks both axis titles. All four of Thomas's survivors now fail a test.

**7. Sparse ticks on a near-empty chart (Thomas).** With a busiest page of 3 to 8 visits, the tick at 10 sat past the 5% end, leaving only 0 and 1. **Fixed:** `logAxis()` runs every axis to at least 10, so such charts get 0, 1, 10. The cost is a mostly empty axis on a chart with almost no data, which is acceptable.

**8. Stale counts.** The PR description was rewritten for the current code, and the unit-test count here is corrected.

## §5 Follow-ups

- **Blocks the ship:** nothing.
- **Cleanup:** #3, tie the corner labels to the median lines.
- **Fixed:** #1, #4, #5, #6, #7, #8.
- **Declined:** #2.
- **For Tina at staging QA:** the "How to read it" wording, now with the log-scale sentence, is still marked as draft.
