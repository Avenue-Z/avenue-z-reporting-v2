# Log-scale axes on the AI crawler chart: code review record

**Scope.** PR [#717](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/717): *log-scale axes on the AI crawler vs. human chart* (`feat/crawler-chart-log-scale` → `dev`).

**Diff range reviewed.** `4607c78a..3de16426` (2 commits). No unrelated code.
- `cb1b2206`: the change.
- `3de16426`: the review's test fix.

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
- **Ticks:** 0, 1, 10, 100, 1k, … up to the first power of ten at or above the busiest page (`logTicks`, `:130`). Each is labelled with its real count (`formatLogTick`, `:137`; positions built at `bot-vs-human-scatter.tsx:132`).
- **Points:** each carries its log position (`x`, `y`, `:187`) for drawing and its real counts (`bots`, `humans`) for the tooltip and click. The axes read `x` / `y` (`:149`).
- **Medians:** still the medians of the real counts over every page. The dashed lines are drawn at `toLogAxis(median)` (`:182`). `log10(v + 1)` keeps the same order as the raw values, so "above the median" and "drawn past the line" are the same test, and quadrant colours are unchanged.
- **Copy:** the axis titles say "(log scale)", and "How to read it" (`:206`) explains the scale.

**Answering a client:** "Why are the gridlines 1, 10, 100?" Most pages get a handful of visits and a few get thousands. A log scale gives each tenfold step the same space, so both fit on one chart. The numbers in the tooltip are the real counts.

## §2 Verification method

- **Static:** every location above was read at the cited line on `3de16426`.
- **Unit:** `bot-vs-human-scatter-draw.test.ts` adds 4 log-axis tests:
  - position ↔ count round trip, including 0 and negatives
  - ticks, including a max of exactly a power of ten
  - tick labels, from 0 up to 1M
  - every tick label matching its own position
- **Render:** `bot-vs-human-scatter.render.test.tsx` (3 tests) draws the chart at 824×420, with `ResponsiveContainer` stubbed because jsdom gives it no width. It checks the tick labels, that each median line passes through the point at the median, and that quiet pages are spread out rather than crushed against the axis.
  - **Mutation-checked:** each of these breaks fails a test:
    - `dataKey` reverted to raw counts
    - `toLogAxis` dropped from the median line
    - the explicit ticks removed
- **Full suite:** 665 files and 8,902 tests passing. `tsc` is clean, `check:rsc` passes, and ESLint is clean on the touched files.
- **Visual, local:** run against live avenue-z data (`next dev`, Nov 9 – Dec 8).
  - All four quadrants are visible, and the busy cluster spreads across the middle.
  - The tooltip shows real counts (for example 59 crawler visits and 39 sessions).
- **Independent review:** a separate reviewer, given the diff and not the author's conclusions. They rendered five data sets in a throwaway probe and read the SVG:
  - the skewed shape
  - a single point
  - a max of exactly 10,000
  - non-integer values
  - a 5M max

  They confirmed each tick label sits at the pixel of its own value and the grid lines match. They also confirmed the tooltip, click and PDF export are unaffected.

## §3 Findings

Sev: **●** correctness, **○** cleanup/convention. Status: CONFIRMED (proven in-tree) / PLAUSIBLE (code assumption confirmed, external trigger unverified), followed by the disposition.

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ○ | CONFIRMED · fixed `3de16426` | `bot-vs-human-scatter.test.tsx` | No test drew the chart, so the log wiring (data key, median lines, ticks) could be reverted with every test passing |
| 2 | ○ | CONFIRMED · declined | `bot-vs-human-scatter.ts:120` | The `+ 1` compresses the low end: the 0 → 1 gap is narrower than the later tenfold steps, so the axis isn't a pure log scale |
| 3 | ○ | CONFIRMED · improved, follow-up | `bot-vs-human-scatter.tsx:138` | The four corner labels split the chart box in half and were never tied to the medians |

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

## §5 Follow-ups

- **Blocks the ship:** nothing.
- **Cleanup:** #3, tie the corner labels to the median lines.
- **Declined:** #2.
- **For Tina at staging QA:** the "How to read it" wording, now with the log-scale sentence, is still marked as draft.
