// No two labels on a Social Listening chart touch, a note never covers or strikes through a number, and the columns never
// drop a value (the audit of the November charts on staging, 2026-12-03: a low value's number on the month name, two equal
// values' numbers on top of each other, the note's line through the numbers, small shares missing from the columns).
//
// A label's box is the box Chrome's getBBox gives in the kit font (Nunito Sans), measured on staging: from 1.006 of the
// font size above the baseline to 0.362 below it, as wide as textWidth says. A note's badge is its circle. Made-up values.
import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { DailyLines, DailyStack, LineChart, PointLines, PosNeuColumns, YtdColumns, textWidth } from './charts'

type Box = { what: string; l: number; r: number; t: number; b: number }
const ASC = 1.006, DESC = 0.362

const textBox = (t: Element): Box => {
  const fs = Number(t.getAttribute('font-size')), x = Number(t.getAttribute('x')), y = Number(t.getAttribute('y'))
  const text = t.textContent ?? '', w = textWidth(text, fs), a = t.getAttribute('text-anchor')
  const l = a === 'end' ? x - w : a === 'middle' ? x - w / 2 : x
  return { what: `"${text}"`, l, r: l + w, t: y - ASC * fs, b: y + DESC * fs }
}
const labels = (svg: Element) => Array.from(svg.querySelectorAll('text')).filter((t) => !t.closest('[data-note-mark]') && t.textContent !== '').map(textBox)
const badges = (svg: Element): Box[] => Array.from(svg.querySelectorAll('[data-note-mark] circle')).map((c) => {
  const cx = Number(c.getAttribute('cx')), cy = Number(c.getAttribute('cy')), r = Number(c.getAttribute('r'))
  return { what: 'the note badge', l: cx - r, r: cx + r, t: cy - r, b: cy + r }
})
const overlap = (a: Box, b: Box) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b

/** Every label and badge inside the chart, no two touching, and no note line through a label. */
const expectClean = (container: HTMLElement, what: string) => {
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

const monthsFrom = (n: number) => Array.from({ length: n }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
// Shares that crowd a month: 0, 1, 5, 99 and 100, equal values, a small middle share, three near-equal shares.
const TRIPLES: [number, number, number][] = [
  [100, 0, 0], [0, 100, 0], [0, 0, 100], [99, 1, 0], [1, 99, 0], [0, 1, 99], [5, 90, 5], [37, 26, 37], [30, 35, 35],
  [33, 34, 33], [81, 14, 5], [74, 5, 21], [1, 1, 98], [95, 0, 5], [50, 50, 0], [5, 5, 90],
]
const PAIRS: [number, number][] = [[100, 0], [0, 100], [99, 1], [1, 99], [95, 5], [5, 95], [50, 50], [91, 9], [60, 40]]
const pick = <T,>(list: T[], i: number, k: number) => list[(i + k) % list.length]

/** 1 to `last` in runs of consecutive values whose summed cost stays within `budget`, one test per run. A single synchronous
 *  test that runs for seconds blocks its worker, and vitest's call to it times out ("Timeout calling onTaskUpdate", CI
 *  2026-12-03, when one test here ran 20 s). Every value is in exactly one run, so the cases are the same as one big loop. */
const runs = (last: number, cost: (n: number) => number, budget: number): number[][] => {
  const out: number[][] = [[]]
  let sum = 0
  for (let n = 1; n <= last; n++) {
    if (out[out.length - 1].length > 0 && sum + cost(n) > budget) { out.push([]); sum = 0 }
    out[out.length - 1].push(n)
    sum += cost(n)
  }
  return out
}
const span = (g: readonly number[]) => (g.length === 1 ? `${g[0]}` : `${g[0]} to ${g[g.length - 1]}`)

describe('the year to date charts: labels, badge and note line apart, on crowded months', () => {
  // Four shifts per test (0 to 3, 4 to 7, ...): together every shift 0 to 15, as one loop did.
  const SHIFTS = Array.from({ length: TRIPLES.length / 4 }, (_, g) => [0, 1, 2, 3].map((j) => 4 * g + j))
  for (const n of [1, 2, 11, 12]) for (const shifts of SHIFTS) {
    test(`${n} month${n > 1 ? 's' : ''}, shifts ${shifts[0]} to ${shifts[3]}, every crowded month in every place, a note on each in turn`, () => {
      const months = monthsFrom(n)
      for (const k of shifts) {
        const at = months[k % n]
        const marks = [{ at, n: 1, label: 'x', text: 'x' }]
        const tri = months.map((_, i) => pick(TRIPLES, i, k)), pairs = months.map((_, i) => pick(PAIRS, i, k))
        for (const m of [undefined, marks]) {
          const tag = `${n} months, shift ${k}${m ? `, note on ${at}` : ''}`
          expectClean(render(<PointLines months={months} marks={m} series={[
            { name: 'Positive', vals: tri.map((t) => t[0]), color: '#60FF80' },
            { name: 'Neutral', vals: tri.map((t) => t[1]), color: '#FFFC60' },
            { name: 'Negative', vals: tri.map((t) => t[2]), color: '#FF4444' },
          ]} />).container, `sentiment lines, ${tag}`)
          expectClean(render(<PointLines months={months} marks={m} series={[
            { name: 'Positive + neutral', vals: pairs.map((p) => p[0]), color: '#60FF80' },
            { name: 'Negative', vals: pairs.map((p) => p[1]), color: '#FF4444' },
          ]} />).container, `positive + neutral lines, ${tag}`)
          expectClean(render(<YtdColumns marks={m} aria="t" points={months.map((month, i) => ({ month, value: { pos: tri[i][0], neu: tri[i][1], neg: tri[i][2] } }))} />).container, `sentiment columns, ${tag}`)
          expectClean(render(<PosNeuColumns marks={m} months={months} posNeu={pairs.map((p) => p[0])} neg={pairs.map((p) => p[1])} />).container, `positive + neutral columns, ${tag}`)
        }
      }
    }, 30_000)
  }
  test('the shift groups cover every shift exactly once', () => {
    expect(SHIFTS.flat()).toEqual(TRIPLES.map((_, k) => k))
  })
})

describe('the daily charts: labels, badge and note line apart', () => {
  // 28, 29, 30 and 31-day months, the peak on the first, a middle and the last day, a note on the peak day.
  const iso = (from: string, i: number) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10)
  for (const [from, n] of [['2026-02-01', 28], ['2028-02-01', 29], ['2026-11-01', 30], ['2026-05-01', 31]] as const) {
    test(`${n} days from ${from}`, () => {
      for (const pk of [0, 1, 2, Math.floor(n / 2), n - 3, n - 1]) {
        const vals = Array.from({ length: n }, (_, i) => (i === pk ? 1_234_567 : i % 4 === 0 ? 0 : 1 + i))
        const days = vals.map((results, i) => ({ day: iso(from, i), results }))
        const rows = vals.map((v, i) => ({ day: iso(from, i), pos: v, neu: i % 2, neg: 0 }))
        const marks = [{ at: iso(from, pk), n: 1, label: 'x', text: 'x' }]
        expectClean(render(<LineChart days={days} color="#60FDFF" id="t" marks={marks} />).container, `LineChart, peak and note on day ${pk + 1}`)
        expectClean(render(<DailyLines rows={rows} />).container, `DailyLines, peak on day ${pk + 1}`)
        expectClean(render(<DailyStack rows={rows} />).container, `DailyStack, peak on day ${pk + 1}`)
      }
    })
  }
})

describe('the daily charts: the peak label never sits on the scale, every range from 1 to 93 days', () => {
  // Paul, #633: a peak of 900 on the first day put "900 on Nov 1" on top of the scale's "1.0K". A small peak is the one that
  // reaches the scale, so 900 and 9,000 as well as 1,234,567. The peak is on each of the first four days, the middle day and
  // each of the last four (the first days are where it met the scale); every other day is 100. Static markup keeps it fast.
  const draw = (el: ReactElement) => { const d = document.createElement('div'); d.innerHTML = renderToStaticMarkup(el); return d }
  const iso = (i: number) => new Date(Date.parse('2026-05-01T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10)
  const peakDays = (n: number) => [...new Set([0, 1, 2, 3, Math.floor(n / 2), n - 4, n - 3, n - 2, n - 1].filter((k) => k >= 0 && k < n))]
  // About 1,200 rendered columns per test (each chart also counts 10 for its fixed cost), so no test runs long on CI; the
  // runs cover 1 to 93 days, each range once.
  const RANGES = runs(93, (n) => (n + 10) * peakDays(n).length, 1_200)
  test('the runs of ranges cover every range from 1 to 93 days exactly once', () => {
    expect(RANGES.flat()).toEqual(Array.from({ length: 93 }, (_, i) => i + 1))
  })
  for (const big of [900, 9_000, 1_234_567]) for (const ns of RANGES) {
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

describe('the columns print every value', () => {
  /** The numbers printed in each month's slot, sorted. */
  const printed = (container: HTMLElement, n: number) => {
    const svg = container.querySelector('svg[viewBox]')!, slot = (960 - 16) / n
    const out: number[][] = Array.from({ length: n }, () => [])
    for (const t of Array.from(svg.querySelectorAll('text'))) {
      if (t.closest('[data-note-mark]') || !/^\d+$/.test(t.textContent ?? '')) continue
      out[Math.floor((Number(t.getAttribute('x')) - 8) / slot)].push(Number(t.textContent))
    }
    return out.map((v) => v.sort((a, b) => a - b))
  }
  test('sentiment columns: a share too small for its segment, 0 included, is still printed', () => {
    for (const n of [1, 11, 12]) {
      const months = monthsFrom(n), tri = months.map((_, i) => TRIPLES[i % TRIPLES.length])
      const { container } = render(<YtdColumns aria="t" points={months.map((month, i) => ({ month, value: { pos: tri[i][0], neu: tri[i][1], neg: tri[i][2] } }))} />)
      expect(printed(container, n), `${n} months`).toEqual(tri.map((t) => [...t].sort((a, b) => a - b)))
    }
  })
  test('positive + neutral columns: a small negative share is still printed', () => {
    for (const n of [1, 11, 12]) {
      const months = monthsFrom(n), pairs = months.map((_, i) => PAIRS[i % PAIRS.length])
      const { container } = render(<PosNeuColumns months={months} posNeu={pairs.map((p) => p[0])} neg={pairs.map((p) => p[1])} />)
      expect(printed(container, n), `${n} months`).toEqual(pairs.map((p) => [...p].sort((a, b) => a - b)))
    }
  })
  test('a small share is printed in its sentiment colour, under its column and above the month name', () => {
    const { container } = render(<YtdColumns aria="t" points={[{ month: '2026-09', value: { pos: 81, neu: 14, neg: 5 } }]} />)
    const five = Array.from(container.querySelectorAll('text')).find((t) => t.textContent === '5') as SVGTextElement
    const sep = Array.from(container.querySelectorAll('text')).find((t) => t.textContent === 'Sep')!
    const bottom = Math.max(...Array.from(container.querySelectorAll('rect')).map((r) => Number(r.getAttribute('y')) + Number(r.getAttribute('height'))))
    expect(five.style.fill.toUpperCase()).toBe('#FF4444')
    expect(Number(five.getAttribute('y')) - ASC * 11).toBeGreaterThan(bottom)
    expect(Number(five.getAttribute('y')) + DESC * 11).toBeLessThan(Number(sep.getAttribute('y')) - ASC * 12)
  })
  // Paul, #633: a month with 0 results comes in as all-zero shares (ytdSeries, splitPct); it printed "0 0 0" under an empty
  // slot. A month whose shares are all 0 prints nothing under it, as before #633; its month name stays.
  const slotTexts = (container: HTMLElement) => Array.from(container.querySelectorAll('svg[viewBox] text'))
    .filter((t) => !t.closest('[data-note-mark]') && Number(t.getAttribute('x')) < 8 + (960 - 16) / 2).map((t) => t.textContent)
  test('sentiment columns: a month whose shares are all 0 prints only its month name', () => {
    const { container } = render(<YtdColumns aria="t" points={[{ month: '2026-01', value: { pos: 0, neu: 0, neg: 0 } }, { month: '2026-02', value: { pos: 81, neu: 14, neg: 5 } }]} />)
    expect(slotTexts(container)).toEqual(['Jan'])
  })
  test('positive + neutral columns: a month whose shares are both 0 prints only its month name', () => {
    const { container } = render(<PosNeuColumns months={['2026-01', '2026-02']} posNeu={[0, 95]} neg={[0, 5]} />)
    expect(slotTexts(container)).toEqual(['Jan'])
  })
})
