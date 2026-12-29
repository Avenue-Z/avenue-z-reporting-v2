// Shared by labels-apart.test.tsx and the labels-apart.peak-*.test.tsx files: the overlap check and the made-up data, kept
// in one place so no assertion can drift between the files. Test code only; nothing in the app imports it.
//
// Why several files: vitest's worker answers the main process between files, not inside a synchronous loop, and its call
// times out after 60 s (vitest 3.2.7, birpc DEFAULT_TIMEOUT). One file running the whole peak sweep took about 61 s on CI
// and failed the run with "Timeout calling onTaskUpdate" (2026-12-03), so the sweep is spread over six files.
//
// A label's box is the box Chrome's getBBox gives in the kit font (Nunito Sans), measured on staging: from 1.006 of the
// font size above the baseline to 0.362 below it, as wide as textWidth says; a number inside a column's box is its digits. A note's badge is its circle. Made-up values.
import { describe, expect, test } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { DailyStack, LineChart, textWidth } from './charts'

type Box = { what: string; l: number; r: number; t: number; b: number }
export const ASC = 1.006, DESC = 0.362
/** Where a digit's ink sits, not its whole line of text, as shares of the font size: Nunito Sans at 700 to 900 measured in
 *  Chrome on 2026-12-29 (0.716 above the baseline, 0.011 below), rounded up. */
export const DIGIT_TOP = 0.72, DIGIT_BOTTOM = 0.02

const textBox = (t: Element): Box => {
  const fs = Number(t.getAttribute('font-size')), x = Number(t.getAttribute('x')), y = Number(t.getAttribute('y'))
  const text = t.textContent ?? '', w = textWidth(text, fs), a = t.getAttribute('text-anchor')
  const l = a === 'end' ? x - w : a === 'middle' ? x - w / 2 : x
  // A number inside a column's box (tSeg) is told apart by its ink: two small boxes stacked are 13 apart, less than a line.
  const [up, down] = /tSeg/.test(t.getAttribute('class') ?? '') ? [DIGIT_TOP, DIGIT_BOTTOM] : [ASC, DESC]
  return { what: `"${text}"`, l, r: l + w, t: y - up * fs, b: y + down * fs }
}
const labels = (svg: Element) => Array.from(svg.querySelectorAll('text')).filter((t) => !t.closest('[data-note-mark]') && t.textContent !== '').map(textBox)
const badges = (svg: Element): Box[] => Array.from(svg.querySelectorAll('[data-note-mark] circle')).map((c) => {
  const cx = Number(c.getAttribute('cx')), cy = Number(c.getAttribute('cy')), r = Number(c.getAttribute('r'))
  return { what: 'the note badge', l: cx - r, r: cx + r, t: cy - r, b: cy + r }
})
const overlap = (a: Box, b: Box) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b

/** Every label and badge inside the chart, no two touching, and no note line through a label. */
export const expectClean = (container: HTMLElement, what: string) => {
  const svgs = Array.from(container.querySelectorAll('svg[viewBox]'))
  expect(svgs.length, what).toBeGreaterThan(0)
  for (const svg of svgs) {
    const [, , W, H] = svg.getAttribute('viewBox')!.split(' ').map(Number)
    const texts = labels(svg), boxes = [...texts, ...badges(svg)]
    for (const b of boxes) expect(b.l >= 0 && b.r <= W && b.t >= 0 && b.b <= H, `${what}: ${b.what} inside the chart`).toBe(true)
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      expect(overlap(boxes[i], boxes[j]), `${what}: ${boxes[i].what} and ${boxes[j].what} touch`).toBe(false)
    }
    for (const line of Array.from(svg.querySelectorAll('[data-note-mark] line'))) {
      const x = Number(line.getAttribute('x1')), y1 = Number(line.getAttribute('y1')), y2 = Number(line.getAttribute('y2'))
      const lo = Math.min(y1, y2), hi = Math.max(y1, y2)
      for (const b of texts) expect(b.l < x && x < b.r && lo < b.b && b.t < hi, `${what}: the note line runs through ${b.what}`).toBe(false)
    }
  }
}

export const monthsFrom = (n: number) => Array.from({ length: n }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
// Shares that crowd a month: 0, 1, 5, 99 and 100, equal values, a small middle share, three near-equal shares.
export const TRIPLES: [number, number, number][] = [
  [100, 0, 0], [0, 100, 0], [0, 0, 100], [99, 1, 0], [1, 99, 0], [0, 1, 99], [5, 90, 5], [37, 26, 37], [30, 35, 35],
  [33, 34, 33], [81, 14, 5], [74, 5, 21], [1, 1, 98], [95, 0, 5], [50, 50, 0], [5, 5, 90],
]
export const PAIRS: [number, number][] = [[100, 0], [0, 100], [99, 1], [1, 99], [95, 5], [5, 95], [50, 50], [91, 9], [60, 40]]
export const pick = <T,>(list: T[], i: number, k: number) => list[(i + k) % list.length]

/** 1 to `last` in runs of consecutive values whose summed cost stays within `budget`, one test per run. A single synchronous
 *  test that runs for seconds blocks its worker, and vitest's call to it times out ("Timeout calling onTaskUpdate", CI
 *  2026-12-03, when one test here ran 20 s). Every value is in exactly one run, so the cases are the same as one big loop. */
export const runs = (last: number, cost: (n: number) => number, budget: number): number[][] => {
  const out: number[][] = [[]]
  let sum = 0
  for (let n = 1; n <= last; n++) {
    if (out[out.length - 1].length > 0 && sum + cost(n) > budget) { out.push([]); sum = 0 }
    out[out.length - 1].push(n)
    sum += cost(n)
  }
  return out
}
export const span = (g: readonly number[]) => (g.length === 1 ? `${g[0]}` : `${g[0]} to ${g[g.length - 1]}`)

// Paul, #633: a peak of 900 on the first day put "900 on Nov 1" on top of the scale's "1.0K". A small peak is the one that
// reaches the scale, so 900 and 9,000 as well as 1,234,567. The peak is on each of the first four days, the middle day and
// each of the last four (the first days are where it met the scale); every other day is 100. Static markup keeps it fast.
const draw = (el: ReactElement) => { const d = document.createElement('div'); d.innerHTML = renderToStaticMarkup(el); return d }
const iso = (i: number) => new Date(Date.parse('2026-05-01T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10)
const peakDays = (n: number) => [...new Set([0, 1, 2, 3, Math.floor(n / 2), n - 4, n - 3, n - 2, n - 1].filter((k) => k >= 0 && k < n))]
// About 1,200 rendered columns per test (each chart also counts 10 for its fixed cost), so no test runs long on CI; the
// runs cover 1 to 93 days, each range once.
const RANGES = runs(93, (n) => (n + 10) * peakDays(n).length, 1_200)
/** The runs in two parts, one file per peak size and part; together every range from 1 to 93 days, each once. */
export const PEAK_PARTS = [RANGES.slice(0, Math.ceil(RANGES.length / 2)), RANGES.slice(Math.ceil(RANGES.length / 2))] as const

/** One peak size over one part of the ranges: the overlap check on LineChart (with and without a note on the peak) and
 *  DailyStack, for every range in the part and every peak day. */
export const peakSweep = (big: number, part: 0 | 1) => {
  describe('the daily charts: the peak label never sits on the scale, every range from 1 to 93 days', () => {
    for (const ns of PEAK_PARTS[part]) {
      test(`peak ${big.toLocaleString('en-US')}, ${span(ns)} days`, () => {
        for (const n of ns) {
          for (const pk of peakDays(n)) {
            const vals = Array.from({ length: n }, (_, i) => (i === pk ? big : 100))
            const days = vals.map((results, i) => ({ day: iso(i), results }))
            const rows = vals.map((v, i) => ({ day: iso(i), pos: v - 2, neu: 1, neg: 1 }))
            const tag = `${n} days, peak ${big} on day ${pk + 1}`
            expectClean(draw(<LineChart days={days} color="#60FDFF" id="t" />), `LineChart, ${tag}`)
            expectClean(draw(<LineChart days={days} color="#60FDFF" id="t" marks={[{ at: iso(pk), n: 1, label: 'x', text: 'x' }]} />), `LineChart, note on the peak, ${tag}`)
            expectClean(draw(<DailyStack rows={rows} />), `DailyStack, ${tag}`)
          }
        }
      }, 30_000)
    }
  })
}
